import type { ChatDialogueQuote } from '../types';

export type ExtractedQuote = {
  index: number;
  text: string;
};

export type SceneHeaderData = {
  location: string;
  weather?: string;
  scene?: string;
  meta?: string[];
};

const firstHeaderLinePattern = /^[ \t]*([^\r\n]+)(?:[\r\n]+|$)/;
const sceneLinePattern = /^[ \t]*\[?[ \t]*(?:🎬[ \t]*)?Scene:[ \t]*([^\r\n\]]+?)[ \t]*\]?[ \t]*(?:[\r\n]+|$)/i;
const pinSegmentPattern = /^📍[ \t]*(.+)$/;
const leadingLocationLabelPattern = /^location(?::[ \t]*|[ \t]+)(.+)$/i;
const headerMetaSegmentPattern = /^(?:[^\u0020-\u007E]|(?:time|date|day|era|year|month|season)\b)/i;

export function extractSceneHeader(text: string): {
  header: SceneHeaderData | null;
  bodyText: string;
} {
  const lineMatch = text.match(firstHeaderLinePattern);
  if (!lineMatch) {
    return { header: null, bodyText: text };
  }
  const rawLine = lineMatch[1].trim();
  const unwrapped = rawLine.replace(/^\[[ \t]*/, '').replace(/[ \t]*\]$/, '').trim();
  if (!unwrapped.includes('📍')) {
    return { header: null, bodyText: text };
  }

  const segments = unwrapped.split('|').map((part) => part.trim()).filter(Boolean);
  const pinIndex = segments.findIndex((part) => pinSegmentPattern.test(part));
  if (pinIndex === -1) {
    return { header: null, bodyText: text };
  }

  const leadingMeta = segments.slice(0, pinIndex);
  if (
    leadingMeta.some(
      (part) => part.length > 120 || !headerMetaSegmentPattern.test(part),
    )
  ) {
    return { header: null, bodyText: text };
  }

  const rawLocation = segments[pinIndex].match(pinSegmentPattern)?.[1]?.trim() ?? '';
  const strippedLocation = rawLocation.match(leadingLocationLabelPattern)?.[1]?.trim() || rawLocation;
  if (!strippedLocation) {
    return { header: null, bodyText: text };
  }

  const trailingSegments = segments.slice(pinIndex + 1);
  const weather = trailingSegments.length > 0 ? trailingSegments.join(' | ') : undefined;

  let consumed = lineMatch[0].length;
  let scene: string | undefined;
  const restAfterFirstLine = text.slice(consumed);
  const sceneMatch = restAfterFirstLine.match(sceneLinePattern);
  if (sceneMatch && sceneMatch[1]?.trim()) {
    scene = sceneMatch[1].trim();
    consumed += sceneMatch[0].length;
  }

  const bodyText = text.slice(consumed).replace(/^[\r\n]+/, '');
  const header: SceneHeaderData = {
    location: strippedLocation,
    weather,
    scene,
    ...(leadingMeta.length > 0 ? { meta: leadingMeta } : {}),
  };
  return { header, bodyText };
}

export function stripSceneHeader(text: string): string {
  return extractSceneHeader(text).bodyText;
}

export type VisualStorytellingSegment =
  | { kind: 'text'; text: string }
  | { kind: 'visuals'; html: string };

const visualsBlockRegex = /<visuals\b[^>]*>([\s\S]*?)<\/visuals>/gi;

export function splitVisualStorytellingParts(text: string): VisualStorytellingSegment[] {
  const parts: VisualStorytellingSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(visualsBlockRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > cursor) {
      parts.push({ kind: 'text', text: text.slice(cursor, start) });
    }
    const html = (match[1] ?? '').trim();
    if (html) {
      parts.push({ kind: 'visuals', html });
    }
    cursor = end;
  }
  if (cursor < text.length || parts.length === 0) {
    parts.push({ kind: 'text', text: text.slice(cursor) });
  }
  return parts;
}

export function stripVisualStorytellingBlocks(text: string): string {
  return text.replace(visualsBlockRegex, ' ');
}

export function stripFontTags(text: string): string {
  return text.replace(/<\/?font\b[^>]*>/gi, '');
}

/**
 * `<visuals>` blocks style themselves with `<style>` elements (evidence labels,
 * forms, lock screens). The markup goes through the tokenizing allow-list like
 * any chat HTML, which drops `<style>` outright, so the CSS is lifted out first,
 * sanitized on its own, and put back.
 *
 * The CSS gets the same declaration rules as a `style=""` attribute (no
 * `url(`, `expression(`, `@import`, `behavior`, …) and every selector is
 * prefixed with the visuals container, so a block can style its own card but
 * cannot restyle or hide the app around it.
 */
export function sanitizeVisualStorytellingHtml(rawHtml: string): string {
  const styleSheets: string[] = [];
  const withoutStyles = rawHtml.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_match, css: string) => {
    const safe = sanitizeVisualsCss(css);
    if (safe) styleSheets.push(safe);
    return '';
  });
  // An unclosed <style> (a truncated stream) is left for the allow-list,
  // which drops it, rather than being guessed at.
  const markup = sanitizeChatHtml(withoutStyles);
  return styleSheets.length > 0 ? `<style>${styleSheets.join('\n')}</style>${markup}` : markup;
}

const VISUALS_SCOPE = '.chat-visual-storytelling';

/** Top-level `prelude { body }` blocks, with brace nesting respected. */
function cssBlocks(css: string): Array<{ prelude: string; body: string }> {
  const blocks: Array<{ prelude: string; body: string }> = [];
  let index = 0;
  while (index < css.length) {
    const open = css.indexOf('{', index);
    if (open < 0) break;
    // Statements with no block (`@import …;`, `@charset …;`) end in ';' before
    // the next '{'; only the text after the last one belongs to this block.
    const prelude = css.slice(index, open).split(';').pop()!.trim();
    let depth = 1;
    let close = open + 1;
    while (close < css.length && depth > 0) {
      if (css[close] === '{') depth += 1;
      else if (css[close] === '}') depth -= 1;
      close += 1;
    }
    if (depth !== 0) break; // unbalanced: drop the remainder
    blocks.push({ prelude, body: css.slice(open + 1, close - 1) });
    index = close;
  }
  return blocks;
}

function scopedSelectors(prelude: string): string {
  return prelude
    .split(',')
    .map((selector) => selector.trim())
    .filter((selector) => selector && !/[{}]/.test(selector))
    .map((selector) => `${VISUALS_SCOPE} ${selector}`)
    .join(', ');
}

function sanitizeCssRules(css: string, nested: boolean): string {
  const out: string[] = [];
  for (const { prelude, body } of cssBlocks(css)) {
    if (prelude.startsWith('@')) {
      if (nested) continue;
      const media = /^@media\s+([a-z0-9\s(),.:-]+)$/i.exec(prelude);
      if (media) {
        const inner = sanitizeCssRules(body, true);
        if (inner) out.push(`@media ${media[1].trim()}{${inner}}`);
        continue;
      }
      const keyframes = /^@(-webkit-)?keyframes\s+([a-z0-9_-]+)$/i.exec(prelude);
      if (keyframes) {
        const frames = cssBlocks(body)
          .filter((frame) => /^(?:from|to|\d{1,3}(?:\.\d+)?%)(?:\s*,\s*(?:from|to|\d{1,3}(?:\.\d+)?%))*$/i.test(frame.prelude))
          .map((frame) => `${frame.prelude}{${sanitizeInlineStyle(frame.body)}}`)
          .join('');
        if (frames) out.push(`@${keyframes[1] ?? ''}keyframes ${keyframes[2]}{${frames}}`);
      }
      // Every other at-rule (@import, @font-face, @namespace, @page…) is dropped.
      continue;
    }
    const selectors = scopedSelectors(prelude);
    const declarations = sanitizeInlineStyle(body);
    if (selectors && declarations) out.push(`${selectors}{${declarations}}`);
  }
  return out.join('\n');
}

function sanitizeVisualsCss(rawCss: string): string {
  const css = decodeHtmlEntities(rawCss).replace(/\/\*[\s\S]*?\*\//g, '');
  // '<' never appears in legitimate CSS and is the only way to break out of
  // the <style> element this is written back into.
  if (css.includes('<')) return '';
  const safe = sanitizeCssRules(css, false);
  return safe.includes('<') ? '' : safe;
}

const DROPPED_HTML_CONTAINERS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'svg',
  'math',
  'form',
  'textarea',
  'input',
  'select',
  'button',
  'noscript',
  'template',
]);

const ALLOWED_CHAT_HTML_TAGS = new Set([
  'details',
  'summary',
  'div',
  'span',
  'font',
  'b',
  'i',
  'em',
  'strong',
  'u',
  's',
  'del',
  'ins',
  'small',
  'sub',
  'sup',
  'mark',
  'code',
  'pre',
  'blockquote',
  'hr',
  'br',
  'p',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'img',
]);

const VOID_CHAT_HTML_TAGS = new Set(['br', 'hr', 'img']);

const GLOBAL_ALLOWED_ATTRS = new Set(['class', 'style', 'title']);
const TAG_ALLOWED_ATTRS: Record<string, ReadonlySet<string>> = {
  details: new Set(['open']),
  font: new Set(['color', 'size', 'face']),
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan']),
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function escapeAttrValue(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isSafeChatUrl(rawValue: string, allowDataImage: boolean): boolean {
  const decoded = decodeHtmlEntities(rawValue);
  // Strip ASCII control characters and whitespace when inspecting scheme.
  let normalized = '';
  for (let i = 0; i < decoded.length; i += 1) {
    const code = decoded.charCodeAt(i);
    if (code <= 32 || code === 127) continue;
    normalized += decoded[i];
  }
  const lower = normalized.toLowerCase();
  if (!lower) return false;
  if (lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('#')) {
    return true;
  }
  if (allowDataImage && /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(lower)) {
    return true;
  }
  return false;
}

function sanitizeInlineStyle(rawStyle: string): string {
  const decoded = decodeHtmlEntities(rawStyle);
  const safeDecls: string[] = [];
  for (const part of decoded.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    const val = trimmed.slice(colon + 1).trim();
    if (!/^[a-z-]+$/.test(prop) || !val) continue;
    if (prop === 'behavior' || prop === '-moz-binding' || prop === 'content') continue;
    if (/expression\s*\(|javascript:|vbscript:|@import|url\s*\(/i.test(val)) continue;
    safeDecls.push(`${prop}:${val}`);
  }
  return safeDecls.join(';');
}

function parseAndSanitizeTagAttributes(tag: string, rawAttrs: string): string {
  const allowedForTag = TAG_ALLOWED_ATTRS[tag];
  const attrsOut: string[] = [];
  let i = 0;
  const len = rawAttrs.length;

  while (i < len) {
    // Skip whitespace and stray slashes (e.g. `<details/open/ontoggle=...>`)
    while (i < len && (rawAttrs[i] <= ' ' || rawAttrs[i] === '/')) i += 1;
    if (i >= len) break;

    const nameStart = i;
    while (i < len && rawAttrs[i] > ' ' && rawAttrs[i] !== '=' && rawAttrs[i] !== '/' && rawAttrs[i] !== '>') {
      i += 1;
    }
    const rawName = rawAttrs.slice(nameStart, i).toLowerCase();
    while (i < len && rawAttrs[i] <= ' ') i += 1;

    let value: string | null = null;
    if (i < len && rawAttrs[i] === '=') {
      i += 1;
      while (i < len && rawAttrs[i] <= ' ') i += 1;
      if (i < len && (rawAttrs[i] === '"' || rawAttrs[i] === "'")) {
        const quote = rawAttrs[i];
        i += 1;
        const valStart = i;
        while (i < len && rawAttrs[i] !== quote) i += 1;
        value = rawAttrs.slice(valStart, i);
        if (i < len && rawAttrs[i] === quote) i += 1;
      } else {
        const valStart = i;
        while (i < len && rawAttrs[i] > ' ' && rawAttrs[i] !== '>') i += 1;
        value = rawAttrs.slice(valStart, i);
      }
    }

    if (!rawName || !/^[a-z][a-z0-9-]*$/.test(rawName)) continue;
    if (rawName.startsWith('on')) continue;
    if (!GLOBAL_ALLOWED_ATTRS.has(rawName) && !allowedForTag?.has(rawName)) continue;

    if (rawName === 'open') {
      attrsOut.push('open');
      continue;
    }
    if (value === null) continue;

    if (rawName === 'style') {
      const safeStyle = sanitizeInlineStyle(value);
      if (safeStyle) {
        attrsOut.push(`style="${escapeAttrValue(safeStyle)}"`);
      }
      continue;
    }
    if (rawName === 'href') {
      if (isSafeChatUrl(value, false)) {
        attrsOut.push(`href="${escapeAttrValue(decodeHtmlEntities(value).trim())}"`);
      }
      continue;
    }
    if (rawName === 'src') {
      if (isSafeChatUrl(value, true)) {
        attrsOut.push(`src="${escapeAttrValue(decodeHtmlEntities(value).trim())}"`);
      }
      continue;
    }
    if (rawName === 'target') {
      if (value === '_blank') {
        attrsOut.push('target="_blank"');
      }
      continue;
    }
    if (rawName === 'rel') {
      attrsOut.push('rel="noopener noreferrer"');
      continue;
    }
    attrsOut.push(`${rawName}="${escapeAttrValue(decodeHtmlEntities(value))}"`);
  }

  return attrsOut.length > 0 ? ` ${attrsOut.join(' ')}` : '';
}

/**
 * Tokenizing allowlist HTML sanitizer for regex-produced rich chat HTML.
 * Drops unsafe tags and their subtrees, strips all event handlers and dangerous
 * URL/CSS constructs (including entity/slash-obfuscated variants), and
 * re-serializes only allowlisted tags and attributes.
 */
export function sanitizeChatHtml(rawHtml: string): string {
  let out = '';
  let i = 0;
  const len = rawHtml.length;
  let droppedTag: string | null = null;
  let droppedDepth = 0;

  while (i < len) {
    const lt = rawHtml.indexOf('<', i);
    if (lt === -1) {
      if (!droppedTag) out += rawHtml.slice(i);
      break;
    }
    if (!droppedTag && lt > i) {
      out += rawHtml.slice(i, lt);
    }

    // Drop HTML comments completely.
    if (rawHtml.startsWith('<!--', lt)) {
      const commentEnd = rawHtml.indexOf('-->', lt + 4);
      i = commentEnd === -1 ? len : commentEnd + 3;
      continue;
    }

    // Find tag end while respecting quoted attribute values.
    let j = lt + 1;
    let inQuote: '"' | "'" | null = null;
    while (j < len) {
      const ch = rawHtml[j];
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        break;
      }
      j += 1;
    }
    if (j >= len) {
      // Unterminated tag — escape as literal text if not inside a dropped container.
      if (!droppedTag) out += '&lt;' + rawHtml.slice(lt + 1);
      break;
    }

    const inside = rawHtml.slice(lt + 1, j);
    i = j + 1;

    const tagMatch = /^\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*)$/.exec(inside);
    if (!tagMatch) {
      if (!droppedTag) out += '&lt;' + inside + '&gt;';
      continue;
    }
    const isClosing = tagMatch[1] === '/';
    const tagName = tagMatch[2].toLowerCase();
    const rest = tagMatch[3];
    const isSelfClosing = !isClosing && /\/\s*$/.test(rest);

    if (droppedTag) {
      if (tagName === droppedTag) {
        if (isClosing) {
          droppedDepth -= 1;
          if (droppedDepth <= 0) {
            droppedTag = null;
            droppedDepth = 0;
          }
        } else if (!isSelfClosing) {
          droppedDepth += 1;
        }
      }
      continue;
    }

    if (DROPPED_HTML_CONTAINERS.has(tagName)) {
      if (!isClosing && !isSelfClosing) {
        droppedTag = tagName;
        droppedDepth = 1;
      }
      continue;
    }

    if (!ALLOWED_CHAT_HTML_TAGS.has(tagName)) {
      continue;
    }

    if (isClosing) {
      if (!VOID_CHAT_HTML_TAGS.has(tagName)) {
        out += `</${tagName}>`;
      }
      continue;
    }

    const attrPart = isSelfClosing ? rest.replace(/\/\s*$/, '') : rest;
    const cleanAttrs = parseAndSanitizeTagAttributes(tagName, attrPart);
    out += `<${tagName}${cleanAttrs}>`;
  }

  return out;
}

/**
 * Close any tags a streamed reply left open so a truncated `<visuals>` block
 * cannot swallow the rest of the message. Only the common container tags that
 * roleplay HTML uses are balanced; anything else is left untouched.
 */
export function balanceVisualStorytellingHtml(rawHtml: string): string {
  const stack: string[] = [];
  const tagRegex = /<(\/?)(details|summary|div|p|span|font|b|i|em|strong|ul|ol|li|table|tr|td|th)\b[^>]*?(\/?)>/gi;
  for (const match of rawHtml.matchAll(tagRegex)) {
    const [, closing, name, selfClosing] = match;
    const tag = (name ?? '').toLowerCase();
    if (!tag || selfClosing) continue;
    if (closing) {
      const openIndex = stack.lastIndexOf(tag);
      if (openIndex !== -1) stack.length = openIndex;
    } else {
      stack.push(tag);
    }
  }
  return stack.reduceRight((acc, tag) => `${acc}</${tag}>`, rawHtml);
}

export type RichChatSegment =
  | { kind: 'text'; text: string }
  | { kind: 'visuals'; html: string }
  | { kind: 'html'; html: string; inline: boolean };

function findBalancedTagEnd(
  text: string,
  startIndex: number,
  tagName: 'details' | 'div' | 'span' | 'font',
): number {
  const tokenRe = new RegExp(`<(\\/?)${tagName}\\b[^>]*?(/?)>`, 'gi');
  tokenRe.lastIndex = startIndex;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    const isClosing = match[1] === '/';
    const isSelfClosing = match[2] === '/';
    if (isSelfClosing) {
      if (depth === 0) return tokenRe.lastIndex;
      continue;
    }
    if (isClosing) {
      depth -= 1;
      if (depth <= 0) {
        return tokenRe.lastIndex;
      }
    } else {
      depth += 1;
    }
  }
  return text.length;
}

const RICH_TOKEN_START_RE =
  /<visuals\b[^>]*>|<!--\s*GFX_START\s*-->|<details\b[^>]*>|<div\b[^>]*>|<span\b[^>]*\bstyle\s*=[^>]*>|<font\b[^>]*>/gi;

export function containsRichChatHtml(text: string): boolean {
  RICH_TOKEN_START_RE.lastIndex = 0;
  return RICH_TOKEN_START_RE.test(text);
}

export function splitRichChatSegments(
  text: string,
  options?: { allowRichHtml?: boolean },
): RichChatSegment[] {
  if (!options?.allowRichHtml) {
    return splitVisualStorytellingParts(text);
  }
  const parts: RichChatSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    RICH_TOKEN_START_RE.lastIndex = cursor;
    const match = RICH_TOKEN_START_RE.exec(text);
    if (!match) {
      parts.push({ kind: 'text', text: text.slice(cursor) });
      break;
    }
    const start = match.index;
    if (start > cursor) {
      parts.push({ kind: 'text', text: text.slice(cursor, start) });
    }
    const token = match[0];
    const lower = token.toLowerCase();

    if (lower.startsWith('<visuals')) {
      const closeRe = /<\/visuals>/gi;
      closeRe.lastIndex = start + token.length;
      const closeMatch = closeRe.exec(text);
      const end = closeMatch ? closeMatch.index + closeMatch[0].length : text.length;
      const inner = text
        .slice(start + token.length, closeMatch ? closeMatch.index : text.length)
        .trim();
      if (inner) {
        parts.push({ kind: 'visuals', html: inner });
      }
      cursor = end;
      continue;
    }

    if (lower.startsWith('<!--')) {
      const closeRe = /<!--\s*GFX_END\s*-->/gi;
      closeRe.lastIndex = start + token.length;
      const closeMatch = closeRe.exec(text);
      const end = closeMatch ? closeMatch.index + closeMatch[0].length : text.length;
      const inner = text
        .slice(start + token.length, closeMatch ? closeMatch.index : text.length)
        .trim();
      if (inner) {
        parts.push({ kind: 'html', inline: false, html: inner });
      }
      cursor = end;
      continue;
    }

    if (lower.startsWith('<details')) {
      const end = findBalancedTagEnd(text, start, 'details');
      const html = text.slice(start, end).trim();
      if (html) {
        parts.push({ kind: 'html', inline: false, html });
      }
      cursor = end;
      continue;
    }

    if (lower.startsWith('<div')) {
      const end = findBalancedTagEnd(text, start, 'div');
      const html = text.slice(start, end).trim();
      if (html) {
        parts.push({ kind: 'html', inline: false, html });
      }
      cursor = end;
      continue;
    }

    if (lower.startsWith('<span')) {
      const end = findBalancedTagEnd(text, start, 'span');
      if (end > start + token.length) {
        parts.push({ kind: 'html', inline: true, html: text.slice(start, end) });
        cursor = end;
        continue;
      }
    }

    if (lower.startsWith('<font')) {
      const end = findBalancedTagEnd(text, start, 'font');
      if (end > start + token.length) {
        parts.push({ kind: 'html', inline: true, html: text.slice(start, end) });
        cursor = end;
        continue;
      }
    }

    // Fallback: advance past unmatched opening tag as plain text.
    parts.push({ kind: 'text', text: token });
    cursor = start + token.length;
  }

  return parts.length > 0 ? parts : [{ kind: 'text', text }];
}

export const dialogueColors = [
  '#d59645',
  '#3fa8c5',
  '#c75c9a',
  '#5fae68',
  '#8a73c9',
  '#c65f5f',
  '#c7af45',
  '#3aa091',
  '#7eb9c5',
  '#ad6ec5',
];

export function extractDialogueQuotes(text: string): ExtractedQuote[] {
  // Single left-to-right pass. Models and translators frequently MIX quote styles
  // (e.g. a German opening low-9 quote paired with a straight " close); a per-style
  // regex then mis-pairs the straight closers and captures the narration BETWEEN
  // quotes as a "quote". Opening on any opener and closing on the next matching
  // closer handles mixed and consistent styles alike, in text order (stable ids).
  const proseText = stripVisualStorytellingBlocks(text);
  const straight = '"';
  const low = String.fromCharCode(0x201e); // German opening low-9 quote
  const high = String.fromCharCode(0x201c); // German/curly opening high quote
  const right = String.fromCharCode(0x201d); // curly closing quote
  const guillemetOpen = String.fromCharCode(0xab);
  const guillemetClose = String.fromCharCode(0xbb);
  const closersByOpener: Record<string, string> = {
    [straight]: straight + right,
    [low]: straight + high + right,
    [high]: straight + right,
    [guillemetOpen]: guillemetClose,
    [guillemetClose]: guillemetOpen,
  };
  const quotes: ExtractedQuote[] = [];
  let cursor = 0;
  while (cursor < proseText.length) {
    const closers = closersByOpener[proseText[cursor]];
    if (closers) {
      let end = -1;
      for (let scan = cursor + 1; scan < proseText.length; scan += 1) {
        if (closers.includes(proseText[scan])) {
          end = scan;
          break;
        }
      }
      if (end >= 0) {
        quotes.push({ index: quotes.length, text: proseText.slice(cursor, end + 1) });
        cursor = end + 1;
        continue;
      }
    }
    cursor += 1;
  }
  return quotes;
}

export function coloredDialogueParts(text: string, dialogue: ChatDialogueQuote[]) {
  let searchFrom = 0;
  const ranges = dialogue
    .map((quote) => {
      const matchStart = text
        .toLocaleLowerCase()
        .indexOf(quote.text.toLocaleLowerCase(), searchFrom);
      if (matchStart < 0) {
        return undefined;
      }
      let start = matchStart;
      let end = matchStart + quote.text.length;
      if (start > 0 && /["“]/.test(text[start - 1])) {
        start -= 1;
      }
      if (end < text.length && /["”]/.test(text[end])) {
        end += 1;
      }
      searchFrom = end;
      return { start, end, quote };
    })
    .filter((range): range is NonNullable<typeof range> => !!range)
    .sort((left, right) => left.start - right.start)
    .filter((range, index, ranges) => index === 0 || range.start >= ranges[index - 1].end);

  if (ranges.length === 0) {
    return [{ text }];
  }

  const parts: Array<{ text: string; speakerName?: string }> = [];
  let cursor = 0;
  ranges.forEach((range) => {
    if (range.start > cursor) {
      parts.push({ text: text.slice(cursor, range.start) });
    }
    parts.push({ text: text.slice(range.start, range.end), speakerName: range.quote.speakerName });
    cursor = range.end;
  });
  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor) });
  }
  return parts;
}

export function quotedSpeechParts(text: string) {
  // Reuse the shared quote tokenizer so mixed quote styles are handled exactly
  // like speaker highlighting. The previous per-style regex mis-bounded a German
  // opening closed by a straight quote and spilled trailing narration into the
  // speech span (also affecting TTS speech/narration segmentation).
  const quotes = extractDialogueQuotes(text);
  if (quotes.length === 0) {
    return [{ text }];
  }

  const parts: Array<{ text: string; isSpeech?: boolean }> = [];
  let cursor = 0;
  for (const quote of quotes) {
    const start = text.indexOf(quote.text, cursor);
    if (start < 0) {
      continue;
    }
    const end = start + quote.text.length;
    if (start > cursor) {
      parts.push({ text: text.slice(cursor, start) });
    }
    parts.push({ text: text.slice(start, end), isSpeech: true });
    cursor = end;
  }
  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor) });
  }
  return parts;
}

/** Inner span of each `*...*` run, excluding the asterisks themselves. */
export type ThoughtRange = { start: number; end: number };

export function thoughtRanges(text: string): ThoughtRange[] {
  return [...text.matchAll(/\*(?:[^\s*][\s\S]*?[^\s*]|[^\s*])\*/g)].map((match) => {
    const start = match.index ?? 0;
    return { start: start + 1, end: start + match[0].length - 1 };
  });
}

/**
 * Splits one slice of a larger text into italic / plain runs.
 *
 * Callers split prose by speech first, so an italic run that contains a quoted
 * phrase arrives here as two fragments, one holding the opening asterisk and
 * one the closing. Matching `*...*` within a fragment finds neither, which is
 * why such narration used to render its asterisks literally. Ranges are
 * therefore measured once on the whole text and clipped to each fragment.
 *
 * `offset` is where `text` starts inside the text the ranges were measured on.
 */
export function thoughtPartsAt(text: string, offset: number, ranges: ThoughtRange[]) {
  if (ranges.length === 0) {
    return [{ text }];
  }

  const parts: Array<{ text: string; isThought?: boolean }> = [];
  const end = offset + text.length;
  const local = (index: number) => text.slice(index - offset);
  const localSlice = (from: number, to: number) => text.slice(from - offset, to - offset);
  let cursor = offset;

  for (const range of ranges) {
    const openAsterisk = range.start - 1;
    const closeAsterisk = range.end;
    if (closeAsterisk < cursor || openAsterisk >= end) continue;

    const plainEnd = Math.min(Math.max(openAsterisk, cursor), end);
    if (plainEnd > cursor) {
      parts.push({ text: localSlice(cursor, plainEnd) });
    }

    const italicFrom = Math.max(range.start, cursor);
    const italicTo = Math.min(range.end, end);
    if (italicTo > italicFrom) {
      parts.push({ text: localSlice(italicFrom, italicTo), isThought: true });
    }

    // Skipping to just past the closing asterisk drops both delimiters, so the
    // literal '*' never reaches the chat.
    cursor = Math.min(Math.max(closeAsterisk + 1, cursor), end);
  }

  if (cursor < end) {
    parts.push({ text: local(cursor) });
  }
  return parts.length > 0 ? parts : [{ text: '' }];
}

export function thoughtParts(text: string) {
  return thoughtPartsAt(text, 0, thoughtRanges(text));
}

export function thoughtStyleClass(style: 'bold' | 'italic' | 'light') {
  return `thought-text ${style}`;
}

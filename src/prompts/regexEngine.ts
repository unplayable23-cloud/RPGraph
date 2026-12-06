import type { PromptRegexScript } from './promptPresets';

export interface RegexExecutionContext {
  /** SillyTavern placement code: 1 = user input, 2 = AI output. */
  placement: 1 | 2;
  /** Distance from the newest message in history (0 = newest, increasing backward). */
  depth: number;
  user?: string;
  char?: string;
}

export interface CompiledStRegex {
  regex: RegExp | null;
  error?: string;
}

const REGEX_LITERAL_RE = /^\/([\s\S]*)\/([a-z]*)$/i;
const SUPPORTED_FLAGS = new Set(['g', 'i', 'm', 's', 'u', 'v', 'd', 'y']);

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function substituteMacrosInPattern(
  pattern: string,
  options?: { substituteRegex?: number; user?: string; char?: string },
): string {
  const mode = options?.substituteRegex ?? 0;
  if (mode !== 1 && mode !== 2) {
    return pattern;
  }
  const transform = (value: string) => (mode === 2 ? escapeRegExp(value) : value);
  let out = pattern;
  if (options?.user?.trim()) {
    const userVal = transform(options.user.trim());
    out = out.replace(/\{\{\s*user\s*\}\}/gi, () => userVal);
  }
  if (options?.char?.trim()) {
    const charVal = transform(options.char.trim());
    out = out.replace(/\{\{\s*char\s*\}\}/gi, () => charVal);
  }
  return out;
}

function substituteMacrosInReplacement(
  replacement: string,
  ctx: { user?: string; char?: string },
): string {
  let out = replacement;
  if (ctx.user?.trim()) {
    const userVal = ctx.user.trim();
    out = out.replace(/\{\{\s*user\s*\}\}/gi, () => userVal);
  }
  if (ctx.char?.trim()) {
    const charVal = ctx.char.trim();
    out = out.replace(/\{\{\s*char\s*\}\}/gi, () => charVal);
  }
  return out;
}

/**
 * Compile a SillyTavern regex string (`/pattern/flags` or raw `pattern`) safely.
 * Never throws; returns `{ regex: null, error }` when invalid.
 */
export function compileStRegex(
  findRegex: string,
  options?: { substituteRegex?: number; user?: string; char?: string },
): CompiledStRegex {
  const trimmed = findRegex.trim();
  if (!trimmed) {
    return { regex: null, error: 'Empty regex pattern' };
  }

  let pattern = trimmed;
  let flags = 'g';
  const literalMatch = REGEX_LITERAL_RE.exec(trimmed);
  if (literalMatch) {
    pattern = literalMatch[1];
    flags = literalMatch[2];
    if (!pattern) {
      return { regex: null, error: 'Empty regex pattern' };
    }
    for (const ch of flags) {
      if (!SUPPORTED_FLAGS.has(ch)) {
        return { regex: null, error: `Unsupported regex flag "${ch}"` };
      }
    }
  }

  const substituted = substituteMacrosInPattern(pattern, options);
  try {
    return { regex: new RegExp(substituted, flags) };
  } catch (error) {
    return {
      regex: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function trimMatchedString(matched: string, trimStrings: readonly string[]): string {
  let out = matched;
  for (const trimEntry of trimStrings) {
    if (!trimEntry) continue;
    out = out.split(trimEntry).join('');
  }
  return out;
}

function matchesDepth(script: PromptRegexScript, depth: number): boolean {
  if (script.minDepth !== null && depth < script.minDepth) {
    return false;
  }
  if (script.maxDepth !== null && depth > script.maxDepth) {
    return false;
  }
  return true;
}

function matchesMode(script: PromptRegexScript, mode: 'prompt' | 'display'): boolean {
  if (!script.promptOnly && !script.markdownOnly) {
    return true;
  }
  return mode === 'prompt' ? script.promptOnly : script.markdownOnly;
}

function applySingleScript(
  text: string,
  script: PromptRegexScript,
  ctx: RegexExecutionContext,
): string {
  const { regex } = compileStRegex(script.findRegex, {
    substituteRegex: script.substituteRegex,
    user: ctx.user,
    char: ctx.char,
  });
  if (!regex) {
    return text;
  }

  const nonEmptyTrims = script.trimStrings.filter((entry) => entry.length > 0);
  const rawReplacement = substituteMacrosInReplacement(script.replaceString, ctx);
  const hasMatchToken = /\{\{\s*match\s*\}\}/i.test(rawReplacement);

  // Fast path when no trimStrings, no {{match}} placeholder, and no macro-injected `$` ambiguity.
  const hasMacroReplacement = /\{\{\s*(?:user|char)\s*\}\}/i.test(script.replaceString);
  if (nonEmptyTrims.length === 0 && !hasMatchToken && !hasMacroReplacement) {
    return text.replace(regex, rawReplacement);
  }

  return text.replace(regex, (...args: unknown[]) => {
    const fullMatch = String(args[0] ?? '');
    const trimmedMatch = trimMatchedString(fullMatch, nonEmptyTrims);
    // Capture groups sit between index 1 and the offset number.
    const groups: string[] = [];
    for (let i = 1; i < args.length; i += 1) {
      if (typeof args[i] === 'number') break;
      groups.push(typeof args[i] === 'string' ? trimMatchedString(args[i] as string, nonEmptyTrims) : '');
    }

    // Single-pass expansion of {{match}} and $$, $&, $n so `$` inside matched text is never re-expanded.
    return rawReplacement.replace(
      /\{\{\s*match\s*\}\}|\$(\$|&|\d{1,2})/gi,
      (token, dollarRef?: string) => {
        if (dollarRef === undefined) {
          return trimmedMatch;
        }
        if (dollarRef === '$') return '$';
        if (dollarRef === '&') return trimmedMatch;
        const groupIdx = Number(dollarRef) - 1;
        if (groupIdx >= 0 && groupIdx < groups.length) {
          return groups[groupIdx];
        }
        return token;
      },
    );
  });
}

function runRegexScripts(
  text: string,
  scripts: readonly PromptRegexScript[] | undefined,
  mode: 'prompt' | 'display',
  ctx: RegexExecutionContext,
): string {
  if (!text || !scripts || scripts.length === 0) {
    return text;
  }
  let current = text;
  for (const script of scripts) {
    if (script.disabled) continue;
    if (!script.placement.includes(ctx.placement)) continue;
    if (!matchesMode(script, mode)) continue;
    if (!matchesDepth(script, ctx.depth)) continue;
    try {
      current = applySingleScript(current, script, ctx);
    } catch {
      // Never crash prompt building or UI rendering on a runtime regex failure.
    }
  }
  return current;
}

export function applyPromptRegexScripts(
  text: string,
  scripts: readonly PromptRegexScript[] | undefined,
  ctx: RegexExecutionContext,
): string {
  return runRegexScripts(text, scripts, 'prompt', ctx);
}

export function applyDisplayRegexScripts(
  text: string,
  scripts: readonly PromptRegexScript[] | undefined,
  ctx: RegexExecutionContext,
): string {
  return runRegexScripts(text, scripts, 'display', ctx);
}

export function createHistoryRegexTransform(
  scripts: readonly PromptRegexScript[] | undefined,
  vars?: { user?: string; char?: string },
): ((text: string, role: 'user' | 'output', depth: number) => string) | undefined {
  if (!scripts || scripts.length === 0) {
    return undefined;
  }
  const hasPromptEligible = scripts.some(
    (script) =>
      !script.disabled &&
      matchesMode(script, 'prompt') &&
      (script.placement.includes(1) || script.placement.includes(2)),
  );
  if (!hasPromptEligible) {
    return undefined;
  }
  return (text, role, depth) =>
    applyPromptRegexScripts(text, scripts, {
      placement: role === 'user' ? 1 : 2,
      depth,
      user: vars?.user,
      char: vars?.char,
    });
}

import { describe, expect, it } from 'vitest';
import {
  balanceVisualStorytellingHtml,
  extractSceneHeader,
  sanitizeChatHtml,
  sanitizeVisualStorytellingHtml,
  splitRichChatSegments,
  splitVisualStorytellingParts,
  stripFontTags,
  stripSceneHeader,
  stripVisualStorytellingBlocks,
  thoughtParts,
  thoughtPartsAt,
  thoughtRanges,
} from './textRendering';

describe('splitVisualStorytellingParts', () => {
  it('returns plain chat text as a single text segment', () => {
    expect(splitVisualStorytellingParts('She smiled.')).toEqual([
      { kind: 'text', text: 'She smiled.' },
    ]);
  });

  it('separates a <visuals> block from the prose around it', () => {
    const parts = splitVisualStorytellingParts(
      'Before.\n<visuals><div class="card">Hi</div></visuals>\nAfter.',
    );
    expect(parts.map((part) => part.kind)).toEqual(['text', 'visuals', 'text']);
    expect(parts[1]).toEqual({ kind: 'visuals', html: '<div class="card">Hi</div>' });
    expect(parts[0]).toEqual({ kind: 'text', text: 'Before.\n' });
    expect(parts[2]).toEqual({ kind: 'text', text: '\nAfter.' });
  });

  it('supports multiple blocks and drops empty ones', () => {
    const parts = splitVisualStorytellingParts('<visuals>A</visuals><visuals>  </visuals>');
    expect(parts.filter((part) => part.kind === 'visuals')).toHaveLength(1);
  });
});

describe('stripVisualStorytellingBlocks', () => {
  it('removes markup so only spoken prose is left for TTS', () => {
    expect(
      stripVisualStorytellingBlocks('"Hello."<visuals><b>art</b></visuals>"Bye."'),
    ).not.toContain('visuals');
  });
});

describe('stripFontTags', () => {
  it('removes font color tags so TTS voice playback gets clean dialogue', () => {
    expect(
      stripFontTags('— <font color="#CC79A7">"Hello world."</font> *smiles*'),
    ).toBe('— "Hello world." *smiles*');
  });
});

describe('sanitizeVisualStorytellingHtml', () => {
  it('removes script, iframe, and inline handlers', () => {
    const dirty =
      '<div onclick="steal()"><script>alert(1)</script><iframe src="x"></iframe><b>ok</b></div>';
    const clean = sanitizeVisualStorytellingHtml(dirty);
    expect(clean).not.toMatch(/script|iframe|onclick/i);
    expect(clean).toContain('<b>ok</b>');
  });

  it('strips javascript: urls from href and src', () => {
    const clean = sanitizeVisualStorytellingHtml(
      '<a href="javascript:evil()">x</a><img src="javascript:evil()">',
    );
    expect(clean.toLowerCase()).not.toContain('javascript:');
  });

  it('keeps ordinary formatting markup intact', () => {
    const html = '<div class="scene"><p>Rain.</p></div>';
    expect(sanitizeVisualStorytellingHtml(html)).toBe(html);
  });

  it('blocks slash-separated event handlers and svg onload payloads', () => {
    const slashHandler =
      '<div/onmouseover="window.rpgraph.deleteFile(\'Save.json\',\'files\')">hover</div>';
    const svgPayload = '<svg/onload=alert(1)><script>alert(2)</script></svg>';
    const imgPayload = '<img/src="x"/onerror="alert(3)">';

    const cleanDiv = sanitizeVisualStorytellingHtml(slashHandler);
    expect(cleanDiv.toLowerCase()).not.toContain('onmouseover');
    expect(cleanDiv).toContain('hover');

    const cleanSvg = sanitizeVisualStorytellingHtml(svgPayload);
    expect(cleanSvg.toLowerCase()).not.toContain('svg');
    expect(cleanSvg.toLowerCase()).not.toContain('onload');

    const cleanImg = sanitizeVisualStorytellingHtml(imgPayload);
    expect(cleanImg.toLowerCase()).not.toContain('onerror');
  });
});

describe('balanceVisualStorytellingHtml', () => {
  it('leaves already balanced markup unchanged', () => {
    const html = '<div class="scene"><p>Rain.</p></div>';
    expect(balanceVisualStorytellingHtml(html)).toBe(html);
  });

  it('closes tags left open by a truncated stream', () => {
    expect(balanceVisualStorytellingHtml('<div class="card"><p>Rain'))
      .toBe('<div class="card"><p>Rain</p></div>');
  });

  it('closes nested lists in reverse order', () => {
    // Two <li> opens => two closers; the browser folds the empty one.
    expect(balanceVisualStorytellingHtml('<ul><li>One'))
      .toBe('<ul><li>One</li></ul>');
  });
});

describe('extractSceneHeader and stripSceneHeader', () => {
  it('extracts location, weather, and scene description', () => {
    const text =
      "📍 Carter Residence, Dining Room | 🌧️ Light rain, 12°C\nScene: Sunday dinner at the Carters'. Tension rises.\n\nJack looked at the clock.";
    const { header, bodyText } = extractSceneHeader(text);
    expect(header).toEqual({
      location: 'Carter Residence, Dining Room',
      weather: '🌧️ Light rain, 12°C',
      scene: "Sunday dinner at the Carters'. Tension rises.",
    });
    expect(bodyText).toBe('Jack looked at the clock.');
  });

  it('handles bracketed header with optional scene icon', () => {
    const text =
      '[ 📍 Richmond, London | ☀️ Sunny, 22°C ]\n[ 🎬 Scene: Ted meets with Rebecca. ]\n\nStory begins.';
    const { header, bodyText } = extractSceneHeader(text);
    expect(header).toEqual({
      location: 'Richmond, London',
      weather: '☀️ Sunny, 22°C',
      scene: 'Ted meets with Rebecca.',
    });
    expect(bodyText).toBe('Story begins.');
  });

  it('handles location-only header', () => {
    const text = '📍 Baker Street, London\n\nRain outside.';
    const { header, bodyText } = extractSceneHeader(text);
    expect(header?.location).toBe('Baker Street, London');
    expect(header?.weather).toBeUndefined();
    expect(bodyText).toBe('Rain outside.');
  });

  it('extracts MEMX-style bracketed headers where time and date precede the location pin', () => {
    const text =
      '[ ⏰ Time 10:32 AM | 📅 Day 3 - Wednesday, August 26, 2026 Modern Era | 📍 Location Youngstown, Ohio - Federal Street, Outside Mahoning County APA | 🌧️ Light Rain, 63°F ]\n\nThe glass door swings shut behind you.';
    const { header, bodyText } = extractSceneHeader(text);
    expect(header).toEqual({
      location: 'Youngstown, Ohio - Federal Street, Outside Mahoning County APA',
      weather: '🌧️ Light Rain, 63°F',
      meta: [
        '⏰ Time 10:32 AM',
        '📅 Day 3 - Wednesday, August 26, 2026 Modern Era',
      ],
    });
    expect(bodyText).toBe('The glass door swings shut behind you.');
  });

  it('extracts MEMX-style headers with a trailing Scene line and Location: colon', () => {
    const text =
      '⏰ 09:15 AM | 📍 Location: Downtown Diner | ☀️ Clear, 70°F\n🎬 Scene: Morning coffee before work.\n\nSteam curls from the mug.';
    const { header, bodyText } = extractSceneHeader(text);
    expect(header).toEqual({
      location: 'Downtown Diner',
      weather: '☀️ Clear, 70°F',
      scene: 'Morning coffee before work.',
      meta: ['⏰ 09:15 AM'],
    });
    expect(bodyText).toBe('Steam curls from the mug.');
  });

  it('does not treat narrative prose containing a pin emoji as a scene header', () => {
    const text = 'He dropped a 📍 pin on the map and kept walking.';
    expect(extractSceneHeader(text)).toEqual({
      header: null,
      bodyText: text,
    });
  });

  it('returns null and leaves text untouched when no header is present', () => {
    const text = 'Just an ordinary roleplay line.';
    expect(extractSceneHeader(text)).toEqual({
      header: null,
      bodyText: text,
    });
    expect(stripSceneHeader(text)).toBe(text);
  });
});

describe('thoughtParts', () => {
  it('strips the asterisks so the symbol does not appear in italicized text', () => {
    const text = '*Italic narration, actions, memories, descriptions, and inner prose.*';
    const parts = thoughtParts(text);
    expect(parts).toEqual([
      { text: 'Italic narration, actions, memories, descriptions, and inner prose.', isThought: true },
    ]);
  });

  it('handles action tags inside dialogue lines without showing asterisks', () => {
    const text = '— "Hello." *she smiled* "How are you?"';
    const parts = thoughtParts(text);
    expect(parts).toEqual([
      { text: '— "Hello." ' },
      { text: 'she smiled', isThought: true },
      { text: ' "How are you?"' },
    ]);
  });
});

// Prose is split by speech before italics are parsed, so an italic run holding
// a quoted phrase arrives as two fragments. Matching within a fragment finds
// neither delimiter, which used to leave the asterisks on screen.
describe('thoughtPartsAt across speech fragments', () => {
  const whole =
    '*Your phone thrums once. The preview shows two words — "yo ren" — before the screen dims.*';
  const quoteStart = whole.indexOf('"yo ren"');
  const quoteEnd = quoteStart + '"yo ren"'.length;
  const fragments = [
    whole.slice(0, quoteStart),
    whole.slice(quoteStart, quoteEnd),
    whole.slice(quoteEnd),
  ];

  it('italicizes every fragment and never emits a literal asterisk', () => {
    const ranges = thoughtRanges(whole);
    expect(ranges).toHaveLength(1);

    let offset = 0;
    const rendered = fragments.map((fragment) => {
      const parts = thoughtPartsAt(fragment, offset, ranges);
      offset += fragment.length;
      return parts;
    });

    for (const parts of rendered) {
      for (const part of parts) {
        expect(part.text).not.toContain('*');
        expect(part.isThought).toBe(true);
      }
    }

    // Reassembling the fragments gives back the prose without its delimiters.
    expect(rendered.flat().map((part) => part.text).join('')).toBe(whole.slice(1, -1));
  });

  it('still separates plain text outside the italic run', () => {
    const text = 'before *inner* after';
    expect(thoughtPartsAt(text, 0, thoughtRanges(text))).toEqual([
      { text: 'before ' },
      { text: 'inner', isThought: true },
      { text: ' after' },
    ]);
  });
});

describe('splitRichChatSegments & sanitizeChatHtml', () => {
  it('preserves legacy visuals-only splitting when allowRichHtml is false', () => {
    const text = 'Hi <details><summary>A</summary>B</details> <visuals><b>V</b></visuals>';
    const parts = splitRichChatSegments(text, { allowRichHtml: false });
    expect(parts.map((p) => p.kind)).toEqual(['text', 'visuals']);
    expect(parts[0]).toEqual({
      kind: 'text',
      text: 'Hi <details><summary>A</summary>B</details> ',
    });
  });

  it('splits GFX_START blocks, nested <details>, and styled <div> cards while keeping plain prose as text', () => {
    const text = [
      'Narration before.',
      '<!-- GFX_START --><div style="color:#0f0">TERMINAL</div><!-- GFX_END -->',
      'Middle prose.',
      '<details style="margin:2px"><summary>INTERNAL STATES</summary><details><summary>WORLD STATE</summary>Body</details></details>',
      '<div style="background:#111"><div>BAR</div></div>',
      'Ending prose.',
    ].join('\n');

    const parts = splitRichChatSegments(text, { allowRichHtml: true });
    expect(parts.map((p) => p.kind)).toEqual([
      'text',
      'html',
      'text',
      'html',
      'text',
      'html',
      'text',
    ]);
    // Nested <details> stays intact as ONE balanced HTML segment
    expect(parts[3]).toEqual({
      kind: 'html',
      inline: false,
      html: '<details style="margin:2px"><summary>INTERNAL STATES</summary><details><summary>WORLD STATE</summary>Body</details></details>',
    });
    // Nested <div> card stays intact as ONE balanced HTML segment
    expect(parts[5]).toEqual({
      kind: 'html',
      inline: false,
      html: '<div style="background:#111"><div>BAR</div></div>',
    });
    expect(parts[0]).toEqual({ kind: 'text', text: 'Narration before.\n' });
    expect(parts[6]).toEqual({ kind: 'text', text: '\nEnding prose.' });
  });

  it('splits inline styled <span style> and <font color> tags while preserving surrounding prose', () => {
    const text =
      'She whispered, <span style="color:cyan;font-style:italic;">"Stay quiet."</span> Then he replied <font color="#E69F00">"Okay."</font> softly.';
    const parts = splitRichChatSegments(text, { allowRichHtml: true });
    expect(parts).toEqual([
      { kind: 'text', text: 'She whispered, ' },
      { kind: 'html', inline: true, html: '<span style="color:cyan;font-style:italic;">"Stay quiet."</span>' },
      { kind: 'text', text: ' Then he replied ' },
      { kind: 'html', inline: true, html: '<font color="#E69F00">"Okay."</font>' },
      { kind: 'text', text: ' softly.' },
    ]);
  });

  it('sanitizes dangerous tags, event handlers, javascript URLs, and CSS expression()', () => {
    const dirty =
      '<details onclick="evil()"><summary>Safe</summary><script>alert(1)</script><iframe src="x"></iframe><div style="width:expression(alert(1));color:#fab387">Body</div><a href="javascript:alert(2)">link</a></details>';
    const clean = sanitizeChatHtml(dirty);
    expect(clean).not.toMatch(/script|iframe|onclick|javascript:|expression\s*\(/i);
    expect(clean).toContain('<details');
    expect(clean).toContain('<summary>Safe</summary>');
    expect(clean).toContain('color:#fab387');
  });

  it('blocks slash-delimited handlers, entity-encoded javascript URLs, tag reconstruction, <style>, and <svg>', () => {
    const slashAttack = '<details/open/ontoggle=alert(1)><summary>Hi</summary></details>';
    const quoteAttack = '<div style="color:red"><img src="x"onerror=alert(1)></div>';
    const entityUrl = '<a href="&#106;avascript:alert(1)">click</a><a href="java&#x09;script:alert(2)">click2</a>';
    const reconstruct = '<if onclick="a"rame srcdoc="&lt;img/src=x/onerror=alert(1)&gt;"></iframe>';
    const styleAndSvg = '<style>body{display:none}</style><svg onload=alert(1)><a xlink:href="javascript:alert(1)">x</a></svg><b>safe</b>';

    expect(sanitizeChatHtml(slashAttack)).not.toMatch(/ontoggle/i);
    expect(sanitizeChatHtml(quoteAttack)).not.toMatch(/onerror/i);
    expect(sanitizeChatHtml(entityUrl)).not.toMatch(/href=/i);
    expect(sanitizeChatHtml(reconstruct)).not.toMatch(/iframe|srcdoc|onerror/i);
    const cleanedStyleSvg = sanitizeChatHtml(styleAndSvg);
    expect(cleanedStyleSvg).not.toMatch(/<style|display:none|<svg|onload|javascript/i);
    expect(cleanedStyleSvg).toContain('<b>safe</b>');
  });

  it('keeps nested <span> inside <span style> balanced as one inline HTML segment', () => {
    const text = 'Before <span style="color:cyan">Hello <span style="opacity:0.7">quietly</span> world</span> after.';
    const parts = splitRichChatSegments(text, { allowRichHtml: true });
    expect(parts).toEqual([
      { kind: 'text', text: 'Before ' },
      {
        kind: 'html',
        inline: true,
        html: '<span style="color:cyan">Hello <span style="opacity:0.7">quietly</span> world</span>',
      },
      { kind: 'text', text: ' after.' },
    ]);
  });
});

// The XSS fix routed <visuals> through the chat allow-list, which drops <style>.
// Real MEMX visuals (evidence labels, consent slips, lock screens) are styled
// entirely by <style> blocks, so they started rendering as bare text.
describe('sanitizeVisualStorytellingHtml keeps visuals styled, safely', () => {
  const label =
    '<div class="mm-chain-label"><style>.mm-chain-label{max-width:320px;background:#faf8f2;border:1px solid #9a9582}' +
    '.mm-chain-label .mm-head{font-weight:bold}</style><div class="mm-head">SPECIMEN</div></div>';

  it('keeps the CSS, scoped to the visuals container', () => {
    const out = sanitizeVisualStorytellingHtml(label);
    expect(out).toContain('<style>');
    expect(out).toContain('.chat-visual-storytelling .mm-chain-label{max-width:320px');
    expect(out).toContain('.chat-visual-storytelling .mm-chain-label .mm-head{font-weight:bold}');
    expect(out).toContain('<div class="mm-head">SPECIMEN</div>');
  });

  it('cannot restyle or hide the app around it', () => {
    const out = sanitizeVisualStorytellingHtml('<style>body{display:none} .composer, #root{opacity:0}</style><p>x</p>');
    expect(out).toContain('.chat-visual-storytelling body{display:none}');
    expect(out).toContain('.chat-visual-storytelling .composer, .chat-visual-storytelling #root{opacity:0}');
    // Once the scoped form is removed, no bare `body` rule may remain.
    expect(out.split('.chat-visual-storytelling body').join('')).not.toMatch(/body\{/);
  });

  it('drops dangerous declarations and at-rules', () => {
    const out = sanitizeVisualStorytellingHtml(
      '<style>@import url(https://evil.example/x.css);' +
      '.a{background:url(javascript:alert(1));color:red}' +
      '.b{width:expression(alert(1))}' +
      '.c{behavior:url(x.htc)}' +
      '@font-face{font-family:x;src:url(https://evil.example/f.woff)}</style><p>x</p>',
    );
    expect(out).not.toMatch(/@import|url\(|expression\(|behavior|@font-face/i);
    expect(out).toContain('.chat-visual-storytelling .a{color:red}');
  });

  it('cannot break out of the style element', () => {
    const out = sanitizeVisualStorytellingHtml('<style>.a{color:red}</style><style>.b{color:x}</style ><style>.c{}</style><script>alert(1)</script></style><p>x</p>');
    expect(out).not.toMatch(/<script/i);
    const breakout = sanitizeVisualStorytellingHtml('<style>.a{color:"</style><img src=x onerror=alert(1)>"}</style>');
    expect(breakout).not.toMatch(/onerror/i);
  });

  it('keeps @media scoped and @keyframes intact', () => {
    const out = sanitizeVisualStorytellingHtml(
      '<style>@media (max-width: 600px){.a{font-size:10px}}@keyframes blink{from{opacity:0}to{opacity:1}}</style><p>x</p>',
    );
    expect(out).toContain('@media (max-width: 600px){.chat-visual-storytelling .a{font-size:10px}}');
    expect(out).toContain('@keyframes blink{from{opacity:0}to{opacity:1}}');
  });

  it('drops an unclosed style block from a truncated stream', () => {
    const out = sanitizeVisualStorytellingHtml('<div class="x"><style>.x{color:red');
    expect(out).not.toContain('<style');
    expect(out).not.toContain('color:red');
  });

  it('survives the balancing pass that runs after it', () => {
    const balanced = balanceVisualStorytellingHtml(sanitizeVisualStorytellingHtml(label));
    expect(balanced).toContain('.chat-visual-storytelling .mm-chain-label{max-width:320px');
  });
});

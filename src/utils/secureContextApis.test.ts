import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

/**
 * The mobile companion is served over plain http on a LAN or tailnet address,
 * which is NOT a secure context. These APIs are simply undefined there, so a
 * direct call throws and whatever the user pressed silently does nothing.
 *
 * Two bugs shipped this way: `crypto.randomUUID` in the turn-run path killed
 * every Send from a phone, and `navigator.clipboard` broke the copy buttons.
 * Each has one guarded helper; everything else must go through it.
 */
const BANNED: { pattern: RegExp; allowedIn: string; use: string }[] = [
  {
    pattern: /\bcrypto\s*\.\s*randomUUID\b/,
    allowedIn: 'src/utils/randomId.ts',
    use: "randomId() from 'src/utils/randomId'",
  },
  {
    pattern: /\bnavigator\s*\.\s*clipboard\s*\.\s*(?:readText|writeText)\b/,
    allowedIn: 'src/utils/clipboard.ts',
    use: "copyTextToClipboard() / readTextFromClipboard() from 'src/utils/clipboard'",
  },
  {
    pattern: /\bcrypto\s*\.\s*subtle\b/,
    allowedIn: '',
    use: 'a main-process IPC call — WebCrypto subtle is unavailable on the phone',
  },
];

const SRC = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (!/\.tsx?$/.test(entry) || /\.test\.tsx?$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

test('no renderer code calls secure-context-only APIs directly', () => {
  const offenders: string[] = [];

  for (const file of sourceFiles(SRC)) {
    const relative = path.relative(path.resolve(SRC, '..'), file).split(path.sep).join('/');
    const lines = readFileSync(file, 'utf8').split('\n');

    for (const rule of BANNED) {
      if (rule.allowedIn && relative === rule.allowedIn) continue;
      lines.forEach((line, index) => {
        // `navigator.clipboard?.writeText` is already a guarded use.
        if (/\?\s*\./.test(line) && rule.pattern.source.includes('clipboard')) return;
        if (rule.pattern.test(line)) {
          offenders.push(`${relative}:${index + 1} — use ${rule.use}`);
        }
      });
    }
  }

  expect(offenders).toEqual([]);
});

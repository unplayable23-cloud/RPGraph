import { describe, expect, it } from 'vitest';
import type { MessageRecord } from '../types';
import { formatChatHistory } from '../workflow/textHelpers';
import ff6MicroFixture from './__fixtures__/ff6MicroRegex.fixture.json';
import { createHistoryRegexTransform } from './regexEngine';
import { importSillyTavernPreset } from './sillyTavern';

function makeMessage(id: number, role: 'user' | 'output', originalText: string): MessageRecord {
  return {
    id,
    role,
    originalText,
  };
}

describe('prompt-side regex execution in formatChatHistory', () => {
  it('applies promptOnly scripts per message with exact depth without mutating saved messages', () => {
    const { preset } = importSillyTavernPreset(ff6MicroFixture);
    const transform = createHistoryRegexTransform(preset.regexScripts);
    expect(transform).toBeDefined();

    const messages: MessageRecord[] = [
      makeMessage(1, 'user', 'I inspect the terminal.'),
      makeMessage(
        2,
        'output',
        '<think>old thought</think>\nOld reply.\n<!-- GFX_START --><div class="term">OLD_TERMINAL</div><!-- GFX_END -->',
      ),
      makeMessage(3, 'user', 'Now I check the phone.'),
      makeMessage(
        4,
        'output',
        '<think>latest thought</think>\nLatest reply.\n<!-- GFX_START --><div class="phone">NEW_PHONE</div><!-- GFX_END -->\n<!-- IMG_PROMPT: street shot -->',
      ),
    ];
    const snapshot = JSON.stringify(messages);

    const formatted = formatChatHistory(
      messages,
      false,
      undefined,
      undefined,
      messages,
      [],
      transform,
    );

    // Leaked thoughts stripped from both AI turns
    expect(formatted).not.toContain('old thought');
    expect(formatted).not.toContain('latest thought');
    // Image prompt comment stripped
    expect(formatted).not.toContain('IMG_PROMPT');
    // Older AI turn (depth = 2) stripped by FF5 Context Saver (minDepth: 2)
    expect(formatted).not.toContain('OLD_TERMINAL');
    expect(formatted).toContain('Old reply.');
    // Latest AI turn (depth = 0) kept and unwrapped by GFX Stripper (minDepth: 0)
    expect(formatted).toContain('Latest reply.');
    expect(formatted).toContain('NEW_PHONE');
    // Saved MessageRecord array is completely unmutated
    expect(JSON.stringify(messages)).toBe(snapshot);

    // Without transform, original content is untouched
    const rawFormatted = formatChatHistory(messages, false);
    expect(rawFormatted).toContain('old thought');
    expect(rawFormatted).toContain('OLD_TERMINAL');
  });

  it('runs ^-anchored prompt regexes before RP Time timestamp prefixing and omits orphan timestamps on emptied messages', () => {
    const { preset } = importSillyTavernPreset(ff6MicroFixture);
    const transform = createHistoryRegexTransform(preset.regexScripts);
    const messages: MessageRecord[] = [
      {
        id: 1,
        role: 'output',
        originalText: 'Untagged reasoning chain here\n---\n[ 🕰️ Time 10:00 AM | 📍 Room ] She entered.',
        rpDateTime: '2026-11-22T10:00',
      },
      {
        id: 2,
        role: 'output',
        originalText: '<think>only hidden reasoning</think>',
        rpDateTime: '2026-11-22T10:05',
      },
      {
        id: 3,
        role: 'output',
        originalText: 'Visible follow-up.',
        rpDateTime: '2026-11-22T10:05',
      },
    ];

    const formatted = formatChatHistory(
      messages,
      false,
      'eu',
      'en-US',
      messages,
      [],
      transform,
    );

    expect(formatted).not.toContain('Untagged reasoning chain here');
    expect(formatted).toContain('[ 🕰️ Time 10:00 AM | 📍 Room ] She entered.');
    expect(formatted).not.toContain('only hidden reasoning');
    // Message 2 was emptied, so message 3 still carries the 10:05 timestamp and no orphan timestamp line exists
    const lines = formatted.split('\n\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('10:05');
    expect(lines[1]).toContain('Visible follow-up.');
  });
});

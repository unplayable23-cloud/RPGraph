import { expect, it } from 'vitest';
import { fastTaskReasoningStart, fastTaskReasoningEnd } from '../../llm/fastTaskPrompt';
import { buildOutputSpeakerPromptPreview, parseOutputSpeakerResponse, speakerDataForFormat } from './speakerPrompt';

it.each([
  ['dialogue[1]{quoteId,speakerId}:\n  1,2', { dialogue: [{ quoteId: 1, speakerId: 2 }] }],
  ['```toon\nspeakers[2]: 1,2\n```', { speakers: [1, 2] }],
  ['dialogue[0]{quoteId,speakerId}:', { dialogue: [] }],
  ['dialogue[]{quoteId,speakerId}', { dialogue: [] }],
  ['{"speakers":[2]}', { speakers: [2] }],
])('keeps existing speaker responses compatible: %s', (text, expected) => {
  expect(parseOutputSpeakerResponse(text, 'toon')).toEqual(expected);
});

it('roundtrips generated speaker examples and rejects truncated rows', () => {
  const value = { dialogue: [{ quoteId: 1, speakerId: 2 }] };
  expect(parseOutputSpeakerResponse(speakerDataForFormat('toon', value), 'toon')).toEqual(value);
  expect(() => parseOutputSpeakerResponse('dialogue[2]{quoteId,speakerId}:\n  1,2', 'toon')).toThrow(
    /Expected 2 tabular rows/i,
  );
});

it.each(['  ', ''])('keeps every row when the model declares too few (indent "%s")', (indent) => {
  const rows = [1, 2, 3, 4, 5, 6].map((quoteId) => `${indent}${quoteId},1`).join('\n');
  expect(parseOutputSpeakerResponse(`dialogue[5]{quoteId,speakerId}:\n${rows}`, 'toon')).toEqual({
    dialogue: [1, 2, 3, 4, 5, 6].map((quoteId) => ({ quoteId, speakerId: 1 })),
  });
});

it('parses TOON speaker replies with unindented rows, blank lines, fences, or leading prose', () => {
  expect(
    parseOutputSpeakerResponse('dialogue[2]{quoteId,speakerId}:\n1,0\n2,3', 'toon'),
  ).toEqual({
    dialogue: [
      { quoteId: 1, speakerId: 0 },
      { quoteId: 2, speakerId: 3 },
    ],
  });

  expect(
    parseOutputSpeakerResponse('dialogue[2]{quoteId,speakerId}:\n  1,0\n\n  2,3', 'toon'),
  ).toEqual({
    dialogue: [
      { quoteId: 1, speakerId: 0 },
      { quoteId: 2, speakerId: 3 },
    ],
  });

  expect(
    parseOutputSpeakerResponse('Here is the speaker analysis\n```text\ndialogue[1]{quoteId,speakerId}:\n  1,0\n```', 'toon'),
  ).toEqual({
    dialogue: [{ quoteId: 1, speakerId: 0 }],
  });

  expect(
    parseOutputSpeakerResponse('Here is the result\ndialogue[1]{quoteId,speakerId}:\n  1,2', 'toon'),
  ).toEqual({
    dialogue: [{ quoteId: 1, speakerId: 2 }],
  });

  expect(
    parseOutputSpeakerResponse('```json\n{"dialogue":[{"quoteId":1,"speakerId":0}]}\n```', 'toon'),
  ).toEqual({
    dialogue: [{ quoteId: 1, speakerId: 0 }],
  });
});

it('accepts relaxed unquoted-key JSON objects without mistaking TOON headers for JSON', () => {
  expect(
    parseOutputSpeakerResponse('{dialogue: [{quoteId: 1, speakerId: 0}]}', 'json'),
  ).toEqual({
    dialogue: [{ quoteId: 1, speakerId: 0 }],
  });

  // Malformed TOON must surface the TOON error, never JSON.parse("{quoteId,speakerId}").
  expect(() => parseOutputSpeakerResponse('dialogue[2]{quoteId,speakerId}:\n  1,2', 'toon')).not.toThrow(
    /Expected property name or '\}' in JSON/i,
  );
});

it('records the actual custom prompt without unused input data', () => {
  const preview = buildOutputSpeakerPromptPreview(
    { mode: 'custom', customText: 'empty prompt' },
    { KnownSpeakers: 'Hidden NPC list', HighlightingContext: 'Unused history' },
  );
  expect(preview.prompt).toBe('empty prompt');
  expect(preview.parts.filter((part) => !part.actionInserted)).toEqual([{ text: 'empty prompt' }]);
  expect(preview.parts.map((part) => part.text).join('')).toBe(preview.prompt);
});

it('marks substitutions in place without expanding placeholders inside input data', () => {
  const preview = buildOutputSpeakerPromptPreview(
    { mode: 'custom', customText: 'Before\n<HighlightingContext>\nBetween\n<ResponseText>\nAfter' },
    { HighlightingContext: 'History with <ResponseText>', ResponseText: 'Actual response' },
  );
  expect(preview.prompt).toBe('Before\nHistory with <ResponseText>\nBetween\nActual response\nAfter');
  expect(preview.parts).toEqual([
    { text: 'Before\n' },
    { text: 'History with <ResponseText>', actionInserted: true },
    { text: '\nBetween\n' },
    { text: 'Actual response', actionInserted: true },
    { text: '\nAfter' },
  ]);
});

it('does not inject reasoning into an empty custom template', () => {
  const preview = buildOutputSpeakerPromptPreview({ mode: 'custom', customText: '  ' }, {});
  expect(preview.prompt).toBe('');
});

it('keeps reasoning instructions as editable default template text', () => {
  const preview = buildOutputSpeakerPromptPreview(undefined, {});
  expect(preview.prompt.startsWith(fastTaskReasoningStart)).toBe(true);
  expect(preview.prompt.endsWith(fastTaskReasoningEnd)).toBe(true);
  expect(preview.parts.every((part) => !part.actionInserted)).toBe(true);
});

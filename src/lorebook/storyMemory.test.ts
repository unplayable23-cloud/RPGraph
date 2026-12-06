import { describe, expect, it } from 'vitest';
import type { MessageRecord } from '../types';
import {
  buildStoryMemoryPrompt,
  defaultStoryMemoryPromptText,
  normalizeStoryMemoryState,
  shouldUpdateStoryMemory,
  storyMemoryEligibleMessages,
  storyMemoryEventsText,
  storyMemoryPendingMessages,
} from './storyMemory';

function message(id: number, role: 'user' | 'output' | 'error', text: string, options: Partial<MessageRecord> = {}): MessageRecord {
  return { id, role, originalText: text, ...options } as MessageRecord;
}

describe('story memory frontier and eligibility', () => {
  it('filters eligible messages and respects includeInHistory', () => {
    const messages = [
      message(1, 'user', 'Hello'),
      message(2, 'output', 'A reply', { includeInHistory: false }),
      message(3, 'output', 'Visible reply'),
      message(4, 'error', 'an error'),
    ];
    const eligible = storyMemoryEligibleMessages(messages);
    expect(eligible.map((entry) => entry.id)).toEqual([1, 3]);
  });

  it('returns only messages after the frontier', () => {
    const messages = [
      message(1, 'user', 'covered one'),
      message(2, 'user', 'covered two'),
      message(3, 'user', 'new one'),
      message(4, 'output', 'new two', { speakerName: 'Sam' }),
    ];
    const pending = storyMemoryPendingMessages(messages, 2);
    expect(pending.map((entry) => entry.id)).toEqual([3, 4]);
  });

  it('skips empty texts', () => {
    const messages = [message(5, 'user', '   '), message(6, 'user', 'real')];
    const pending = storyMemoryPendingMessages(messages, 0);
    expect(pending.map((entry) => entry.id)).toEqual([6]);
  });
});

describe('story memory update gating', () => {
  it('never auto-updates in manual mode', () => {
    const state = normalizeStoryMemoryState({ updateMode: 'manual', summaryText: 'User text' });
    expect(shouldUpdateStoryMemory(state, 10, 5)).toBe(false);
  });

  it('updates only when pending count reaches the interval', () => {
    const state = normalizeStoryMemoryState({});
    expect(shouldUpdateStoryMemory(state, 0, 5)).toBe(false);
    expect(shouldUpdateStoryMemory(state, 3, 5)).toBe(false);
    expect(shouldUpdateStoryMemory(state, 5, 5)).toBe(true);
    expect(shouldUpdateStoryMemory(state, 9, 5)).toBe(true);
  });

  it('normalizes partial and invalid state', () => {
    const state = normalizeStoryMemoryState({ summaryText: 'Story so far', lastCoveredMessageId: 12, updateMode: 'weird' });
    expect(state.summaryText).toBe('Story so far');
    expect(state.lastCoveredMessageId).toBe(12);
    expect(state.updateMode).toBe('auto');
    const empty = normalizeStoryMemoryState(undefined);
    expect(empty.summaryText).toBe('');
    expect(empty.lastCoveredMessageId).toBe(0);
  });
});

describe('story memory prompt', () => {
  it('builds the prompt with existing summary and new events', () => {
    const prompt = buildStoryMemoryPrompt({ existingSummary: 'They met at the harbor.', newEvents: 'Sam gave Alex a key.' });
    expect(prompt).toContain('They met at the harbor.');
    expect(prompt).toContain('Sam gave Alex a key.');
    expect(prompt).toContain('Output ONLY the updated summary text');
  });

  it('uses empty placeholders for missing content', () => {
    const prompt = buildStoryMemoryPrompt({ existingSummary: '', newEvents: '' });
    expect(prompt).toContain('(none yet)');
    expect(prompt).toContain('(none)');
  });

  it('supports a custom prompt template', () => {
    const prompt = buildStoryMemoryPrompt({
      existingSummary: 'X',
      newEvents: 'Y',
      promptText: 'Summary: <existing_summary>\nEvents: <new_events>\nDone.',
    });
    expect(prompt).toBe('Summary: X\nEvents: Y\nDone.');
    void defaultStoryMemoryPromptText;
  });

  it('formats events with speaker names', () => {
    const text = storyMemoryEventsText([
      message(1, 'user', 'Hello there'),
      message(2, 'output', 'Welcome back', { speakerName: 'Sam' }),
    ]);
    expect(text).toBe('Hello there\n\nSam: Welcome back');
  });
});

import type { MessageRecord } from '../types';

export const storyMemoryFormat = 'rpgraph-story-memory';
export const storyMemoryVersion = '1.0.0';

export type StoryMemoryUpdateMode = 'auto' | 'manual';

export type StoryMemoryState = {
  /** The current durable story summary. */
  summaryText: string;
  /** Last message id covered by the summary. */
  lastCoveredMessageId: number;
  /** Turn number of the last update. */
  lastUpdatedTurn: number;
  /** ISO timestamp of the last update. */
  lastUpdatedAt: string;
  /** 'manual' freezes auto-updates until the user re-enables them. */
  updateMode: StoryMemoryUpdateMode;
};

export const defaultStoryMemoryState: StoryMemoryState = {
  summaryText: '',
  lastCoveredMessageId: 0,
  lastUpdatedTurn: 0,
  lastUpdatedAt: '',
  updateMode: 'auto',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeStoryMemoryState(value: unknown): StoryMemoryState {
  const record = isRecord(value) ? value : {};
  return {
    summaryText: typeof record.summaryText === 'string' ? record.summaryText : '',
    lastCoveredMessageId: typeof record.lastCoveredMessageId === 'number' ? record.lastCoveredMessageId : 0,
    lastUpdatedTurn: typeof record.lastUpdatedTurn === 'number' ? record.lastUpdatedTurn : 0,
    lastUpdatedAt: typeof record.lastUpdatedAt === 'string' ? record.lastUpdatedAt : '',
    updateMode: record.updateMode === 'manual' ? 'manual' : 'auto',
  };
}

/** Eligible history messages: visible user/output messages in order. */
export function storyMemoryEligibleMessages(messages: MessageRecord[]): MessageRecord[] {
  return messages.filter((message) =>
    message.includeInHistory !== false && (message.role === 'user' || message.role === 'output'));
}

/**
 * Messages newer than the summary frontier (lastCoveredMessageId).
 * The frontier uses message ids, which are stable and monotonic.
 */
export function storyMemoryPendingMessages(messages: MessageRecord[], lastCoveredMessageId: number): MessageRecord[] {
  return storyMemoryEligibleMessages(messages)
    .filter((message) => message.id > lastCoveredMessageId)
    .filter((message) => (message.originalText || '').trim().length > 0);
}

/** Default delta-summarization prompt (Summaryception-inspired, independently written). */
export const defaultStoryMemoryPromptText = [
  'You maintain a durable story memory for a roleplay.',
  'Existing story memory summary (may be empty):',
  '<existing_summary>',
  'New story events since the summary (oldest first):',
  '<new_events>',
  '',
  'Update the memory so the story can continue coherently without the older messages.',
  'Rules:',
  '- Keep stable facts: names, relationships, locations, promises, plans, secrets revealed, injuries, possessions, major decisions.',
  '- Record new developments concisely; do not repeat what the existing summary already covers.',
  '- Keep unresolved plot threads and open questions.',
  '- Write in third person, present tense, compact bullet-like sentences.',
  '- Never invent facts. Only summarize what the new events show.',
  '- Keep the summary under 250 words unless the existing summary is longer; condense older details when needed.',
  '- Output ONLY the updated summary text, no headings, no commentary.',
].join('\n');

export function buildStoryMemoryPrompt(options: {
  existingSummary: string;
  newEvents: string;
  promptText?: string;
}): string {
  const template = options.promptText?.trim() || defaultStoryMemoryPromptText;
  return template
    .replace('<existing_summary>', options.existingSummary.trim() || '(none yet)')
    .replace('<new_events>', options.newEvents.trim() || '(none)');
}

/** Formats pending messages for the summarizer prompt. */
export function storyMemoryEventsText(messages: MessageRecord[]): string {
  return messages.map((message) => {
    const speaker = message.speakerName?.trim();
    const text = (message.originalText || '').trim();
    return speaker ? `${speaker}: ${text}` : text;
  }).join('\n\n');
}

/** Non-destructive merge guard: manual mode never auto-overwrites. */
export function shouldUpdateStoryMemory(state: StoryMemoryState, pendingCount: number, interval: number): boolean {
  if (state.updateMode === 'manual') {
    return false;
  }
  if (pendingCount <= 0) {
    return false;
  }
  return pendingCount >= interval;
}

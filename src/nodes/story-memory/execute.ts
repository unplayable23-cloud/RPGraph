import type { MessageRecord, WorkflowNode } from '../../types';
import type { ExecuteContext } from '../types';
import {
  buildStoryMemoryPrompt,
  defaultStoryMemoryPromptText,
  normalizeStoryMemoryState,
  shouldUpdateStoryMemory,
  storyMemoryPendingMessages,
  storyMemoryEligibleMessages,
  storyMemoryEventsText,
  type StoryMemoryState,
} from '../../lorebook/storyMemory';
import { storyMemoryMemo } from '../runScratch';

export const storyMemoryInputLabel = 'Story Memory';
export const defaultStoryMemoryInterval = 10;
export const storyMemorySectionLabel = '[Story Memory]';

export function storyMemoryInterval(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(200, Math.floor(value))
    : defaultStoryMemoryInterval;
}

export function storyMemoryPromptText(node: WorkflowNode): string {
  const settings = node.data.storyMemoryPrompt;
  return settings?.mode === 'custom' && settings.customText?.trim()
    ? settings.customText
    : defaultStoryMemoryPromptText;
}

/**
 * Executes the Story Memory node.
 * - `formatted-text` output: the current durable summary, labeled. When no
 *   summary exists yet and updates are deferred, the output is empty (no
 *   stale or invented text).
 * - In the post-output phase (`prepare-next-turn`) with enough pending
 *   messages, the node asks the LLM to fold the new events into the summary
 *   (auto mode only; manual mode never auto-overwrites a user's edit).
 * The node has no required inputs, so it cannot form a graph cycle.
 */
export async function executeStoryMemoryNode(node: WorkflowNode, context: ExecuteContext): Promise<string> {
  if (context.sourceHandle === 'raw-summary') {
    return normalizeStoryMemoryState(node.data.storyMemoryState).summaryText;
  }
  const state = normalizeStoryMemoryState(node.data.storyMemoryState);
  const interval = storyMemoryInterval(node.data.storyMemoryInterval);

  if (context.phase === 'prepare-next-turn') {
    const pending = storyMemoryPendingMessages(context.historyMessages, state.lastCoveredMessageId);
    if (shouldUpdateStoryMemory(state, pending.length, interval)) {
      const completion = await context.llm.complete({
        connectionId: node.data.connectionId,
        nodeId: node.id,
        label: 'Story Memory Update',
        prompt: buildStoryMemoryPrompt({
          existingSummary: state.summaryText,
          newEvents: storyMemoryEventsText(pending),
          promptText: storyMemoryPromptText(node),
        }),
        fastTask: true,
      });
      const nextSummary = completion.text.trim();
      const nextState: StoryMemoryState = {
        summaryText: nextSummary,
        lastCoveredMessageId: Math.max(...pending.map((message) => message.id), state.lastCoveredMessageId),
        lastUpdatedTurn: currentTurnNumber(context.historyMessages),
        lastUpdatedAt: new Date().toISOString(),
        updateMode: state.updateMode,
      };
      context.updateRuntimeData(node.id, {
        storyMemoryState: nextState,
        storyMemoryStatus: `Memory updated: ${pending.length} new messages folded in (~${context.textMetrics.measure(nextSummary).tokens} tokens)`,
      });
      return labeledSummary(nextSummary);
    }
    context.updateRuntimeData(node.id, {
      storyMemoryStatus: `Waiting for ${interval - pending.length} more message(s) before the next update`,
    });
    return labeledSummary(state.summaryText);
  }

  // Response phase: the summary is already maintained; emit it.
  const pending = storyMemoryPendingMessages(context.historyMessages, state.lastCoveredMessageId);
  context.updateRuntimeData(node.id, {
    preview: state.summaryText ? 'Story memory available' : 'No story memory yet',
    fullText: labeledSummary(state.summaryText),
    storyMemoryStatus: state.summaryText
      ? `${storyMemoryEligibleMessages(context.historyMessages).length} messages covered; ${pending.length} pending`
      : 'No summary yet — the first update runs after enough messages',
  });
  return labeledSummary(state.summaryText);
}

function labeledSummary(summaryText: string): string {
  if (!summaryText.trim()) {
    return '';
  }
  return `${storyMemorySectionLabel}\n${summaryText.trim()}`;
}

function currentTurnNumber(messages: MessageRecord[]): number {
  return messages.reduce((highest, message) => Math.max(highest, message.turnNumber ?? 0), 0);
}

/** Memoized run entry. */
export async function runStoryMemoryNode(node: WorkflowNode, context: ExecuteContext): Promise<string> {
  const memo = storyMemoryMemo(context);
  let promise = memo.get(node.id);
  if (!promise) {
    promise = executeStoryMemoryNode(node, context);
    memo.set(node.id, promise);
  }
  return promise;
}

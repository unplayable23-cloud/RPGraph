import { useState } from 'react';
import type { WorkflowNode } from '../../types';
import { normalizeStoryMemoryState } from '../../lorebook/storyMemory';

export type StoryMemoryActions = {
  setStoryMemoryText: (nodeId: string, text: string) => void;
  setStoryMemoryUpdateMode: (nodeId: string, mode: 'auto' | 'manual') => void;
  refreshStoryMemory: (nodeId: string) => Promise<void>;
  resetStoryMemory: (nodeId: string) => Promise<void>;
};

/** Story Memory editor: view and edit the durable summary, control auto-updates. */
export function StoryMemoryView({ node, actions }: { node: WorkflowNode; actions: StoryMemoryActions }) {
  const state = normalizeStoryMemoryState(node.data.storyMemoryState);
  const [text, setText] = useState(state.summaryText);
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="story-memory-editor">
      <div className="story-memory-meta">
        <span>Covers messages up to id {state.lastCoveredMessageId}</span>
        <span>Last update: {state.lastUpdatedAt || 'never'}</span>
        <span>Mode: {state.updateMode === 'manual' ? 'manual (auto-updates paused)' : 'auto'}</span>
      </div>
      <label className="node-field-label">
        DURABLE SUMMARY (edits are protected: manual mode pauses auto-updates)
        <textarea
          className="nowheel"
          rows={14}
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
        />
      </label>
      <div className="node-actions story-memory-editor-actions">
        <button
          type="button"
          onClick={() => actions.setStoryMemoryText(node.id, text)}
        >
          Save Summary
        </button>
        <button
          type="button"
          onClick={() => actions.setStoryMemoryUpdateMode(node.id, state.updateMode === 'auto' ? 'manual' : 'auto')}
        >
          {state.updateMode === 'auto' ? 'Pause Auto-Updates' : 'Resume Auto-Updates'}
        </button>
        <button type="button" onClick={() => void actions.refreshStoryMemory(node.id)}>
          Update Now
        </button>
        {confirmReset ? (
          <>
            <button type="button" className="story-memory-danger" onClick={() => { void actions.resetStoryMemory(node.id); setConfirmReset(false); }}>
              Confirm Reset
            </button>
            <button type="button" onClick={() => setConfirmReset(false)}>Cancel</button>
          </>
        ) : (
          <button type="button" className="story-memory-danger" onClick={() => setConfirmReset(true)}>
            Reset Memory
          </button>
        )}
      </div>
      <p className="run-note">
        Reset clears the durable summary and the covered-message frontier. The conversation itself is never modified.
      </p>
    </div>
  );
}

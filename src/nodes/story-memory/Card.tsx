import { Handle, Position, type NodeProps } from '@xyflow/react';
import { StatLine } from '../../components/StatLine';
import type { WorkflowNode } from '../../types';
import { useNodeActions } from '../NodeActionsContext';
import { runStateClassName, useNodeLayoutSync } from '../shared/CardView';
import { PortLabel } from '../shared/PortValue';

export function StoryMemoryNodeCard({ id, data }: NodeProps<WorkflowNode>) {
  const nodeBodyRef = useNodeLayoutSync(id);
  const { showStoryMemory, refreshStoryMemory, resetStoryMemory, showJson } = useNodeActions();
  const summary = data.storyMemoryState?.summaryText ?? '';
  const updateMode = data.storyMemoryState?.updateMode ?? 'auto';

  return (
    <div className={`workflow-node story-memory-node${runStateClassName(data)}`} ref={nodeBodyRef}>
      <div className="node-title-row">
        <span className="node-dot" />
        <strong>{data.label}</strong>
      </div>
      <span className="node-description">{data.description}</span>
      <span className="node-field-label">STORY MEMORY</span>
      <div className="story-memory-summary nodrag nowheel">
        <span className="run-note" title={data.storyMemoryStatus}>{data.storyMemoryStatus ?? data.preview}</span>
        {summary.trim() && <StatLine text={summary} label="Summary" />}
        <span className="run-note">Mode: {updateMode === 'manual' ? 'manual (auto-updates paused)' : 'auto'}</span>
      </div>
      <div className="node-actions story-memory-actions">
        <button className="story-memory-button nodrag" type="button" onClick={() => showStoryMemory(id)}>
          View / Edit
        </button>
        <button className="story-memory-button nodrag" type="button" onClick={() => void refreshStoryMemory(id)}>
          Update Now
        </button>
        <button className="story-memory-button nodrag" type="button" onClick={() => void resetStoryMemory(id)}>
          Reset
        </button>
        <button className="story-memory-button nodrag" type="button" onClick={() => showJson(id)}>
          JSON
        </button>
      </div>
      <div className="workflow-ports">
        <div className="workflow-port workflow-port-output">
          <PortLabel data={data} direction="output" label="Story Memory" valueType="text" />
          <Handle type="source" position={Position.Right} />
        </div>
        <div className="workflow-port workflow-port-output">
          <PortLabel data={data} direction="output" handle="raw-summary" label="Raw Summary" valueType="text" />
          <Handle id="raw-summary" type="source" position={Position.Right} />
        </div>
      </div>
    </div>
  );
}

import { Handle, Position, type NodeProps } from '@xyflow/react';
import { StatLine } from '../../components/StatLine';
import type { WorkflowNode } from '../../types';
import { useNodeActions } from '../NodeActionsContext';
import { runStateClassName, useNodeLayoutSync } from '../shared/CardView';
import { PortLabel } from '../shared/PortValue';

type MemoryCount = { characters: number; memories: number };

function memoryCounts(data: WorkflowNode['data']): MemoryCount {
  const memories = data.characterMemoryState?.memories ?? {};
  const characters = Object.keys(memories).filter((id) => (memories[id] ?? []).length > 0).length;
  const total = Object.values(memories).reduce((acc, list) => acc + (list?.length ?? 0), 0);
  return { characters, memories: total };
}

export function CharacterMemoryNodeCard({ id, data }: NodeProps<WorkflowNode>) {
  const nodeBodyRef = useNodeLayoutSync(id);
  const { showCharacterMemory, resetCharacterMemory, showJson } = useNodeActions();
  const counts = memoryCounts(data);

  return (
    <div className={`workflow-node character-memory-node${runStateClassName(data)}`} ref={nodeBodyRef}>
      <div className="node-title-row">
        <span className="node-dot" />
        <strong>{data.label}</strong>
      </div>
      <span className="node-description">{data.description}</span>
      <span className="node-field-label">CHARACTER MEMORY</span>
      <div className="character-memory-summary nodrag nowheel">
        <span className="run-note" title={data.characterMemoryStatus}>{data.characterMemoryStatus ?? data.preview}</span>
        <StatLine text={data.fullText ?? ''} label="Injected" />
        <span className="run-note">{counts.characters} character(s), {counts.memories} memories stored</span>
      </div>
      <div className="node-actions character-memory-actions">
        <button className="character-memory-button nodrag" type="button" onClick={() => showCharacterMemory(id)}>
          View / Edit
        </button>
        <button className="character-memory-button nodrag" type="button" onClick={() => void resetCharacterMemory(id)}>
          Reset
        </button>
        <button className="character-memory-button nodrag" type="button" onClick={() => showJson(id)}>
          JSON
        </button>
      </div>
      <div className="workflow-ports">
        <div className="workflow-port workflow-port-output">
          <PortLabel data={data} direction="output" label="Relevant Memories" valueType="text" />
          <Handle type="source" position={Position.Right} />
        </div>
      </div>
    </div>
  );
}

import type { NodeProps } from '@xyflow/react';
import type { WorkflowNode } from '../../types';
import { runStateClassName, useNodeLayoutSync } from '../shared/CardView';
import { ConnectionSelect } from '../shared/ConnectionSelect';

export function PhoneAppsNodeCard({ id, data }: NodeProps<WorkflowNode>) {
  const nodeBodyRef = useNodeLayoutSync(id);

  return (
    <div className={`workflow-node phone-apps-node${runStateClassName(data)}`} ref={nodeBodyRef}>
      <div className="node-title-row">
        <span className="node-dot" />
        <strong>{data.label}</strong>
      </div>
      <span className="node-description">{data.description}</span>
      <ConnectionSelect id={id} label="CHATGPD LLM" connectionId={data.connectionId} />
      <div className="node-actions">
        <span className="run-note">{data.preview}</span>
      </div>
    </div>
  );
}

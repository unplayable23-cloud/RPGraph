import { Handle, Position, type NodeProps } from '@xyflow/react';
import { StatLine } from '../../components/StatLine';
import type { WorkflowNode } from '../../types';
import { useNodeActions } from '../NodeActionsContext';
import { runStateClassName, useNodeLayoutSync } from '../shared/CardView';
import { PortLabel } from '../shared/PortValue';

export function LorebookNodeCard({ id, data }: NodeProps<WorkflowNode>) {
  const nodeBodyRef = useNodeLayoutSync(id);
  const { openLorebookPicker, showLorebookInspector, openLorebookEditor, showJson, textPreview } = useNodeActions();
  const fileNames = Array.isArray(data.lorebookFileNames) ? data.lorebookFileNames : [];
  const globalFileNames = Array.isArray(data.lorebookGlobalFileNames) ? data.lorebookGlobalFileNames : [];

  return (
    <div className={`workflow-node lorebook-node${runStateClassName(data)}`} ref={nodeBodyRef}>
      <div className="node-title-row">
        <span className="node-dot" />
        <strong>{data.label}</strong>
      </div>
      <span className="node-description">{data.description}</span>
      <span className="node-field-label">STORY LOREBOOK FILES</span>
      <div className="lorebook-file-list nodrag nowheel">
        {fileNames.length === 0 ? (
          <span className="run-note">No story lorebooks connected.</span>
        ) : (
          fileNames.map((fileName) => (
            <span className="lorebook-file-name run-note" key={fileName} title={fileName}>{fileName}</span>
          ))
        )}
      </div>
      {globalFileNames.length > 0 && (
        <>
          <span className="node-field-label">GLOBAL LOREBOOK FILES (WORKFLOW)</span>
          <div className="lorebook-file-list nodrag nowheel">
            {globalFileNames.map((fileName) => (
              <span className="lorebook-file-name run-note" key={fileName} title={`${fileName} (global — shared across stories using this workflow)`}>{fileName}</span>
            ))}
          </div>
        </>
      )}
      <div className="node-actions lorebook-actions">
        <button className="lorebook-button nodrag" type="button" onClick={() => void openLorebookPicker(id)}>
          Select Lorebook
        </button>
        <button className="lorebook-button nodrag" type="button" onClick={() => void openLorebookEditor(id)}>
          Editor
        </button>
        <button className="lorebook-button nodrag" type="button" onClick={() => showLorebookInspector(id)}>
          Inspector
        </button>
        <button className="lorebook-button nodrag" type="button" onClick={() => showJson(id)}>
          JSON
        </button>
        {typeof data.fullText === 'string' && data.fullText.trim() && (
          <button className="lorebook-button nodrag" type="button" onClick={() => textPreview(id, data.fullText)}>
            Text Preview
          </button>
        )}
      </div>
      <span className="node-field-label metric-label">LAST ACTIVATION</span>
      <div className="node-metrics lorebook-summary">
        <span className="run-note" title={data.lorebookStatus}>{data.lorebookStatus ?? data.preview}</span>
        {data.lorebookActivation && typeof data.lorebookActivation.usedTokens === 'number' && (
          <StatLine
            text={(data.fullText ?? '').slice(0, 4000)}
            label="Lore"
          />
        )}
      </div>
      <div className="workflow-ports">
        <div className="workflow-port workflow-port-output">
          <PortLabel data={data} direction="output" handle="formatted-text" label="Activated Lore" valueType="text" />
          <Handle id="formatted-text" type="source" position={Position.Right} />
        </div>
        <div className="workflow-port workflow-port-output">
          <PortLabel data={data} direction="output" handle="json" label="Lorebook JSON" valueType="json" />
          <Handle id="json" type="source" position={Position.Right} />
        </div>
      </div>
    </div>
  );
}

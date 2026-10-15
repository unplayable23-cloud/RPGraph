import { describe, expect, it } from 'vitest';
import { getRegisteredCoreNode } from '../nodes/registry';
import { modelSlots } from '../llm/modelAssignments';
import type { WorkflowNodeData } from '../types';
import { hydrateLoadedWorkflow } from '../app/workflowHydration';
import { workflowSnapshotFromGraph } from '../app/workflowSnapshot';
import { hydrateNodeData, persistentNodeData } from './persistence';

const assignments = { main: 'main', helper: 'helper', slots: { custom: 'custom' } };
const context = {
  modelAssignments: assignments,
  defaultConnectionId: 'fallback',
  connectionIds: new Set(['main', 'helper', 'custom', 'fallback', 'legacy']),
};

function legacyData(nodeType: WorkflowNodeData['nodeType']): WorkflowNodeData {
  return {
    nodeType,
    nodeDataVersion: getRegisteredCoreNode(nodeType)!.dataVersion,
    label: 'Legacy node', description: '', preview: '',
    connectionId: 'legacy',
  } as WorkflowNodeData;
}

describe('global model assignment workflow persistence', () => {
  for (const slot of modelSlots.filter((entry) => entry.nodeType)) {
    it(`ignores and removes the stored provider for ${slot.key}`, () => {
      const data = legacyData(slot.nodeType!);
      const hydrated = hydrateNodeData(data, context);
      expect(hydrated.connectionId).toBe(slot.key === 'custom' ? 'custom' : slot.tier);
      const saved = persistentNodeData(hydrated);
      expect(saved).not.toHaveProperty('connectionId');
      expect(data.connectionId).toBe('legacy');
      expect(hydrateNodeData(data, { ...context, modelAssignments: undefined }).connectionId).toBe('fallback');
    });
  }

  it('reopens the same saved workflow with the current global settings', () => {
    const snapshot = workflowSnapshotFromGraph({
      nodes: [{ id: 'phone', type: 'workflow', position: { x: 0, y: 0 }, data: legacyData('phone-apps') }],
      edges: [],
    });
    expect(snapshot.nodes[0].data).not.toHaveProperty('connectionId');
    const first = hydrateLoadedWorkflow({ workflow: snapshot, ...context });
    expect(first.nodes[0].data.connectionId).toBe('helper');
    const second = hydrateLoadedWorkflow({ workflow: snapshot, ...context, modelAssignments: { helper: 'main', slots: {} } });
    expect(second.nodes[0].data.connectionId).toBe('main');
    expect(assignments.slots).toEqual({ custom: 'custom' });
  });
});

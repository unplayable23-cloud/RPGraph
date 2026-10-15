import { describe, expect, it } from 'vitest';
import type { WorkflowNodeData } from '../types';
import {
  assignedNodeConnectionPatch,
  assignSlotConnection,
  assignTierConnection,
  normalizeModelAssignments,
  resolveSlotConnectionId,
} from './modelAssignments';

const ids = new Set(['big', 'small', 'other']);

describe('model assignments', () => {
  it('resolves overrides, then the slot tier, then the fallback', () => {
    const assignments = { main: 'big', helper: 'small', slots: { input: 'other' } };
    expect(resolveSlotConnectionId(assignments, 'input', ids, 'fallback')).toBe('other');
    expect(resolveSlotConnectionId(assignments, 'output', ids, 'fallback')).toBe('small');
    expect(resolveSlotConnectionId(assignments, 'llm-prompt-switch', ids, 'fallback')).toBe('big');
    expect(resolveSlotConnectionId({ slots: { input: 'deleted' } }, 'input', ids, 'fallback')).toBe('fallback');
  });

  it('drops an override that matches the tier preset', () => {
    const assignments = { main: 'big', helper: 'small', slots: {} };
    const overridden = assignSlotConnection(assignments, 'input', 'big', ids, 'fallback');
    expect(overridden.slots).toEqual({ input: 'big' });
    expect(assignSlotConnection(overridden, 'input', 'small', ids, 'fallback').slots).toEqual({});
    expect(assignSlotConnection(overridden, 'input', undefined, ids, 'fallback').slots).toEqual({});
  });

  it('clears only the assigned tier overrides when applying a tier', () => {
    const assignments = { slots: { input: 'other', 'llm-prompt-switch': 'other' } };
    expect(assignTierConnection(assignments, 'helper', 'small', true)).toEqual({
      helper: 'small',
      slots: { 'llm-prompt-switch': 'other' },
    });
    expect(assignTierConnection(assignments, 'helper', 'small', false).slots).toEqual(assignments.slots);
  });

  it('patches the node connection to its slot preset', () => {
    const data = { nodeType: 'phone-apps', connectionId: 'big' } as WorkflowNodeData;
    const assignments = { main: 'big', helper: 'small', slots: {} };
    expect(assignedNodeConnectionPatch(data, assignments, ids, 'fallback')).toEqual({ connectionId: 'small' });
    expect(assignedNodeConnectionPatch({ ...data, connectionId: 'small' }, assignments, ids, 'fallback')).toBeUndefined();
    const compression = { nodeType: 'context-compression', connectionId: 'small' } as WorkflowNodeData;
    expect(assignedNodeConnectionPatch(compression, assignments, ids, 'fallback')).toEqual({ connectionId: 'big' });
  });

  it('does not patch inactive compatibility placeholders', () => {
    const data = {
      nodeType: 'llm-prompt', kind: 'incompatible-core-node',
      label: 'Legacy', description: '', preview: '',
      nodeDataVersion: '0.0.1', currentNodeVersion: '1.0.0',
      connectionId: 'legacy', storedData: { connectionId: 'legacy' },
    } as WorkflowNodeData;
    expect(assignedNodeConnectionPatch(data, { main: 'big', slots: {} }, ids, 'fallback')).toBeUndefined();
  });

  it('normalizes stored settings and ignores unknown slots', () => {
    expect(normalizeModelAssignments({ main: 'big', slots: { input: 'small', unknown: 'x', output: 3 } })).toEqual({
      main: 'big',
      slots: { input: 'small' },
    });
    expect(normalizeModelAssignments(null)).toEqual({ slots: {} });
  });
});

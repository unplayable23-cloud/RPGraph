import type { WorkflowNode } from '../../types';
import type { ExecuteContext } from '../types';
import { executeLorebookNode } from './execute';
import { lorebookMemo } from '../runScratch';

/**
 * Loads lorebook file contents through the Electron preload API. Missing or
 * unreadable files return null so activation continues with the other books
 * (the node status reports what happened).
 */
async function loadLorebookFile(fileName: string): Promise<string | null> {
  try {
    if (!window.rpgraph?.loadFile) {
      return null;
    }
    const result = await window.rpgraph.loadFile(fileName, '', 'lorebooks');
    const value = result?.value;
    if (value && typeof value === 'object') {
      return JSON.stringify(value);
    }
    return null;
  } catch {
    return null;
  }
}

export async function runLorebookNode(node: WorkflowNode, context: ExecuteContext): Promise<string> {
  const memo = lorebookMemo(context);
  let promise = memo.get(node.id);
  if (!promise) {
    promise = executeLorebookNode(node, context, loadLorebookFile);
    memo.set(node.id, promise);
  }
  return promise;
}

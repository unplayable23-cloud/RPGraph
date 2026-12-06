import type { LoreDiagnostic } from '../../lorebook/engine';
import type { WorkflowNode } from '../../types';

/** Human-readable explanations for diagnostic statuses. */
const statusExplanations: Record<string, string> = {
  'activated': 'Injected into the prompt.',
  'no-key-match': 'No activation key appeared in the scan buffer.',
  'secondary-failed': 'Matched a primary key, but the secondary-key condition failed.',
  'group-loser': 'Another entry in the same inclusion group won this run.',
  'probability-failed': 'The probability roll did not select this entry.',
  'budget-excluded': 'The lore token budget was exhausted before this entry.',
  'position-unsupported': 'Preserved, but NOT injected: this entry uses a SillyTavern insert position RPGraph does not support yet (in-chat / author\u2019s note / system-depth variants).',
  'position-deferred': 'Preserved, but NOT injected yet: at-depth insertion is supported by SillyTavern but deferred in this version.',
  'timed-unsupported': 'Preserved, but sticky/cooldown/delay timing is not applied yet.',
  'trigger-unsupported': 'Preserved, but generation-type triggers are not evaluated.',
  'recursion-suppressed': 'Held back during recursive activation (delayed, excluded, or prevented).',
  'character-filtered': 'None of the current characters are on this entry\u2019s character filter.',
  'duplicate-suppressed': 'Identical content was already injected from another book; this duplicate was skipped.',
  'disabled': 'The entry is disabled.',
};


/** Renders the last activation's diagnostics: why each entry activated or failed. */
export function LorebookInspectorView({ node }: { node: WorkflowNode }) {
  const activation = node.data.lorebookActivation as
    | { diagnostics?: LoreDiagnostic[]; usedTokens?: number; budget?: number }
    | undefined;
  const diagnostics = activation?.diagnostics ?? [];
  const usedTokens = activation?.usedTokens ?? 0;
  const budget = activation?.budget ?? 0;
  const notable = diagnostics.filter((entry) => entry.status !== 'no-key-match');

  if (diagnostics.length === 0) {
    return (
      <div className="lorebook-inspection">
        <p className="run-note">
          No activation recorded yet. Run the workflow or send a message to see why entries activate or fail.
        </p>
      </div>
    );
  }

  const unsupportedStatuses = ['position-unsupported', 'position-deferred', 'timed-unsupported', 'trigger-unsupported'];
  const unsupported = diagnostics.filter((entry) => unsupportedStatuses.includes(entry.status));

  return (
    <div className="lorebook-inspection">
      {unsupported.length > 0 && (
        <div className="lorebook-inspection-warnings">
          <span className="node-field-label">UNSUPPORTED / DEFERRED (PRESERVED, NEVER INJECTED)</span>
          <p className="run-note">
            {unsupported.length} entr{unsupported.length === 1 ? 'y uses' : 'ies use'} features RPGraph does not apply yet.
            They are preserved intact in the book and excluded from every export warning-free round trip;
            the statuses below explain each one.
          </p>
        </div>
      )}
      <div className="lorebook-inspection-summary">
        <span>{diagnostics.filter((entry) => entry.status === 'activated').length} activated</span>
        <span>{notable.length} matched</span>
        <span>{diagnostics.length} evaluated</span>
        <span>~{usedTokens}/{budget} tokens</span>
      </div>
      {notable.length === 0 ? (
        <p className="run-note">No entries matched the scan buffer this run.</p>
      ) : (
        <table className="lorebook-inspection-table">
          <thead>
            <tr>
              <th>Entry</th>
              <th>Status</th>
              <th>Matched Keys</th>
              <th>Source</th>
              <th>Pass</th>
              <th>Tokens</th>
              <th>Order</th>
            </tr>
          </thead>
          <tbody>
            {notable.map((entry, index) => (
              <tr key={`${entry.entryId}-${index}`}>
                <td title={entry.entryId}>{entry.title || entry.sourceUid || entry.entryId}</td>
                <td title={statusExplanations[entry.status] ?? undefined}>
                  <span className={`lorebook-status lorebook-status-${entry.status}`}>{entry.status}</span>
                  {statusExplanations[entry.status] && (
                    <div className="run-note lorebook-status-note">{statusExplanations[entry.status]}</div>
                  )}
                  {entry.group && <span className="run-note"> (group: {entry.group})</span>}
                  {entry.probabilityRoll !== null && entry.probabilityRoll !== undefined && (
                    <span className="run-note"> (roll: {entry.probabilityRoll.toFixed(1)}%)</span>
                  )}
                </td>
                <td>{entry.matchedKeys.join(', ') || '—'}</td>
                <td title={entry.matchedSource ?? undefined}>{entry.matchedSource ?? '—'}</td>
                <td>{entry.recursionPass}</td>
                <td>{entry.tokenCost}</td>
                <td>{entry.order}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <details className="lorebook-inspection-details">
        <summary>All evaluated entries ({diagnostics.length})</summary>
        <table className="lorebook-inspection-table">
          <thead>
            <tr><th>Entry</th><th>Status</th></tr>
          </thead>
          <tbody>
            {diagnostics.map((entry, index) => (
              <tr key={`all-${entry.entryId}-${index}`}>
                <td>{entry.title || entry.sourceUid || entry.entryId}</td>
                <td>{entry.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

import { useState } from 'react';
import { useBackdropDismiss } from '../components/useBackdropDismiss';
import { useEscapeDismiss } from './useEscapeDismiss';
import { setupMaxPoints } from './scoring';
import { benchmarkTestChoice, type BenchmarkTestChoice, type BenchmarkTestSelection } from './testSelection';
import type { BenchmarkSet } from './types';

/** Tests as a folder-like tree: each collapsed test opens to list its tasks. */
export function BenchmarkTestPicker({
  sets,
  selection,
  onChange,
  onClose,
}: {
  sets: BenchmarkSet[];
  selection: BenchmarkTestSelection;
  onChange: (selection: BenchmarkTestSelection) => void;
  onClose: () => void;
}) {
  const backdropDismiss = useBackdropDismiss<HTMLDivElement>(onClose);
  const escapeDialogRef = useEscapeDismiss<HTMLElement>(onClose);
  const [openSetIds, setOpenSetIds] = useState<string[]>([]);
  const update = (setId: string, patch: Partial<BenchmarkTestChoice>) =>
    onChange({ ...selection, tests: { ...selection.tests, [setId]: { ...benchmarkTestChoice(selection, setId), ...patch } } });
  const toggleOpen = (setId: string) =>
    setOpenSetIds((current) => current.includes(setId) ? current.filter((id) => id !== setId) : [...current, setId]);

  return (
    <div className="dialog-backdrop" role="presentation" {...backdropDismiss}>
      <section ref={escapeDialogRef} className="benchmark-dialog benchmark-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="benchmark-picker-title">
        <div className="dialog-header">
          <div>
            <h2 id="benchmark-picker-title">Select Tests</h2>
            <p>Choose the tests to run and how often every task is answered. Open a test to deselect single tasks.</p>
          </div>
        </div>
        <div className="benchmark-body">
          <div className="benchmark-picker-answers">
            <fieldset className="benchmark-picker-repetitions">
              <legend>Answers per task (all selected tests)</legend>
              <div className="benchmark-repetition-options">
                {[1, 2, 3].map((repetitions) => (
                  <label key={repetitions}>
                    <input type="radio" name="benchmark-repetitions" value={repetitions}
                      checked={selection.repetitions === repetitions}
                      onChange={() => onChange({ ...selection, repetitions })} />
                    <span>{repetitions}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="benchmark-meta">
              The model under test writes every answer in its own call, one task and answer at a time.
              The judge then scores all answers of a task together in a single call, so three answers
              per task still need only one judge call per task.
            </p>
          </div>
          {sets.map((set) => {
            const choice = benchmarkTestChoice(selection, set.id);
            const open = openSetIds.includes(set.id);
            const selectedTasks = set.setups.filter((setup) => !choice.excludedSetupIds.includes(setup.id)).length;
            return (
              <div key={set.id} className={`benchmark-picker-test${choice.enabled ? ' selected' : ''}${open ? ' open' : ''}`}>
                <div className="benchmark-picker-test-row">
                  <label>
                    <input type="checkbox" checked={choice.enabled}
                      onChange={(event) => update(set.id, { enabled: event.target.checked })} />
                    <strong>{set.name}</strong>
                    <span className="benchmark-meta">v{set.version} · {set.story.length} story turns</span>
                    <span className="benchmark-meta">Created by: {set.createdBy}</span>
                  </label>
                  <button type="button" className="benchmark-picker-expand" aria-expanded={open}
                    aria-label={`${open ? 'Hide' : 'Show'} tasks of ${set.name}`} onClick={() => toggleOpen(set.id)}>
                    <span className="benchmark-meta">{selectedTasks} of {set.setups.length} tasks</span>
                    <span className="benchmark-chevron" aria-hidden="true" />
                  </button>
                </div>
                {open && (
                  <div className="benchmark-picker-tasks">
                    {set.setups.map((setup) => (
                      <label key={setup.id}>
                        <input type="checkbox" disabled={!choice.enabled}
                          checked={!choice.excludedSetupIds.includes(setup.id)}
                          onChange={(event) => update(set.id, {
                            excludedSetupIds: event.target.checked
                              ? choice.excludedSetupIds.filter((id) => id !== setup.id)
                              : [...choice.excludedSetupIds, setup.id],
                          })} />
                        <span>{setup.title}</span>
                        <span className="benchmark-meta">{setupMaxPoints(setup)} points</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="benchmark-explainer-footer">
          <button type="button" className="primary" onClick={onClose}>Done</button>
        </div>
      </section>
    </div>
  );
}

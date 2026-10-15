import { useState } from 'react';
import { isTextGenerationConnection } from '../llm/textProvider';
import {
  modelSlots,
  resolveTierConnectionId,
  type ModelAssignments,
  type ModelTier,
} from '../llm/modelAssignments';
import { NodeCustomSelect } from '../nodes/shared/NodeCustomSelect';
import { providerOption } from '../nodes/shared/providerHealthLabels';
import type { ConnectionPreset, ProviderConnectionHealth } from '../types';

type PresetOption = {
  value: string;
  label: string;
  status?: 'unknown' | 'checking' | 'online' | 'warning' | 'offline';
};

/** Image and voice provider choice shown below the main nodes. */
export type MediaModelRow = {
  key: string;
  label: string;
  description: string;
  options: PresetOption[];
  value: string;
  onChange: (connectionId: string) => void;
};

const tierInfo: Record<ModelTier, { title: string; label: string; description: string }> = {
  main: {
    title: 'Main nodes',
    label: 'Main model',
    description: 'Writes the story and powers the assistants. Use your strongest model.',
  },
  helper: {
    title: 'Helper nodes',
    label: 'Helper model',
    description: 'Translation, tracking and summaries. A fast, small model is enough.',
  },
};

type Props = {
  connections: ConnectionPreset[];
  providerHealthById: Record<string, ProviderConnectionHealth>;
  assignments: ModelAssignments;
  fallbackConnectionId: string;
  activeSlotKeys: ReadonlySet<string>;
  onAssignTier: (tier: ModelTier, connectionId: string) => void;
  onAssignSlot: (key: string, connectionId: string | undefined) => void;
  mediaRows: MediaModelRow[];
};

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

/** Collapsed: a "Change" button. Open: the preset dropdown with an X that closes it again. */
function ModelChoice({
  id,
  open,
  value,
  options,
  changeLabel,
  closeLabel,
  onOpen,
  onChange,
  onClose,
}: {
  id: string;
  open: boolean;
  value: string;
  options: PresetOption[];
  changeLabel: string;
  closeLabel: string;
  onOpen: () => void;
  onChange: (connectionId: string) => void;
  onClose: () => void;
}) {
  if (!open) {
    return (
      <button type="button" className="model-change-button" onClick={onOpen}>
        {changeLabel}
      </button>
    );
  }
  return (
    <div className="model-choice-open">
      <NodeCustomSelect id={id} value={value} options={options} onChange={(next) => onChange(String(next))} />
      <button type="button" className="model-choice-close" onClick={onClose} title={closeLabel} aria-label={closeLabel}>
        <CloseIcon />
      </button>
    </div>
  );
}

export function ModelAssignmentPanel({
  connections,
  providerHealthById,
  assignments,
  fallbackConnectionId,
  activeSlotKeys,
  onAssignTier,
  onAssignSlot,
  mediaRows,
}: Props) {
  const [editingKeys, setEditingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const setEditing = (key: string, editing: boolean) =>
    setEditingKeys((current) => {
      const next = new Set(current);
      if (editing) next.add(key);
      else next.delete(key);
      return next;
    });
  const textConnections = connections.filter((connection) =>
    isTextGenerationConnection(connection, providerHealthById[connection.id]),
  );
  const llmConnectionIds = new Set(textConnections.map((connection) => connection.id));
  const presetOptions = textConnections.map((connection) =>
    providerOption(connection, providerHealthById[connection.id]),
  );

  const tierCard = (tier: ModelTier) => {
    const info = tierInfo[tier];
    const tierId = resolveTierConnectionId(assignments, tier, llmConnectionIds, fallbackConnectionId);
    const slots = modelSlots.filter((slot) => slot.tier === tier);
    const overrideCount = slots.filter((slot) => llmConnectionIds.has(assignments.slots[slot.key] ?? '')).length;
    return (
      <section className={`model-tier model-tier-${tier}`} aria-label={info.title}>
        <header className="model-tier-header">
          <div className="model-tier-heading">
            <span className="model-tier-title">{info.title}</span>
            <span className="model-tier-count">
              {overrideCount ? `${overrideCount} changed` : `All use the ${info.label.toLowerCase()}`}
            </span>
          </div>
          <p>{info.description}</p>
          <label className="model-tier-label" htmlFor={`model-tier-${tier}`}>
            {info.label.toUpperCase()}
          </label>
          <NodeCustomSelect
            id={`model-tier-${tier}`}
            value={tierId}
            options={presetOptions}
            onChange={(id) => onAssignTier(tier, String(id))}
          />
        </header>
        <ul className="model-slot-list">
          {slots.map((slot) => {
            const override = assignments.slots[slot.key];
            const overridden = !!override && llmConnectionIds.has(override);
            return (
              <li key={slot.key} className={`model-slot${overridden ? ' overridden' : ''}`}>
                <div className="model-slot-text">
                  <span className="model-slot-name">
                    {slot.label}
                    {activeSlotKeys.has(slot.key) && (
                      <span className="model-slot-active" title="Used by the open workflow">
                        In workflow
                      </span>
                    )}
                  </span>
                  <span className="model-slot-description">{slot.description}</span>
                </div>
                <div className="model-slot-select">
                  <ModelChoice
                    id={`model-slot-${slot.key}`}
                    open={overridden || editingKeys.has(slot.key)}
                    value={overridden ? override : tierId}
                    options={presetOptions}
                    changeLabel="Change model"
                    closeLabel={`Use the ${info.label.toLowerCase()} again`}
                    onOpen={() => setEditing(slot.key, true)}
                    onChange={(id) => {
                      onAssignSlot(slot.key, id);
                      setEditing(slot.key, false);
                    }}
                    onClose={() => {
                      onAssignSlot(slot.key, undefined);
                      setEditing(slot.key, false);
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <div className="model-assignment-panel">
      <p className="model-assignment-intro">
        Assignments are global and apply to every workflow. Nodes use their group model unless you
        change it here or on the node itself.
      </p>
      <div className="model-assignment-columns">
        <div className="model-assignment-column">
          {tierCard('main')}
          <section className="model-tier model-tier-media" aria-label="Image and voice">
            <header className="model-tier-header">
              <div className="model-tier-heading">
                <span className="model-tier-title">Image &amp; Voice</span>
              </div>
              <p>Providers for generated pictures and spoken audio.</p>
            </header>
            <ul className="model-slot-list">
              {mediaRows.map((row) => (
                <li key={row.key} className="model-slot">
                  <div className="model-slot-text">
                    <span className="model-slot-name">{row.label}</span>
                    <span className="model-slot-description">{row.description}</span>
                  </div>
                  <div className="model-slot-select">
                    <NodeCustomSelect
                      id={`model-media-${row.key}`}
                      value={row.options.length ? row.value : ''}
                      disabled={!row.options.length}
                      options={row.options.length
                        ? row.options
                        : [{ value: '', label: 'Create a preset first' }]}
                      onChange={(id) => row.onChange(String(id))}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="model-assignment-column">{tierCard('helper')}</div>
      </div>
    </div>
  );
}

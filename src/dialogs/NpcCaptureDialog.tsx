import { useState } from 'react';
import type { NpcCandidate } from '../characters/automaticTurnNpcCapture';
import { normalizeGeneratedCharacterImage } from '../characters/assistantMedia';
import type { NpcLibrarySetInfo } from '../characters/npcLibrary';
import { isImageGenerationConnection } from '../images/providers';
import type { RpStorybookCharacterImage } from '../nodes/rp-storybook/model';
import {
  ImageGenerationAssistantDialog,
  type ImageGenerationAssistantDialogProps,
} from '../components/ImageGenerationAssistantDialog';

export type NpcCaptureImageGenerationConfig = Omit<
  ImageGenerationAssistantDialogProps,
  'saveCharacters' | 'preferredSaveCharacterId' | 'onSaveImage' | 'onClose'
>;

export type NpcCaptureAddOptions = {
  portraitsByName: Record<string, RpStorybookCharacterImage>;
  generateMissingPortraits: boolean;
  npcSetId?: string;
};

/**
 * End-of-turn offer to keep people the story just introduced.
 *
 * Everything is ticked by default so the common answer is one tap, and
 * "Not now" refuses every listed name for good — being asked twice about the
 * same person is what would make this feature annoying enough to turn off.
 */
export function NpcCaptureDialog({
  candidates,
  busy,
  error,
  availableNpcSets,
  defaultNpcSetId = 'default',
  imageGeneration,
  onAdd,
  onDismiss,
}: {
  candidates: NpcCandidate[];
  busy: boolean;
  error: string | null;
  availableNpcSets?: readonly NpcLibrarySetInfo[];
  defaultNpcSetId?: string;
  imageGeneration?: NpcCaptureImageGenerationConfig;
  onAdd: (accepted: NpcCandidate[], refused: NpcCandidate[], options: NpcCaptureAddOptions) => void;
  onDismiss: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(candidates.map((candidate) => candidate.name)),
  );
  const [portraitsByName, setPortraitsByName] = useState<Record<string, RpStorybookCharacterImage>>({});
  const [portraitTarget, setPortraitTarget] = useState<NpcCandidate | null>(null);
  const [generateMissingPortraits, setGenerateMissingPortraits] = useState(false);
  const [targetSetId, setTargetSetId] = useState(defaultNpcSetId);

  const hasImageProvider = !!imageGeneration?.connections.some((connection) =>
    isImageGenerationConnection(connection, imageGeneration.providerHealthById[connection.id]),
  );

  const toggle = (name: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const accepted = candidates.filter((candidate) => selected.has(candidate.name));
  const refused = candidates.filter((candidate) => !selected.has(candidate.name));
  const selectedMissingPortraitCount = accepted.filter((candidate) => !portraitsByName[candidate.name]).length;

  const portraitDraftId = portraitTarget
    ? `npc-capture-${portraitTarget.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'character'}`
    : '';
  const portraitCandidateContext = portraitTarget
    ? [
        'New NPC candidate being added to the NPC Library:',
        `Name: ${portraitTarget.name}`,
        portraitTarget.description ? `Description: ${portraitTarget.description}` : '',
        portraitTarget.appearance ? `Appearance: ${portraitTarget.appearance}` : '',
        imageGeneration?.characterContext ?? '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  return (
    <div
      className="dialog-backdrop"
      onClick={(event) => event.target === event.currentTarget && !busy && !portraitTarget && onDismiss()}
    >
      <div className="text-dialog node-text-dialog npc-capture-dialog" role="dialog" aria-label="New people in this scene">
        <div className="dialog-header">
          <div>
            <h2>New people in this scene</h2>
            <p>Save them to the NPC Library so they can return in later stories.</p>
          </div>
          <button type="button" className="close-button" onClick={onDismiss} disabled={busy} aria-label="Close dialog">
            ✕
          </button>
        </div>

        <div className="text-form npc-capture-body">
          {candidates.map((candidate) => {
            const portrait = portraitsByName[candidate.name];
            return (
              <div key={candidate.name} className="npc-capture-row">
                <label className="npc-capture-row-toggle">
                  <input
                    type="checkbox"
                    checked={selected.has(candidate.name)}
                    disabled={busy}
                    onChange={() => toggle(candidate.name)}
                  />
                  {portrait && (
                    <img
                      className="npc-capture-portrait-thumb"
                      src={portrait.dataUrl}
                      alt={`${candidate.name} portrait`}
                    />
                  )}
                  <span className="npc-capture-text">
                    <strong>{candidate.name}</strong>
                    {candidate.description && <span className="npc-capture-detail">{candidate.description}</span>}
                    {candidate.appearance && <span className="npc-capture-detail">{candidate.appearance}</span>}
                  </span>
                </label>
                {hasImageProvider && (
                  <div className="npc-capture-row-actions">
                    <button
                      type="button"
                      className="lorebook-button npc-capture-portrait-button"
                      disabled={busy}
                      onClick={() => setPortraitTarget(candidate)}
                    >
                      {portrait ? 'Change Portrait' : 'Portrait'}
                    </button>
                    {portrait && (
                      <button
                        type="button"
                        className="lorebook-button npc-capture-portrait-remove"
                        disabled={busy}
                        aria-label={`Remove portrait for ${candidate.name}`}
                        onClick={() =>
                          setPortraitsByName((current) => {
                            const next = { ...current };
                            delete next[candidate.name];
                            return next;
                          })
                        }
                      >
                        ✕
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {hasImageProvider && selectedMissingPortraitCount > 0 && (
            <label className="npc-capture-option">
              <input
                type="checkbox"
                checked={generateMissingPortraits}
                disabled={busy}
                onChange={(event) => setGenerateMissingPortraits(event.target.checked)}
              />
              <span>
                Also auto-generate {selectedMissingPortraitCount === 1 ? 'a portrait' : 'portraits'} after saving
              </span>
            </label>
          )}

          {availableNpcSets && availableNpcSets.length > 1 && (
            <label className="npc-capture-set-picker">
              <span>Save to NPC set</span>
              <select
                value={targetSetId}
                disabled={busy}
                onChange={(event) => setTargetSetId(event.target.value)}
              >
                {availableNpcSets.map((set) => (
                  <option key={set.id} value={set.id}>
                    {set.name} ({set.characterCount})
                  </option>
                ))}
              </select>
            </label>
          )}

          {error && <p className="npc-capture-error">{error}</p>}
        </div>

        <div className="dialog-footer npc-capture-footer">
          <button type="button" className="lorebook-button" onClick={onDismiss} disabled={busy}>
            Not now
          </button>
          <button
            type="button"
            className="lorebook-button primary"
            onClick={() =>
              onAdd(accepted, refused, {
                portraitsByName,
                generateMissingPortraits: hasImageProvider && generateMissingPortraits,
                npcSetId: targetSetId,
              })
            }
            disabled={busy || accepted.length === 0}
          >
            {busy ? 'Adding…' : `Add ${accepted.length === 1 ? '1 character' : `${accepted.length} characters`}`}
          </button>
        </div>
      </div>

      {portraitTarget && imageGeneration && (
        <ImageGenerationAssistantDialog
          {...imageGeneration}
          characterContext={portraitCandidateContext}
          saveCharacters={[
            {
              id: portraitDraftId,
              name: portraitTarget.name,
              images: portraitsByName[portraitTarget.name] ? [portraitsByName[portraitTarget.name]] : [],
            },
          ]}
          preferredSaveCharacterId={portraitDraftId}
          onSaveImage={async ({ dataUrl, description }) => {
            const target = portraitTarget;
            const slug = target.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'npc';
            const normalized = await normalizeGeneratedCharacterImage(dataUrl, `${slug}-portrait.png`);
            const withDescription: RpStorybookCharacterImage = {
              ...normalized,
              description: description || target.appearance || target.description || '',
            };
            setPortraitsByName((current) => ({ ...current, [target.name]: withDescription }));
            setSelected((current) => {
              const next = new Set(current);
              next.add(target.name);
              return next;
            });
            setPortraitTarget(null);
          }}
          onClose={() => setPortraitTarget(null)}
        />
      )}
    </div>
  );
}

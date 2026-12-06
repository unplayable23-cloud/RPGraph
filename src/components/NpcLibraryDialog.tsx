import { usePanelNavigationOverlay } from '../navigation/usePanelNavigation';
import { CharacterName } from './CharacterName';
import { PrivacyModeBadge } from './CharacterPhoneAppMarks';
import { migratedProfileName } from '../characters/character';
import type { NpcParticipantSnapshots } from '../characters/npcParticipants';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { EffectiveCharacterRegistry } from '../characters/registry';
import type { NpcLibraryEntry, NpcLibrarySetInfo, NpcLibrarySnapshot } from '../characters/npcLibrary';
import {
  BUNDLED_NPC_SET_ID,
  DEFAULT_NPC_SET_ID,
  type StorybookNpcSetSelection,
} from '../characters/npcLibrarySets';
import { characterLibrarySummary, characterMatchesLibrarySearch, characterProvenanceStages, characterStorageBadge, effectiveLibraryEntry, visibleLibraryEntries, libraryActivityPosts, libraryCharacterWithPosts, libraryCharacterContentEqual } from '../characters/librarySummary';
import { appAvatarDataUrl } from '../characters/portrait';
import { publicationSourceLabel } from '../characters/externalNpcs';
import type { Character } from '../characters/character';
import { characterContentEqual } from '../characters/contentComparison';

type NpcLibraryDialogProps = {
  characterColors?: ReadonlyMap<string, string>;
  snapshot: NpcLibrarySnapshot | null;
  participants?: NpcParticipantSnapshots;
  openingParticipants?: NpcParticipantSnapshots;
  activity?: unknown;
  interactedCharacterIds: readonly string[];
  busy?: boolean;
  dismissOnEscape?: boolean;
  onRemove?: (characterId: string, nodeId: string) => void;
  activeRegistry: EffectiveCharacterRegistry;
  loading: boolean;
  status: string;
  storybookNodeId?: string;
  onAddToStorybook: (characterId: string, nodeId: string) => void;
  onReload: () => void;
  onOpenFolder: (setId?: string) => void;
  onClose: () => void;
  onCreateCharacter: () => void;
  onEditCharacter: (entry: NpcLibraryEntry) => void;
  onOpenStorybook: (nodeId: string) => void;
  activeStorybookLabel?: string;
  npcSetSelection?: StorybookNpcSetSelection;
  availableSets?: readonly NpcLibrarySetInfo[];
  bundledCount?: number;
  externalStorybookCount?: number;
  onUpdateNpcSetSelection?: (next: StorybookNpcSetSelection) => void;
  onCreateNpcSet?: (name: string) => Promise<NpcLibrarySetInfo>;
  onDuplicateNpcSet?: (sourceSetId: string, newName: string) => Promise<NpcLibrarySetInfo>;
  onRenameNpcSet?: (setId: string, newName: string) => Promise<NpcLibrarySetInfo>;
  onDeleteNpcSet?: (setId: string) => Promise<void>;
};

const appLabels = { fotogram: 'Fotogram', whatsup: 'WhatsUp', onlyfriends: 'OnlyFriends', matchme: 'MatchMe' } as const;

function UnlockCharactersDialog({ onClose }: {
  onClose: () => void;
}) {
  usePanelNavigationOverlay(onClose);
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector('button')?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return <div className="dialog-backdrop npc-unlock-backdrop" role="presentation" onClick={onClose}>
    <section ref={dialogRef} className="npc-unlock-dialog" role="dialog" aria-modal="true" aria-labelledby="npc-unlock-title"
      onClick={(event) => event.stopPropagation()} onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
        if (event.key === 'Tab') {
          const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? []);
          const first = controls[0]; const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <div className="dialog-header"><h2 id="npc-unlock-title">Encrypted Characters</h2>
        <button type="button" className="close-button" onClick={onClose}>Close</button></div>
        <div className="npc-unlock-content">
          <h3>Automatic unlocking</h3>
          <p>Save your character with the same password as your Storybook or RP Save. Open that protected game to unlock matching NPC Library characters automatically.</p>
          <p>Characters cannot be unlocked manually here. A protected game requires encrypted saves and exports using its existing password, including the Storybook and NPCs retained in an RP Save.</p>
          <p>Only the active game password is used. Starting another game updates which NPCs are unlocked. Passwords stay in memory and original NPC files remain encrypted.</p>
        </div>
    </section>
  </div>;
}

type DisplayEntry = {
  character: Character;
  libraryEntry?: NpcLibraryEntry & { editedBuiltIn: boolean };
  inStorybook: boolean;
  storybookEdited: boolean;
  localEdited: boolean;
  playable: boolean;
  nodeId?: string;
  retained: boolean;
  hasActivity: boolean;
  snapshotEdited: boolean;
  storageBadge?: ReturnType<typeof characterStorageBadge>;
  diagnosticOnly?: boolean;
  unlocked?: boolean;
};

function CharacterRow({ color, display, issues, canImport, onImport, onEdit, onRemove }: {
  color?: string;
  display: DisplayEntry; issues: string[]; canImport: boolean; onImport: () => void; onEdit: () => void; onRemove?: () => void;
}) {
  const { character, libraryEntry, inStorybook, storybookEdited, localEdited } = display;
  const { apps, used, unused, initials } = useMemo(() => characterLibrarySummary(character), [character]);
  const portrait = useMemo(() => appAvatarDataUrl(character,
    character.images.find((image) => image.id === character.profileImage?.imageId)), [character]);
  const [failedPortrait, setFailedPortrait] = useState('');
  // Shown only while the external Storybook copy is the effective character.
  const publication = !inStorybook && !display.retained && libraryEntry?.tier === 'saved-storybook'
    ? libraryEntry.publication : undefined;
  const provenance = characterProvenanceStages({
    tier: libraryEntry?.tier, editedBuiltIn: libraryEntry?.editedBuiltIn,
    localEdited, inStorybook, storybookEdited, retained: display.retained, snapshotEdited: display.snapshotEdited,
  });
  return (
    <li className="npc-library-row">
      <div className="npc-library-avatar" style={color ? { borderColor: color, color } : undefined} aria-hidden="true">
        {portrait && portrait !== failedPortrait
          ? <img src={portrait} alt="" loading="lazy" onError={() => setFailedPortrait(portrait)} />
          : initials}
      </div>
      <div className="npc-library-identity">
        <h3><CharacterName color={color}>{character.name}</CharacterName>{display.unlocked && <span className="npc-library-lock" role="img" aria-label="Unlocked" title="Unlocked">🔓</span>}</h3>
        <div className="npc-library-badges">
          <span className="npc-library-provenance" aria-label={`Active character source: ${provenance.map((stage) => stage.label).join(' then ')}`}>
            {provenance.map((stage, index) => <span className="npc-library-provenance-segment" key={stage.label}>
              {index > 0 && <span className="npc-library-provenance-arrow" aria-hidden="true">›</span>}
              <span className={`npc-library-provenance-stage${index === provenance.length - 1 ? ' active' : ''}`}
                title={`${stage.title}${index === provenance.length - 1 ? '. This is the active version.' : ''}`}>
                {stage.label}
              </span>
            </span>)}
          </span>
          {publication && <span className="npc-library-origin" title={publication.pinned
            ? 'Imported with this RP. Its posts stay as saved even when the source Storybook or RP Save changes.'
            : publication.kind === 'save'
              ? 'Character state and own posts come from the latest usable RP Save of this Storybook.'
              : 'Character state and own posts come from this stored Storybook and its Opening History.'}>
            Posts from: {publicationSourceLabel(publication)}
          </span>}
          {display.storageBadge && <span className="npc-library-storage-badge" title={display.storageBadge.title}
            aria-label={`${display.storageBadge.label === 'SB' ? 'Storybook' : 'RP save'} storage: ${display.storageBadge.title}`}>
            <span aria-hidden="true">💾</span> {display.storageBadge.label}
          </span>}
        </div>
      </div>
      <div className="npc-library-accounts">
        {Object.entries(appLabels).map(([key, label]) => {
          const app = key as keyof typeof appLabels;
          const account = apps[app];
          const posts = account?.initialPosts?.length ?? 0;
          const photos = app === 'matchme' ? apps.matchme?.profile?.photoIds.length ?? 0 : 0;
          // A disabled entry is an unused placeholder; it reads the same as a missing account.
          const enabled = account?.enabled === true;
          const populated = enabled && (posts > 0 || photos > 0);
          const activity = !enabled ? 'No account' : app === 'matchme'
            ? (photos ? `${photos} profile photo${photos === 1 ? '' : 's'}` : 'No profile photos')
            : app === 'whatsup' ? 'Account ready' : posts ? `${posts} post${posts === 1 ? '' : 's'}` : 'No posts';
          const secondAccount = app === 'whatsup' && enabled ? apps.whatsup?.alias?.name.trim() : '';
          const supportsPrivacy = app === 'fotogram' || app === 'onlyfriends';
          const privacy = supportsPrivacy && enabled && account?.privacyMode === true;
          const handle = !enabled ? '—' : app === 'whatsup' ? character.name : account && migratedProfileName(account, character.name) ? `@${migratedProfileName(account, character.name)}` : '—';
          const status = app === 'whatsup' ? `Active account${secondAccount ? ` · Second account: ${secondAccount}` : ' · No second account'}`
            : `${populated ? 'Active account' : 'Account created'} · ${activity}`;
          const tooltip = !enabled ? `${label}: no account`
            : `${label}: ${handle} · ${status}${supportsPrivacy ? ` · Privacy Mode ${privacy ? 'on (real name hidden)' : 'off'}` : ''}`;
          return <div key={app} title={tooltip} className={`npc-library-account ${enabled ? populated || app === 'whatsup' ? 'published' : 'ready' : 'inactive missing'}`}>
            <span className="npc-library-account-mark">
              <span aria-hidden="true">{enabled ? populated || secondAccount ? '✓✓' : '✓' : '✕'}</span>
              {privacy && <PrivacyModeBadge />}
            </span>
            <div><strong>{label}</strong><span className="npc-library-handle">{handle}</span>
              <small>{secondAccount ? `Second: ${secondAccount}` : activity}</small></div>
          </div>;
        })}
      </div>
      <div className="npc-library-images" title="Distinct images in this character file. Used includes the portrait, enabled app avatars, published posts and MatchMe profile photos. Unused images are available for future sharing or posts.">
        <span>Images</span><strong>{used} <small>used</small></strong><strong>{unused} <small>unused</small></strong>
      </div>
      <div className="npc-library-row-actions">
        <button type="button" onClick={onEdit}>{inStorybook ? 'Open Storybook' : display.retained ? 'Edit RP Copy' : 'Edit Library File'}</button>
        {display.playable ? (
          <button
            type="button"
            className="npc-library-playable-button"
            disabled={!onRemove}
            title={onRemove ? 'Click to remove from playable cast' : 'This character is playable.'}
            onClick={onRemove}
          >
            <span className="label-playable">Playable</span>
            <span className="label-remove">Remove</span>
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={!canImport}
            onClick={onImport}
          >
            Make Playable
          </button>
        )}
      </div>
      {issues.length > 0 && <details className="npc-library-row-issues">
        <summary aria-label={`Diagnostics for ${character.name}: ${issues.length}`} title="Show character diagnostics">ⓘ</summary>
        <ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
      </details>}
    </li>
  );
}

export function NpcLibraryDialog({
  characterColors,
  snapshot,
  participants = {},
  openingParticipants = {},
  activity,
  interactedCharacterIds,
  busy = false,
  dismissOnEscape = true,
  onRemove,
  activeRegistry,
  loading,
  status,
  storybookNodeId,
  onAddToStorybook,
  onReload,
  onOpenFolder,
  onClose,
  onCreateCharacter,
  onEditCharacter,
  onOpenStorybook,
  activeStorybookLabel,
  npcSetSelection,
  availableSets,
  bundledCount,
  externalStorybookCount,
  onUpdateNpcSetSelection,
  onCreateNpcSet,
  onDuplicateNpcSet,
  onRenameNpcSet,
  onDeleteNpcSet,
}: NpcLibraryDialogProps) {
  usePanelNavigationOverlay(onClose);
  const interactedIds = useMemo(() => new Set(interactedCharacterIds), [interactedCharacterIds]);
  const [importStatus, setImportStatus] = useState('');
  const [showUnlock, setShowUnlock] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [setAction, setSetAction] = useState<
    | null
    | { kind: 'create'; name: string }
    | { kind: 'duplicate'; sourceSetId: string; sourceName: string; name: string }
    | { kind: 'rename'; setId: string; name: string }
    | { kind: 'delete'; setId: string; name: string }
  >(null);
  const [setBusy, setSetBusy] = useState(false);
  const [setError, setSetError] = useState('');
  const resolvedSets = availableSets ?? snapshot?.sets ?? [];
  const canManageSets = !!npcSetSelection && !!onUpdateNpcSetSelection && !snapshot?.browserLimited;

  const toggleUserSet = (setId: string) => {
    if (!npcSetSelection || !onUpdateNpcSetSelection) return;
    const isIncluded = npcSetSelection.includedSetIds.includes(setId);
    const nextIncluded = isIncluded
      ? npcSetSelection.includedSetIds.filter((id) => id !== setId)
      : [...npcSetSelection.includedSetIds, setId];
    const nextSaveTarget = nextIncluded.includes(npcSetSelection.saveTargetSetId)
      ? npcSetSelection.saveTargetSetId
      : nextIncluded[0] ?? npcSetSelection.saveTargetSetId;
    onUpdateNpcSetSelection({
      ...npcSetSelection,
      includedSetIds: nextIncluded,
      saveTargetSetId: nextSaveTarget,
    });
  };

  const submitSetAction = async () => {
    if (!setAction || setBusy) return;
    setSetBusy(true);
    setSetError('');
    try {
      if (setAction.kind === 'create' && onCreateNpcSet) {
        const created = await onCreateNpcSet(setAction.name);
        if (npcSetSelection && onUpdateNpcSetSelection) {
          onUpdateNpcSetSelection({
            ...npcSetSelection,
            includedSetIds: Array.from(new Set([...npcSetSelection.includedSetIds, created.id])),
            saveTargetSetId: created.id,
          });
        }
      } else if (setAction.kind === 'duplicate' && onDuplicateNpcSet) {
        const created = await onDuplicateNpcSet(setAction.sourceSetId, setAction.name);
        if (npcSetSelection && onUpdateNpcSetSelection) {
          onUpdateNpcSetSelection({
            ...npcSetSelection,
            includedSetIds: Array.from(new Set([...npcSetSelection.includedSetIds, created.id])),
            saveTargetSetId: created.id,
          });
        }
      } else if (setAction.kind === 'rename' && onRenameNpcSet) {
        await onRenameNpcSet(setAction.setId, setAction.name);
      } else if (setAction.kind === 'delete' && onDeleteNpcSet) {
        const deletedId = setAction.setId;
        await onDeleteNpcSet(deletedId);
        if (npcSetSelection && onUpdateNpcSetSelection) {
          const nextIncluded = npcSetSelection.includedSetIds.filter((id) => id !== deletedId);
          onUpdateNpcSetSelection({
            ...npcSetSelection,
            includedSetIds: nextIncluded,
            saveTargetSetId:
              npcSetSelection.saveTargetSetId === deletedId
                ? nextIncluded[0] ?? DEFAULT_NPC_SET_ID
                : npcSetSelection.saveTargetSetId,
          });
        }
      }
      setSetAction(null);
    } catch (error) {
      setSetError(error instanceof Error ? error.message : String(error));
    } finally {
      setSetBusy(false);
    }
  };
  const lockedFiles = (snapshot?.files ?? []).filter((file) => file.protection === 'encrypted' && !file.unlocked);
  const targetNodeId = storybookNodeId ?? '';
  const libraryEntries = useMemo(() => visibleLibraryEntries(snapshot?.entries ?? []), [snapshot]);
  const posts = useMemo(() => libraryActivityPosts(activity), [activity]);
  const entries = useMemo(() => {
    const bundledById = new Map((snapshot?.entries ?? []).filter((entry) => entry.tier === 'bundled')
      .map((entry) => [entry.character.id, entry.character]));
    const display: DisplayEntry[] = activeRegistry.characters.map((effective) => {
      const character = libraryCharacterWithPosts(effective.character, posts);
      const libraryEntry = effectiveLibraryEntry(libraryEntries, character.id);
      const bundled = bundledById.get(character.id);
      const saved = participants[character.id]?.character;
      const inStorybook = effective.provenance.tier === 'storybook';
      const source = libraryEntry?.character;
      return { character, libraryEntry, inStorybook,
        storageBadge: characterStorageBadge({ inStorybook, retained: effective.provenance.tier === 'snapshot',
          character: effective.character, openingCharacter: openingParticipants[character.id]?.character }),
        playable: effective.playerSelectable, nodeId: inStorybook ? effective.provenance.source : undefined,
        retained: !!saved || effective.provenance.tier === 'snapshot',
        hasActivity: interactedIds.has(character.id),
        snapshotEdited: !!saved && !!libraryEntry && !libraryCharacterContentEqual(character, libraryEntry.character),
        storybookEdited: inStorybook && !!source && !libraryCharacterContentEqual(character, source),
        localEdited: !!libraryEntry?.editedBuiltIn && !!bundled && !characterContentEqual(libraryEntry.character, bundled),
      };
    });
    // Keep quarantined files accessible for diagnostics.
    display.push(...libraryEntries.filter((entry) => !display.some((row) => row.libraryEntry === entry)).map((entry) => ({
      character: entry.character, libraryEntry: entry, inStorybook: false, storybookEdited: false,
      localEdited: !!entry.editedBuiltIn && !!bundledById.get(entry.character.id) &&
        !characterContentEqual(entry.character, bundledById.get(entry.character.id)!),
      playable: false, retained: false, hasActivity: false, snapshotEdited: false, diagnosticOnly: true,
    })));
    return display.sort((left, right) => {
      const leftGroup = left.playable ? 0 : left.hasActivity ? 1 : 2;
      const rightGroup = right.playable ? 0 : right.hasActivity ? 1 : 2;
      return leftGroup - rightGroup || left.character.name.localeCompare(right.character.name);
    });
  }, [activeRegistry, libraryEntries, snapshot, participants, openingParticipants, posts, interactedIds]);

  const filteredEntries = useMemo(
    () => entries.filter((entry) => characterMatchesLibrarySearch(entry.character, searchQuery)),
    [entries, searchQuery],
  );
  const filteredLockedFiles = useMemo(() => {
    const needle = searchQuery.normalize('NFKC').trim().replace(/^@+/, '').toLocaleLowerCase();
    if (!needle) return lockedFiles;
    return lockedFiles.filter((file) => (file.characterName || file.name).normalize('NFKC').toLocaleLowerCase().includes(needle));
  }, [lockedFiles, searchQuery]);

  const sections = useMemo(() => {
    const playable = filteredEntries.filter((entry) => entry.playable);
    const interacted = filteredEntries.filter((entry) => !entry.playable && entry.hasActivity);
    const available = filteredEntries.filter((entry) => !entry.playable && !entry.hasActivity);

    return [
      { id: 'playable', title: 'Playable Characters', entries: playable },
      { id: 'interacted', title: 'Interacted Characters', entries: interacted },
      { id: 'available', title: 'Available Characters', entries: available },
    ].filter((section) => section.entries.length > 0);
  }, [filteredEntries]);

  const issuesFor = (entry: NpcLibraryEntry) => [
    ...(snapshot?.diagnostics ?? []).filter((item) => item.tier === entry.tier && item.fileName === entry.fileName).map((item) => item.message),
    ...activeRegistry.diagnostics.filter((item) => item.characterIds.includes(entry.character.id)).map((item) => item.message),
  ];
  const generalIssues = [
    ...(snapshot?.diagnostics ?? []).filter((item) => !libraryEntries.some((entry) => entry.tier === item.tier && entry.fileName === item.fileName))
      .map((item) => `${item.fileName || `${item.tier} directory`}: ${item.message}`),
    ...activeRegistry.diagnostics.filter((item) => !entries.some((entry) => item.characterIds.includes(entry.character.id))).map((item) => item.message),
  ];
  const diagnosticCount = (snapshot?.diagnostics.length ?? 0) + activeRegistry.diagnostics.length;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && dismissOnEscape && !showUnlock) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dismissOnEscape, onClose, showUnlock]);

  return (
    <div className="dialog-backdrop" role="presentation" onClick={() => { if (!showUnlock) onClose(); }}>
      <section className="npc-library-dialog" role="dialog" aria-modal={!showUnlock} inert={showUnlock} aria-labelledby="npc-library-title"
        onClick={(event) => event.stopPropagation()}>
        <main className="npc-library-main" aria-label="Library characters" aria-busy={loading}>
          {filteredEntries.length || filteredLockedFiles.length ? (
            <ul className="npc-library-list">
              {sections.map((section) => (
                <Fragment key={section.id}>
                  <li className="npc-library-section-divider" role="separator" aria-label={section.title}>
                    <span>{section.title}</span>
                  </li>
                  {section.entries.map((display) => {
                    const entry = display.libraryEntry;
                    const effective = activeRegistry.characters.find((item) => item.character.id === display.character.id);
                    const available = effective && !effective.playerSelectable && !display.diagnosticOnly;
                    const target = display.nodeId ?? targetNodeId;
                    return (
                      <CharacterRow
                        color={characterColors?.get(display.character.name)}
                        key={`${display.diagnosticOnly ? entry?.source : 'effective'}:${display.character.id}`}
                        display={{ ...display, unlocked: !!entry && !!snapshot?.files?.some((file) => file.tier === entry.tier && file.fileName === entry.fileName && file.unlocked) }}
                        onEdit={() => display.inStorybook ? onOpenStorybook(display.nodeId!) : onEditCharacter(display.retained
                          ? { character: display.character, tier: 'user', source: `snapshot:${display.character.id}`, fileName: `${display.character.name}.json` }
                          : entry!)}
                        issues={entry ? issuesFor(entry) : []}
                        onRemove={onRemove && display.nodeId && !busy ? () => onRemove(display.character.id, display.nodeId!) : undefined}
                        canImport={!!available && !loading && !busy && !!target}
                        onImport={() => {
                          try {
                            onAddToStorybook(display.character.id, target);
                            setImportStatus(`Added ${display.character.name} as a playable Storybook character. Save the Storybook or RP to keep this change.`);
                          } catch (error) {
                            setImportStatus(`Character import failed: ${error instanceof Error ? error.message : String(error)}`);
                          }
                        }}
                      />
                    );
                  })}
                </Fragment>
              ))}
              {filteredLockedFiles.length > 0 && <li className="npc-library-section-divider"><span>Encrypted Characters · Locked</span></li>}
              {filteredLockedFiles.map((file) => <li className="npc-library-row npc-library-locked-row" key={`locked:${file.tier}:${file.fileName}`}>
                <div className="npc-library-avatar" aria-hidden="true">🔒</div>
                <div className="npc-library-identity">
                  <h3>{file.characterName || file.name}<span className="npc-library-lock" role="img" aria-label="Locked" title="Locked">🔒</span></h3>
                  <div className="npc-library-badges"><span className="npc-library-origin">Encrypted</span></div>
                </div>
                <div className="npc-library-accounts" aria-label="Encrypted account details">
                  {Object.entries(appLabels).map(([app, label]) => <div key={app} className="npc-library-account inactive">
                    <span className="npc-library-account-mark" aria-hidden="true">—</span>
                    <div><strong>{label}</strong><span className="npc-library-handle">—</span><small>—</small></div>
                  </div>)}
                </div>
                <div className="npc-library-images" aria-label="Encrypted image details">
                  <span>Images</span><strong>— <small>used</small></strong><strong>— <small>unused</small></strong>
                </div>
                <div className="npc-library-row-actions npc-library-locked-actions">
                  <button type="button" onClick={() => setShowUnlock(true)}>Info</button></div>
              </li>)}
            </ul>
          ) : (
            <p className="npc-library-empty">{loading ? 'Loading characters…' : searchQuery.trim()
              ? `No characters match “${searchQuery.trim()}”.`
              : 'No characters found. Add character files to your NPC folder and reload the library.'}</p>
          )}
        </main>
        <aside className="npc-library-sidebar">
          <header><div><h2 id="npc-library-title">NPC Library</h2><p>Your character collection</p></div>
            <button type="button" className="close-button" onClick={onClose}>Close</button></header>
          <div className="npc-library-search">
            <label htmlFor="npc-library-search">Search characters</label>
            <input id="npc-library-search" type="search" value={searchQuery} autoFocus
              placeholder="Name or @profile" onChange={(event) => setSearchQuery(event.target.value)} />
            <small aria-live="polite">{filteredEntries.length + filteredLockedFiles.length} of {entries.length + lockedFiles.length} shown</small>
          </div>
          <div className="npc-library-actions">
            <button type="button" className="primary" onClick={onCreateCharacter}>Create Character</button>
            <button type="button" className="primary" onClick={onReload} disabled={loading}>{loading ? 'Reloading…' : 'Reload Library'}</button>
            <button
              type="button"
              onClick={() => onOpenFolder(npcSetSelection?.saveTargetSetId)}
              disabled={!snapshot || snapshot.browserLimited}
            >
              Open NPC Folder
            </button>
          </div>
          {canManageSets && npcSetSelection && onUpdateNpcSetSelection && (
            <section className="npc-library-sets" aria-label="NPC Sets for this Storybook">
              <div className="npc-library-sets-header">
                <div>
                  <h3>NPC Sets</h3>
                  {activeStorybookLabel && <small>For: {activeStorybookLabel}</small>}
                </div>
                {onCreateNpcSet && (
                  <button
                    type="button"
                    className="npc-library-set-new-btn"
                    disabled={loading || setBusy}
                    onClick={() => {
                      setSetError('');
                      setSetAction({ kind: 'create', name: '' });
                    }}
                  >
                    + New Set
                  </button>
                )}
              </div>

              {setAction && (
                <form
                  className="npc-library-set-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitSetAction();
                  }}
                >
                  {setAction.kind === 'delete' ? (
                    <p className="npc-library-set-confirm">
                      Delete set “{setAction.name}” and its files?
                    </p>
                  ) : (
                    <>
                      <label className="npc-library-set-form-label">
                        {setAction.kind === 'create'
                          ? 'New set name'
                          : setAction.kind === 'duplicate'
                            ? `Duplicate “${setAction.sourceName}” as`
                            : 'Rename set'}
                      </label>
                      <input
                        type="text"
                        value={setAction.name}
                        placeholder="e.g. Youngstown Cast"
                        disabled={setBusy}
                        autoFocus
                        onChange={(event) => setSetAction({ ...setAction, name: event.target.value })}
                      />
                    </>
                  )}
                  <div className="npc-library-set-form-actions">
                    <button
                      type="button"
                      disabled={setBusy}
                      onClick={() => {
                        setSetError('');
                        setSetAction(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className={setAction.kind === 'delete' ? 'danger' : 'primary'}
                      disabled={setBusy || (setAction.kind !== 'delete' && !setAction.name.trim())}
                    >
                      {setBusy
                        ? 'Working…'
                        : setAction.kind === 'create'
                          ? 'Create'
                          : setAction.kind === 'duplicate'
                            ? 'Duplicate'
                            : setAction.kind === 'rename'
                              ? 'Save'
                              : 'Delete'}
                    </button>
                  </div>
                </form>
              )}

              {setError && <p className="npc-library-set-error" role="alert">{setError}</p>}

              <ul className="npc-library-set-list">
                <li className="npc-library-set-item">
                  <label className="npc-library-set-toggle">
                    <input
                      type="checkbox"
                      checked={npcSetSelection.includeBundled}
                      disabled={loading || setBusy}
                      onChange={(event) =>
                        onUpdateNpcSetSelection({
                          ...npcSetSelection,
                          includeBundled: event.target.checked,
                        })
                      }
                    />
                    <span className="npc-library-set-name">Built-in</span>
                    {bundledCount !== undefined && (
                      <span className="npc-library-set-count">{bundledCount}</span>
                    )}
                  </label>
                  {onDuplicateNpcSet && (
                    <div className="npc-library-set-item-actions">
                      <button
                        type="button"
                        title="Duplicate Built-in set into a custom set"
                        disabled={loading || setBusy}
                        onClick={() => {
                          setSetError('');
                          setSetAction({
                            kind: 'duplicate',
                            sourceSetId: BUNDLED_NPC_SET_ID,
                            sourceName: 'Built-in',
                            name: 'Built-in Copy',
                          });
                        }}
                      >
                        Copy
                      </button>
                    </div>
                  )}
                </li>

                <li className="npc-library-set-item">
                  <label className="npc-library-set-toggle">
                    <input
                      type="checkbox"
                      checked={npcSetSelection.includeExternalStorybooks}
                      disabled={loading || setBusy}
                      onChange={(event) =>
                        onUpdateNpcSetSelection({
                          ...npcSetSelection,
                          includeExternalStorybooks: event.target.checked,
                        })
                      }
                    />
                    <span className="npc-library-set-name">Other Storybooks</span>
                    {externalStorybookCount !== undefined && (
                      <span className="npc-library-set-count">{externalStorybookCount}</span>
                    )}
                  </label>
                </li>

                {resolvedSets.map((set) => {
                  const checked = npcSetSelection.includedSetIds.includes(set.id);
                  const isCustom = !set.builtin && set.id !== DEFAULT_NPC_SET_ID;
                  return (
                    <li className="npc-library-set-item" key={set.id}>
                      <label className="npc-library-set-toggle">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={loading || setBusy}
                          onChange={() => toggleUserSet(set.id)}
                        />
                        <span className="npc-library-set-name">{set.name}</span>
                        <span className="npc-library-set-count">{set.characterCount}</span>
                      </label>
                      <div className="npc-library-set-item-actions">
                        {onDuplicateNpcSet && (
                          <button
                            type="button"
                            title={`Duplicate ${set.name}`}
                            disabled={loading || setBusy}
                            onClick={() => {
                              setSetError('');
                              setSetAction({
                                kind: 'duplicate',
                                sourceSetId: set.id,
                                sourceName: set.name,
                                name: `${set.name} Copy`,
                              });
                            }}
                          >
                            Copy
                          </button>
                        )}
                        {isCustom && onRenameNpcSet && (
                          <button
                            type="button"
                            aria-label={`Rename ${set.name}`}
                            title={`Rename ${set.name}`}
                            disabled={loading || setBusy}
                            onClick={() => {
                              setSetError('');
                              setSetAction({ kind: 'rename', setId: set.id, name: set.name });
                            }}
                          >
                            ✎
                          </button>
                        )}
                        {isCustom && onDeleteNpcSet && (
                          <button
                            type="button"
                            aria-label={`Delete ${set.name}`}
                            title={`Delete ${set.name}`}
                            disabled={loading || setBusy}
                            onClick={() => {
                              setSetError('');
                              setSetAction({ kind: 'delete', setId: set.id, name: set.name });
                            }}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {resolvedSets.length > 0 && (
                <label className="npc-library-set-save-target">
                  <span>Save new &amp; captured NPCs to</span>
                  <select
                    value={npcSetSelection.saveTargetSetId}
                    disabled={loading || setBusy}
                    onChange={(event) => {
                      const nextTarget = event.target.value;
                      onUpdateNpcSetSelection({
                        ...npcSetSelection,
                        includedSetIds: Array.from(new Set([...npcSetSelection.includedSetIds, nextTarget])),
                        saveTargetSetId: nextTarget,
                      });
                    }}
                  >
                    {resolvedSets.map((set) => (
                      <option key={set.id} value={set.id}>
                        {set.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </section>
          )}
          <section className="npc-library-statistics"><h3>Statistics</h3>
            <dl>{[
              ['Characters', entries.length],
              ['Locked files', lockedFiles.length],
              ['Playable', entries.filter((entry) => entry.playable).length],
              ['Interacted', entries.filter((entry) => !entry.playable && entry.hasActivity).length],
              ['RP copies', entries.filter((entry) => entry.retained && !entry.inStorybook).length],
              ['Built-in', libraryEntries.filter((entry) => entry.tier === 'bundled' || entry.editedBuiltIn).length],
              ['From Storybook', libraryEntries.filter((entry) => entry.tier === 'saved-storybook').length],
              ['Local NPCs', libraryEntries.filter((entry) => entry.tier === 'user').length],
              ['Account NPCs', libraryEntries.filter((entry) => entry.tier === 'account').length],
              ['Ignored files', snapshot?.skipped ?? 0],
              ['Protected sources', snapshot?.protectedSources ?? 0],
            ].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
            <span className={diagnosticCount ? 'npc-library-warning' : 'npc-library-muted'}>{diagnosticCount} diagnostic{diagnosticCount === 1 ? '' : 's'}{diagnosticCount > 0 ? ' · Check the info icons' : ''}</span>
            {generalIssues.length > 0 && <details className="npc-library-general-issues"><summary>ⓘ File and library issues ({generalIssues.length})</summary>
              <ul>{generalIssues.map((issue, index) => <li key={index}>{issue}</li>)}</ul></details>}
          </section>
          {!targetNodeId && <p>Add a Storybook node to import characters.</p>}
          {(status || importStatus) && <div className="npc-library-status" role="status">{status && <p>{status}</p>}{importStatus && <p>{importStatus}</p>}</div>}
          <details className="npc-library-roots"><summary>Library folders</summary><dl>
            <div><dt>Built-in</dt><dd>{snapshot?.roots.bundled ?? 'Loading…'}</dd></div>
            <div><dt>User</dt><dd>{snapshot?.roots.user ?? 'Loading…'}</dd></div>
          </dl></details>
        </aside>
      </section>
      {showUnlock && <UnlockCharactersDialog onClose={() => setShowUnlock(false)} />}
    </div>
  );
}

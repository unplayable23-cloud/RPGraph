import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Lorebook, LoreEntry } from '../../lorebook/lorebookTypes';
import { normalizeLorebook } from '../../lorebook/model';
import type { WorkflowNode } from '../../types';
import {
  applyLorebookScopeChange,
  buildLorebookCatalog,
  type LorebookScope,
  type SavedLorebookFileInfo,
} from './lorebookLibrary';
import { lorebookInjectionSettings, type LorebookInjectionSettings } from './model';

export type LorebookEditorActions = {
  loadLorebookText: (fileName: string) => Promise<string | null>;
  saveLorebookText: (fileName: string, text: string) => Promise<string | null>;
  listLorebookFiles?: () => Promise<SavedLorebookFileInfo[]>;
  deleteLorebookFile?: (fileName: string) => Promise<string | null>;
  setLorebookFileNames: (nodeId: string, fileNames: string[]) => void;
  setLorebookGlobalFileNames: (nodeId: string, fileNames: string[]) => void;
  setLorebookInjectionSettings: (nodeId: string, settings: LorebookInjectionSettings) => void;
  importLorebookFile: () => Promise<string | null>;
  importLorebookFileGlobal: (nodeId: string) => Promise<string | null>;
  exportLorebookFile: (fileName: string) => Promise<string | null>;
};

const EMPTY_STRING_LIST: string[] = [];

export function LorebookEditorView({
  node,
  actions,
  onDirtyChange,
  pendingLeaveLabel,
  onCancelLeave,
  onConfirmLeave,
}: {
  node: WorkflowNode;
  actions: LorebookEditorActions;
  onDirtyChange?: (dirty: boolean) => void;
  pendingLeaveLabel?: string | null;
  onCancelLeave?: () => void;
  onConfirmLeave?: () => void;
}) {
  const { loadLorebookText, listLorebookFiles } = actions;

  const fileNames = useMemo(
    () => (Array.isArray(node.data.lorebookFileNames) ? node.data.lorebookFileNames : EMPTY_STRING_LIST),
    [node.data.lorebookFileNames],
  );
  const globalFileNames = useMemo(() => {
    const raw = Array.isArray(node.data.lorebookGlobalFileNames)
      ? node.data.lorebookGlobalFileNames
      : EMPTY_STRING_LIST;
    return raw.filter((name) => !fileNames.includes(name));
  }, [fileNames, node.data.lorebookGlobalFileNames]);

  const [savedFiles, setSavedFiles] = useState<SavedLorebookFileInfo[]>([]);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null);
  const [deletingFile, setDeletingFile] = useState(false);

  const [selectedFile, setSelectedFile] = useState<string | null>(
    fileNames[0] ?? globalFileNames[0] ?? null,
  );
  const [loadedBook, setLoadedBook] = useState<{ fileName: string; book: Lorebook } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingFileSwitch, setPendingFileSwitch] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [selectedEntryIndex, setSelectedEntryIndex] = useState<number | null>(null);
  const injection = lorebookInjectionSettings(node.data.lorebookInjectionSettings);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => {
    onDirtyChange?.(false);
  }, [onDirtyChange]);

  const book = selectedFile && loadedBook?.fileName === selectedFile ? loadedBook.book : null;
  const setBook = useCallback(
    (updater: Lorebook | null | ((current: Lorebook | null) => Lorebook | null)) => {
      if (!selectedFile) {
        setLoadedBook(null);
        return;
      }
      setLoadedBook((current) => {
        const currentBook = current?.fileName === selectedFile ? current.book : null;
        const nextBook = typeof updater === 'function' ? updater(currentBook) : updater;
        return nextBook ? { fileName: selectedFile, book: nextBook } : null;
      });
    },
    [selectedFile],
  );

  const refreshLibrary = useCallback(async () => {
    if (!listLorebookFiles) {
      setLibraryLoaded(false);
      return;
    }
    setLoadingLibrary(true);
    try {
      const files = await listLorebookFiles();
      setSavedFiles(Array.isArray(files) ? files : []);
      setLibraryLoaded(true);
      setSelectedFile((current) => current ?? files[0]?.fileName ?? null);
    } catch (error) {
      setStatus(`Unable to list lorebook files: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingLibrary(false);
    }
  }, [listLorebookFiles]);

  useEffect(() => {
    if (!listLorebookFiles) return;
    let disposed = false;
    void listLorebookFiles()
      .then((files) => {
        if (disposed) return;
        const safeFiles = Array.isArray(files) ? files : [];
        setSavedFiles(safeFiles);
        setLibraryLoaded(true);
        setSelectedFile((current) => current ?? safeFiles[0]?.fileName ?? null);
      })
      .catch((error) => {
        if (disposed) return;
        setStatus(`Unable to list lorebook files: ${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      disposed = true;
    };
  }, [listLorebookFiles]);

  useEffect(() => {
    if (!selectedFile) return;
    let disposed = false;
    void loadLorebookText(selectedFile).then((text) => {
      if (disposed) return;
      if (text === null) {
        setLoadedBook(null);
        setSelectedEntryIndex(null);
        setStatus('Unable to load the lorebook file.');
        return;
      }
      try {
        const parsed = normalizeLorebook(JSON.parse(text));
        setLoadedBook({ fileName: selectedFile, book: parsed });
        setSelectedEntryIndex((prev) =>
          prev !== null && prev < parsed.entries.length
            ? prev
            : parsed.entries.length > 0
              ? 0
              : null,
        );
        setStatus(`Loaded ${selectedFile} (${parsed.entries.length} entries)`);
      } catch {
        setLoadedBook(null);
        setSelectedEntryIndex(null);
        setStatus('The lorebook file is not valid JSON.');
      }
    });
    return () => {
      disposed = true;
    };
  }, [loadLorebookText, selectedFile]);

  const catalogItems = useMemo(
    () =>
      buildLorebookCatalog({
        savedFiles,
        storyFileNames: fileNames,
        globalFileNames,
        searchQuery: fileSearch,
      }),
    [fileNames, fileSearch, globalFileNames, savedFiles],
  );

  const activeCount = fileNames.length + globalFileNames.length;
  const totalSavedCount = libraryLoaded ? savedFiles.length : catalogItems.length;

  const selectedScope: LorebookScope | null = selectedFile
    ? fileNames.includes(selectedFile)
      ? 'story'
      : globalFileNames.includes(selectedFile)
        ? 'global'
        : 'off'
    : null;

  const setFileScope = (fileName: string, targetScope: LorebookScope) => {
    const { nextStoryFileNames, nextGlobalFileNames } = applyLorebookScopeChange({
      fileName,
      targetScope,
      storyFileNames: fileNames,
      globalFileNames,
    });
    actions.setLorebookFileNames(node.id, nextStoryFileNames);
    actions.setLorebookGlobalFileNames(node.id, nextGlobalFileNames);
    setStatus(
      targetScope === 'story'
        ? `Activated "${fileName}" for this story`
        : targetScope === 'global'
          ? `Activated "${fileName}" globally (all stories)`
          : `Deactivated "${fileName}" (file kept in library)`,
    );
  };

  const toggleScopePill = (fileName: string, currentScope: LorebookScope, pillScope: 'story' | 'global') => {
    const nextScope: LorebookScope = currentScope === pillScope ? 'off' : pillScope;
    setFileScope(fileName, nextScope);
  };

  const confirmDeleteFromDisk = async () => {
    if (!confirmDeleteFile || !actions.deleteLorebookFile) return;
    const targetFile = confirmDeleteFile;
    setDeletingFile(true);
    try {
      const error = await actions.deleteLorebookFile(targetFile);
      if (error) {
        setStatus(error);
        return;
      }
      const { nextStoryFileNames, nextGlobalFileNames } = applyLorebookScopeChange({
        fileName: targetFile,
        targetScope: 'off',
        storyFileNames: fileNames,
        globalFileNames,
      });
      actions.setLorebookFileNames(node.id, nextStoryFileNames);
      actions.setLorebookGlobalFileNames(node.id, nextGlobalFileNames);
      setConfirmDeleteFile(null);
      const nextSaved = savedFiles.filter((file) => file.fileName !== targetFile);
      setSavedFiles(nextSaved);
      if (selectedFile === targetFile) {
        setDirty(false);
        setPendingFileSwitch(null);
        setSelectedFile(
          nextStoryFileNames[0] ?? nextGlobalFileNames[0] ?? nextSaved[0]?.fileName ?? null,
        );
        setSelectedEntryIndex(null);
      }
      setStatus(`Deleted "${targetFile}" from disk`);
      await refreshLibrary();
    } finally {
      setDeletingFile(false);
    }
  };

  const save = async (): Promise<boolean> => {
    if (!selectedFile || !book) {
      return false;
    }
    setStatus('Saving ...');
    try {
      const text = JSON.stringify(book, null, 2);
      const error = await actions.saveLorebookText(selectedFile, text);
      if (error) {
        setStatus(error);
        return false;
      }
      setDirty(false);
      setStatus(`Saved ${selectedFile}`);
      return true;
    } catch (saveError) {
      setStatus(`Save failed: ${saveError instanceof Error ? saveError.message : String(saveError)}`);
      return false;
    }
  };

  const requestSelectFile = (nextFileName: string) => {
    if (nextFileName === selectedFile) return;
    if (dirty) {
      setPendingFileSwitch(nextFileName);
      return;
    }
    setPendingFileSwitch(null);
    setSelectedFile(nextFileName);
    setSelectedEntryIndex(null);
  };

  const handleUnsavedSaveAndContinue = async () => {
    const ok = await save();
    if (!ok) return;
    if (pendingFileSwitch) {
      const target = pendingFileSwitch;
      setPendingFileSwitch(null);
      setSelectedFile(target);
      setSelectedEntryIndex(null);
      return;
    }
    if (pendingLeaveLabel) {
      onConfirmLeave?.();
    }
  };

  const handleUnsavedDiscard = () => {
    setDirty(false);
    if (pendingFileSwitch) {
      const target = pendingFileSwitch;
      setPendingFileSwitch(null);
      setSelectedFile(target);
      setSelectedEntryIndex(null);
      return;
    }
    if (pendingLeaveLabel) {
      onConfirmLeave?.();
    }
  };

  const handleUnsavedCancel = () => {
    setPendingFileSwitch(null);
    if (pendingLeaveLabel) {
      onCancelLeave?.();
    }
  };

  const importBook = async () => {
    const fileName = await actions.importLorebookFile();
    if (fileName) {
      const { nextStoryFileNames, nextGlobalFileNames } = applyLorebookScopeChange({
        fileName,
        targetScope: 'story',
        storyFileNames: fileNames,
        globalFileNames,
      });
      actions.setLorebookFileNames(node.id, nextStoryFileNames);
      actions.setLorebookGlobalFileNames(node.id, nextGlobalFileNames);
      if (!dirty) {
        setSelectedFile(fileName);
        setSelectedEntryIndex(null);
      }
      await refreshLibrary();
      setStatus(
        dirty
          ? `Imported "${fileName}" as Story Lorebook (unsaved edits in "${selectedFile}" kept open)`
          : `Imported "${fileName}" as Story Lorebook`,
      );
    }
  };

  const importGlobalBook = async () => {
    const fileName = await actions.importLorebookFileGlobal(node.id);
    if (fileName) {
      if (!dirty) {
        setSelectedFile(fileName);
        setSelectedEntryIndex(null);
      }
      await refreshLibrary();
      setStatus(
        dirty
          ? `Imported "${fileName}" as Global Lorebook (unsaved edits in "${selectedFile}" kept open)`
          : `Imported "${fileName}" as Global Lorebook`,
      );
    }
  };

  const exportBook = async () => {
    if (!selectedFile || !book) {
      return;
    }
    const error = await actions.exportLorebookFile(selectedFile);
    if (error) {
      setStatus(error);
    }
  };

  const updateEntry = (index: number, patch: Partial<LoreEntry>) => {
    setBook((current) => {
      if (!current) return current;
      const entries = current.entries.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry,
      );
      return { ...current, entries };
    });
    setDirty(true);
  };

  const addEntry = () => {
    if (!book) return;
    const newEntry: LoreEntry = {
      id: `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sourceUid: null,
      sourceUidRawType: 'string',
      title: 'New Entry',
      keys: ['keyword'],
      secondaryKeys: [],
      secondaryLogic: 'and_any',
      content: '',
      order: 100,
      position: 'before-context',
      positionRaw: 0,
      disabled: false,
      constant: false,
      probability: 100,
      useProbability: false,
      depth: 4,
      group: '',
      groupOverride: false,
      groupWeight: 100,
      scanDepth: null,
      caseSensitive: null,
      matchWholeWords: null,
      useGroupScoring: null,
      role: 0,
      excludeRecursion: false,
      preventRecursion: false,
      delayUntilRecursion: 0,
      ignoreBudget: false,
      outletName: '',
      characterFilter: null,
      preserved: {},
    };
    const nextEntries = [newEntry, ...book.entries];
    setBook({ ...book, entries: nextEntries });
    setDirty(true);
    setSelectedEntryIndex(0);
    setStatus('Added new entry');
  };

  const deleteEntry = (index: number) => {
    if (!book) return;
    const nextEntries = book.entries.filter((_, i) => i !== index);
    setBook({ ...book, entries: nextEntries });
    setDirty(true);
    setSelectedEntryIndex(nextEntries.length > 0 ? Math.min(index, nextEntries.length - 1) : null);
    setStatus('Deleted entry');
  };

  const duplicateEntry = (index: number) => {
    if (!book || !book.entries[index]) return;
    const target = book.entries[index];
    const clone: LoreEntry = {
      ...target,
      id: `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sourceUid: null,
      title: `${target.title || 'Entry'} (Copy)`,
      preserved: { ...target.preserved },
    };
    const nextEntries = [
      ...book.entries.slice(0, index + 1),
      clone,
      ...book.entries.slice(index + 1),
    ];
    setBook({ ...book, entries: nextEntries });
    setDirty(true);
    setSelectedEntryIndex(index + 1);
    setStatus(`Duplicated entry "${target.title || target.id}"`);
  };

  const filteredEntries = book
    ? book.entries
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => {
          if (!search.trim()) return true;
          const needle = search.trim().toLocaleLowerCase();
          return (
            entry.title.toLocaleLowerCase().includes(needle) ||
            entry.keys.some((key) => key.toLocaleLowerCase().includes(needle)) ||
            entry.content.toLocaleLowerCase().includes(needle) ||
            (entry.sourceUid ?? '').toString().includes(needle)
          );
        })
    : [];

  const selectedEntry =
    selectedEntryIndex !== null && book && book.entries[selectedEntryIndex]
      ? book.entries[selectedEntryIndex]
      : null;

  return (
    <div className="lorebook-editor">
      <div className="lorebook-editor-files">
        <div className="lorebook-library-header">
          <div className="lorebook-library-title-group">
            <span className="node-field-label">LOREBOOK LIBRARY</span>
            <span className="lorebook-library-count">
              {activeCount} active · {totalSavedCount} saved
            </span>
          </div>
          {listLorebookFiles && (
            <button
              type="button"
              className="lorebook-icon-button"
              onClick={() => void refreshLibrary()}
              disabled={loadingLibrary}
              title="Refresh saved lorebooks"
              aria-label="Refresh saved lorebooks"
            >
              {loadingLibrary ? '…' : '↻'}
            </button>
          )}
        </div>

        <input
          type="text"
          className="lorebook-search"
          placeholder="Filter saved lorebooks ..."
          value={fileSearch}
          onChange={(event) => setFileSearch(event.currentTarget.value)}
        />

        {confirmDeleteFile && (
          <div className="lorebook-delete-confirm" role="alert">
            <p>
              Delete <strong>{confirmDeleteFile}</strong> from disk? This cannot be undone.
            </p>
            <div className="lorebook-delete-confirm-actions">
              <button
                type="button"
                className="lorebook-button compact"
                onClick={() => setConfirmDeleteFile(null)}
                disabled={deletingFile}
              >
                Cancel
              </button>
              <button
                type="button"
                className="lorebook-button compact danger"
                onClick={() => void confirmDeleteFromDisk()}
                disabled={deletingFile}
              >
                {deletingFile ? 'Deleting…' : 'Delete File'}
              </button>
            </div>
          </div>
        )}

        <div className="lorebook-library-list nowheel">
          {catalogItems.length === 0 ? (
            <span className="run-note lorebook-empty-note">
              {fileSearch.trim()
                ? `No lorebooks match "${fileSearch}".`
                : 'No lorebook files saved yet. Import a SillyTavern World Info JSON below.'}
            </span>
          ) : (
            catalogItems.map((item) => {
              const isSelected = selectedFile === item.fileName;
              const isMissing = libraryLoaded && item.missing;
              const showFileSubtitle =
                item.displayName.toLocaleLowerCase() !== item.fileName.toLocaleLowerCase();
              return (
                <div
                  className={`lorebook-library-row scope-${item.scope}${isSelected ? ' selected' : ''}`}
                  key={item.fileName}
                >
                  <button
                    type="button"
                    className="lorebook-library-select"
                    onClick={() => requestSelectFile(item.fileName)}
                    title={item.fileName}
                  >
                    <span className="lorebook-library-name">{item.displayName}</span>
                    {showFileSubtitle && (
                      <span className="lorebook-library-filename">{item.fileName}</span>
                    )}
                    {isMissing && (
                      <span className="lorebook-library-missing">Missing on disk</span>
                    )}
                  </button>
                  <div className="lorebook-library-controls">
                    <button
                      type="button"
                      className={`lorebook-scope-pill story${item.scope === 'story' ? ' active' : ''}`}
                      aria-pressed={item.scope === 'story'}
                      onClick={() => toggleScopePill(item.fileName, item.scope, 'story')}
                      title={
                        item.scope === 'story'
                          ? 'Active for this story — click to turn off'
                          : 'Activate for this story'
                      }
                    >
                      Story
                    </button>
                    <button
                      type="button"
                      className={`lorebook-scope-pill global${item.scope === 'global' ? ' active' : ''}`}
                      aria-pressed={item.scope === 'global'}
                      onClick={() => toggleScopePill(item.fileName, item.scope, 'global')}
                      title={
                        item.scope === 'global'
                          ? 'Active globally across all stories — click to turn off'
                          : 'Activate globally across all stories'
                      }
                    >
                      Global
                    </button>
                    {isMissing ? (
                      <button
                        type="button"
                        className="lorebook-file-delete"
                        onClick={() => setFileScope(item.fileName, 'off')}
                        title="Remove missing reference"
                        aria-label={`Remove missing reference ${item.fileName}`}
                      >
                        ×
                      </button>
                    ) : actions.deleteLorebookFile ? (
                      <button
                        type="button"
                        className="lorebook-file-delete"
                        onClick={() => setConfirmDeleteFile(item.fileName)}
                        title="Delete lorebook file from disk"
                        aria-label={`Delete ${item.fileName} from disk`}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 6h18" />
                          <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="lorebook-library-actions">
          <button type="button" className="lorebook-button" onClick={() => void importBook()}>
            + Import Lorebook (Story)
          </button>
          <button
            type="button"
            className="lorebook-button"
            onClick={() => void importGlobalBook()}
          >
            + Import as Global
          </button>
          <button
            type="button"
            className="lorebook-button"
            onClick={() => void exportBook()}
            disabled={!selectedFile || !book}
          >
            Export ST World Info
          </button>
        </div>

        <div className="lorebook-editor-settings">
          <span className="node-field-label">INJECTION SETTINGS</span>
          <label className="node-toggle">
            <input
              type="checkbox"
              checked={injection.includeBeforeContext}
              onChange={(event) =>
                actions.setLorebookInjectionSettings(node.id, {
                  ...injection,
                  includeBeforeContext: event.currentTarget.checked,
                })
              }
            />
            Include before-context block
          </label>
          <label className="node-toggle">
            <input
              type="checkbox"
              checked={injection.includeAfterContext}
              onChange={(event) =>
                actions.setLorebookInjectionSettings(node.id, {
                  ...injection,
                  includeAfterContext: event.currentTarget.checked,
                })
              }
            />
            Include after-context block
          </label>
          <label className="node-field-label">
            Section label
            <input
              type="text"
              value={injection.sectionLabel}
              onChange={(event) =>
                actions.setLorebookInjectionSettings(node.id, {
                  ...injection,
                  sectionLabel: event.currentTarget.value,
                })
              }
            />
          </label>
        </div>
      </div>

      <div className="lorebook-editor-entries">
        <div className="lorebook-entries-header">
          <span className="node-field-label">
            ENTRIES ({book ? `${filteredEntries.length}/${book.entries.length}` : 0})
          </span>
          {book && (
            <button
              type="button"
              className="lorebook-button compact"
              onClick={addEntry}
            >
              + Add Entry
            </button>
          )}
        </div>
        <input
          type="text"
          className="lorebook-search"
          placeholder="Search keyword, title, content, UID ..."
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          disabled={!book}
        />
        <div className="lorebook-entry-list nowheel">
          {!book ? (
            <span className="run-note lorebook-empty-note">
              Select a lorebook on the left to browse and edit entries.
            </span>
          ) : filteredEntries.length === 0 ? (
            <span className="run-note lorebook-empty-note">
              No entries match &ldquo;{search}&rdquo;.
            </span>
          ) : (
            filteredEntries.map(({ entry, index }) => (
              <button
                type="button"
                key={entry.id}
                className={`lorebook-entry-item${selectedEntryIndex === index ? ' selected' : ''}${entry.disabled ? ' disabled' : ''}`}
                onClick={() => setSelectedEntryIndex(index)}
              >
                <div className="lorebook-entry-header-line">
                  <span className="lorebook-entry-title">
                    {entry.title || (entry.sourceUid ? `UID ${entry.sourceUid}` : 'Untitled')}
                  </span>
                  <span className="lorebook-entry-pos">
                    {entry.position === 'before-context'
                      ? 'before'
                      : entry.position === 'after-context'
                        ? 'after'
                        : entry.position}
                  </span>
                </div>
                {entry.keys.length > 0 && (
                  <div className="lorebook-entry-keys-row">
                    {entry.keys.slice(0, 4).map((key) => (
                      <span className="lorebook-key-tag" key={key}>
                        {key}
                      </span>
                    ))}
                    {entry.keys.length > 4 && (
                      <span className="run-note" style={{ fontSize: '10px' }}>
                        +{entry.keys.length - 4}
                      </span>
                    )}
                  </div>
                )}
                {entry.content && (
                  <p className="lorebook-entry-snippet">{entry.content}</p>
                )}
              </button>
            ))
          )}
        </div>
      </div>

      <div className="lorebook-editor-entry">
        {selectedEntry ? (
          <>
            <div className="lorebook-entry-top-bar">
              <div className="lorebook-entry-top-heading">
                <h3>
                  {selectedEntry.title || (selectedEntry.sourceUid ? `UID ${selectedEntry.sourceUid}` : 'Untitled Entry')}
                </h3>
                <span className="run-note">
                  ID: {selectedEntry.id} {selectedEntry.sourceUid ? `· Source UID: ${selectedEntry.sourceUid}` : ''}
                </span>
              </div>
              <div className="lorebook-entry-top-actions">
                <button
                  type="button"
                  className="lorebook-button compact"
                  onClick={() => duplicateEntry(selectedEntryIndex!)}
                  title="Duplicate this entry"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  className="lorebook-button compact danger"
                  onClick={() => deleteEntry(selectedEntryIndex!)}
                  title="Delete this entry"
                >
                  Delete
                </button>
              </div>
            </div>

            <label className="node-field-label">
              Title / Comment
              <input
                type="text"
                value={selectedEntry.title}
                onChange={(event) =>
                  updateEntry(selectedEntryIndex!, { title: event.currentTarget.value })
                }
                placeholder="Entry title or description"
              />
            </label>

            <label className="node-field-label">
              Activation Keys (comma-separated primary keywords)
              <input
                type="text"
                value={selectedEntry.keys.join(', ')}
                onChange={(event) =>
                  updateEntry(selectedEntryIndex!, {
                    keys: event.currentTarget.value
                      .split(',')
                      .map((key) => key.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="e.g. sigma, rizz, mewing"
              />
            </label>

            <label className="node-field-label">
              Secondary Keys (comma-separated, optional)
              <input
                type="text"
                value={selectedEntry.secondaryKeys.join(', ')}
                onChange={(event) =>
                  updateEntry(selectedEntryIndex!, {
                    secondaryKeys: event.currentTarget.value
                      .split(',')
                      .map((key) => key.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="optional secondary filter keys"
              />
            </label>

            <label className="node-field-label lorebook-content-field">
              Content
              <textarea
                className="nowheel"
                rows={9}
                value={selectedEntry.content}
                onChange={(event) =>
                  updateEntry(selectedEntryIndex!, { content: event.currentTarget.value })
                }
                placeholder="Entry narrative or world info content injected when activated..."
              />
            </label>

            <div className="lorebook-entry-fields">
              <label className="node-field-label">
                Insertion Order
                <input
                  type="number"
                  value={selectedEntry.order}
                  onChange={(event) =>
                    updateEntry(selectedEntryIndex!, { order: Number(event.currentTarget.value) })
                  }
                />
              </label>
              <label className="node-field-label">
                Position
                <select
                  value={selectedEntry.position}
                  onChange={(event) =>
                    updateEntry(selectedEntryIndex!, {
                      position: event.currentTarget.value as typeof selectedEntry.position,
                    })
                  }
                >
                  <option value="before-context">before-context (ST 0)</option>
                  <option value="after-context">after-context (ST 1)</option>
                  <option value="at-depth">at-depth (ST 4, deferred)</option>
                  <option value="unsupported">unsupported (ST 2/3/5/6/7)</option>
                </select>
              </label>
              <label className="node-toggle lorebook-field-toggle">
                <input
                  type="checkbox"
                  checked={selectedEntry.disabled}
                  onChange={(event) =>
                    updateEntry(selectedEntryIndex!, { disabled: event.currentTarget.checked })
                  }
                />
                Disabled
              </label>
              <label className="node-toggle lorebook-field-toggle">
                <input
                  type="checkbox"
                  checked={selectedEntry.constant}
                  onChange={(event) =>
                    updateEntry(selectedEntryIndex!, { constant: event.currentTarget.checked })
                  }
                />
                Constant (Always Active)
              </label>
            </div>

            {Object.keys(selectedEntry.preserved).length > 0 && (
              <details className="lorebook-inspection-details" style={{ marginTop: 8 }}>
                <summary>Preserved original fields ({Object.keys(selectedEntry.preserved).length})</summary>
                <pre className="nowheel">{JSON.stringify(selectedEntry.preserved, null, 2)}</pre>
              </details>
            )}
          </>
        ) : (
          <div className="lorebook-entry-empty">
            <p>Select an entry from the list to view and edit its details.</p>
          </div>
        )}
      </div>

      {(pendingFileSwitch || pendingLeaveLabel) && dirty && (
        <div className="lorebook-unsaved-banner" role="alert">
          <span>
            You have unsaved edits in <strong>{selectedFile}</strong>.{' '}
            {pendingFileSwitch
              ? `Save before switching to "${pendingFileSwitch}"?`
              : `Save before ${pendingLeaveLabel}?`}
          </span>
          <div className="lorebook-unsaved-banner-actions">
            <button
              type="button"
              className="lorebook-button compact primary"
              onClick={() => void handleUnsavedSaveAndContinue()}
            >
              {pendingFileSwitch ? 'Save & Switch' : 'Save & Continue'}
            </button>
            <button
              type="button"
              className="lorebook-button compact danger"
              onClick={handleUnsavedDiscard}
            >
              Discard
            </button>
            <button
              type="button"
              className="lorebook-button compact"
              onClick={handleUnsavedCancel}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="node-actions lorebook-editor-actions">
        <div className="lorebook-status-bar">
          {selectedFile && selectedScope && (
            <span className={`lorebook-scope-badge scope-${selectedScope}`}>
              {selectedScope === 'story'
                ? 'Story'
                : selectedScope === 'global'
                  ? 'Global'
                  : 'Off'}
            </span>
          )}
          {dirty && <span className="lorebook-dirty-pill">Unsaved</span>}
          <span className="run-note" title={status}>
            {status}
          </span>
        </div>
        <button
          type="button"
          className="lorebook-button primary"
          onClick={() => void save()}
          disabled={!book}
        >
          {dirty ? 'Save Lorebook File *' : 'Save Lorebook File'}
        </button>
      </div>
    </div>
  );
}

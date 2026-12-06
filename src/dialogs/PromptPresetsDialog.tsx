import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { ConnectionPreset } from '../types';
import {
  composePromptFromPreset,
  createEmptyPreset,
  createNativeBlock,
  createNativeRegexScript,
  duplicatePreset,
  estimatePresetTokens,
  formatEstimatedTokens,
  isReadOnlyMarker,
  seedPresetFromWorkflowSlot,
  type PromptBlock,
  type PromptBlockMarker,
  type PromptBlockRole,
  type PromptPreset,
  type PromptPresetSamplers,
  type PromptRegexScript,
} from '../prompts/promptPresets';
import {
  applyDisplayRegexScripts,
  applyPromptRegexScripts,
  compileStRegex,
} from '../prompts/regexEngine';
import {
  exportSillyTavernPreset,
  importSillyTavernPreset,
  type SillyTavernImportReport,
} from '../prompts/sillyTavern';
import { copyTextToClipboard, readTextFromClipboard } from '../utils/clipboard';

export interface WorkflowNormalRpSlot {
  title: string;
  before: string;
  after: string;
}

export interface PromptPresetsDialogProps {
  presets: PromptPreset[];
  setPresets: Dispatch<SetStateAction<PromptPreset[]>>;
  activePresetId: string | undefined;
  setActivePresetId: Dispatch<SetStateAction<string | undefined>>;
  workflowNormalSlot?: WorkflowNormalRpSlot;
  activeConnection?: ConnectionPreset;
  tokenBytesPerToken: number;
  onClose: () => void;
}

const MARKER_HINTS: Record<PromptBlockMarker, string> = {
  'chat-history': 'Splits Before / After around RPGraph chat & graph context',
  'chat-examples': 'Graph-managed marker (not duplicated by preset)',
  'lorebook-after': 'Graph-managed marker (not duplicated by preset)',
  'post-history-instructions': 'Always composed into After slot (editable)',
};

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseOptionalPositiveInt(raw: string): number | undefined {
  const parsed = parseOptionalNumber(raw);
  if (parsed === undefined || parsed <= 0) return undefined;
  return Math.trunc(parsed);
}

function parseOptionalDepth(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.trunc(parsed);
}

function countActiveSamplers(samplers?: PromptPresetSamplers): number {
  if (!samplers) return 0;
  return Object.values(samplers).filter((v) => v !== undefined).length;
}

function sanitizeFilename(name: string): string {
  const clean = Array.from(name, (ch) =>
    ch.charCodeAt(0) < 32 || /[<>:"/\\|?*]/.test(ch) ? '_' : ch,
  )
    .join('')
    .trim();
  return clean || 'prompt-preset';
}

function regexModeLabels(script: PromptRegexScript): string[] {
  const labels: string[] = [];
  if (script.promptOnly) labels.push('Prompt');
  if (script.markdownOnly) labels.push('Display');
  if (!script.promptOnly && !script.markdownOnly) labels.push('Prompt + Display');
  return labels;
}

function regexPlacementLabel(placement: number[]): string {
  const hasUser = placement.includes(1);
  const hasAi = placement.includes(2);
  if (hasUser && hasAi) return 'User + AI';
  if (hasUser) return 'User';
  if (hasAi) return 'AI';
  return 'Other';
}

function regexDepthLabel(script: PromptRegexScript): string | null {
  if (script.minDepth !== null && script.maxDepth !== null) {
    return `depth ${script.minDepth}–${script.maxDepth}`;
  }
  if (script.minDepth !== null) {
    return `depth ≥ ${script.minDepth}`;
  }
  if (script.maxDepth !== null) {
    return `depth ≤ ${script.maxDepth}`;
  }
  return null;
}

export function PromptPresetsDialog({
  presets,
  setPresets,
  activePresetId,
  setActivePresetId,
  workflowNormalSlot,
  activeConnection,
  tokenBytesPerToken,
  onClose,
}: PromptPresetsDialogProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const [activeTab, setActiveTab] = useState<'blocks' | 'regex'>('blocks');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [selectedRegexId, setSelectedRegexId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmingDeletePreset, setConfirmingDeletePreset] = useState(false);
  const [confirmingDeleteBlockId, setConfirmingDeleteBlockId] = useState<string | null>(null);
  const [confirmingDeleteRegexId, setConfirmingDeleteRegexId] = useState<string | null>(null);
  const [samplersOpen, setSamplersOpen] = useState(false);
  const [showComposedPreview, setShowComposedPreview] = useState(false);
  const [regexTestInput, setRegexTestInput] = useState('');
  const [importReport, setImportReport] = useState<SillyTavernImportReport | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Reset mobile scroll position to top when entering block or regex editor view.
  useEffect(() => {
    if ((selectedBlockId || selectedRegexId) && bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [selectedBlockId, selectedRegexId]);

  // Close on Escape.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activePreset = useMemo(
    () => presets.find((entry) => entry.id === activePresetId),
    [presets, activePresetId],
  );

  const regexScripts = useMemo(
    () => activePreset?.regexScripts ?? [],
    [activePreset],
  );

  const tokenEstimate = useMemo(
    () => (activePreset ? estimatePresetTokens(activePreset, tokenBytesPerToken) : null),
    [activePreset, tokenBytesPerToken],
  );

  const selectedBlock = useMemo(() => {
    if (!activePreset || !selectedBlockId || activeTab !== 'blocks') return undefined;
    return activePreset.blocks.find((block) => block.id === selectedBlockId);
  }, [activePreset, selectedBlockId, activeTab]);

  const selectedRegex = useMemo(() => {
    if (!activePreset || !selectedRegexId || activeTab !== 'regex') return undefined;
    return regexScripts.find((script) => script.id === selectedRegexId);
  }, [activePreset, selectedRegexId, activeTab, regexScripts]);

  const selectedRegexCompile = useMemo(
    () =>
      selectedRegex
        ? compileStRegex(selectedRegex.findRegex, {
            substituteRegex: selectedRegex.substituteRegex,
          })
        : null,
    [selectedRegex],
  );

  const selectedRegexTestOutput = useMemo(() => {
    if (!selectedRegex || !regexTestInput) return '';
    const testPlacement: 1 | 2 = selectedRegex.placement.includes(2) ? 2 : 1;
    const testDepth = selectedRegex.minDepth ?? 0;
    const activeCopy: PromptRegexScript = { ...selectedRegex, disabled: false };
    if (selectedRegex.promptOnly && !selectedRegex.markdownOnly) {
      return applyPromptRegexScripts(regexTestInput, [activeCopy], {
        placement: testPlacement,
        depth: testDepth,
      });
    }
    return applyDisplayRegexScripts(regexTestInput, [activeCopy], {
      placement: testPlacement,
      depth: testDepth,
    });
  }, [selectedRegex, regexTestInput]);

  const composedPreview = useMemo(() => {
    if (!activePreset || !showComposedPreview) return null;
    return composePromptFromPreset(activePreset);
  }, [activePreset, showComposedPreview]);

  const notify = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
  };

  const notifyError = (msg: string) => {
    setStatusMessage(null);
    setErrorMessage(msg);
  };

  const updateActivePreset = (updater: (preset: PromptPreset) => PromptPreset) => {
    if (!activePreset) return;
    const targetId = activePreset.id;
    setPresets((current) =>
      current.map((entry) =>
        entry.id === targetId
          ? { ...updater(entry), updatedAt: new Date().toISOString() }
          : entry,
      ),
    );
  };

  const handleSelectPreset = (nextId: string) => {
    setRenaming(false);
    setConfirmingDeletePreset(false);
    setConfirmingDeleteBlockId(null);
    setConfirmingDeleteRegexId(null);
    setSelectedBlockId(null);
    setSelectedRegexId(null);
    setStatusMessage(null);
    setErrorMessage(null);
    setActivePresetId(nextId || undefined);
  };

  const handleSwitchTab = (tab: 'blocks' | 'regex') => {
    setActiveTab(tab);
    setSelectedBlockId(null);
    setSelectedRegexId(null);
    setConfirmingDeleteBlockId(null);
    setConfirmingDeleteRegexId(null);
  };

  const handleCreateNewPreset = () => {
    const created = createEmptyPreset(`Prompt Preset ${presets.length + 1}`);
    setPresets((current) => [...current, created]);
    setActivePresetId(created.id);
    setActiveTab('blocks');
    setSelectedBlockId(created.blocks[0]?.id ?? null);
    setSelectedRegexId(null);
    setImportReport(null);
    notify(`Created "${created.name}".`);
  };

  const handleSeedFromWorkflow = () => {
    if (!workflowNormalSlot) return;
    const seeded = seedPresetFromWorkflowSlot({
      name: `Workflow Normal RP${presets.length > 0 ? ` (${presets.length + 1})` : ''}`,
      slotTitle: workflowNormalSlot.title,
      promptBefore: workflowNormalSlot.before,
      promptAfter: workflowNormalSlot.after,
    });
    setPresets((current) => [...current, seeded]);
    setActivePresetId(seeded.id);
    setActiveTab('blocks');
    setSelectedBlockId(null);
    setSelectedRegexId(null);
    setImportReport(null);
    notify(`Seeded "${seeded.name}" from workflow channel 0.`);
  };

  const handleSaveConfirm = () => {
    if (!activePreset) return;
    updateActivePreset((preset) => ({ ...preset }));
    notify(`Saved "${activePreset.name}". Changes apply on the next turn.`);
  };

  const handleStartRename = () => {
    if (!activePreset) return;
    setRenameDraft(activePreset.name);
    setRenaming(true);
    setConfirmingDeletePreset(false);
  };

  const handleCommitRename = () => {
    if (!activePreset) return;
    const nextName = renameDraft.trim();
    if (!nextName) {
      notifyError('Preset name cannot be empty.');
      return;
    }
    updateActivePreset((preset) => ({ ...preset, name: nextName }));
    setRenaming(false);
    notify(`Renamed preset to "${nextName}".`);
  };

  const handleDuplicate = () => {
    if (!activePreset) return;
    const copy = duplicatePreset(activePreset);
    setPresets((current) => [...current, copy]);
    setActivePresetId(copy.id);
    setSelectedBlockId(null);
    setSelectedRegexId(null);
    notify(`Duplicated as "${copy.name}".`);
  };

  const handleDeletePreset = () => {
    if (!activePreset) return;
    const deletedId = activePreset.id;
    const deletedName = activePreset.name;
    const remaining = presets.filter((entry) => entry.id !== deletedId);
    setPresets(remaining);
    setActivePresetId(remaining[0]?.id);
    setSelectedBlockId(null);
    setSelectedRegexId(null);
    setConfirmingDeletePreset(false);
    setImportReport(null);
    notify(`Deleted "${deletedName}".`);
  };

  const handleToggleBlock = (blockId: string) => {
    updateActivePreset((preset) => ({
      ...preset,
      blocks: preset.blocks.map((block) =>
        block.id === blockId ? { ...block, enabled: !block.enabled } : block,
      ),
    }));
  };

  const handleMoveBlock = (blockId: string, direction: -1 | 1) => {
    updateActivePreset((preset) => {
      const index = preset.blocks.findIndex((block) => block.id === blockId);
      if (index === -1) return preset;
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= preset.blocks.length) return preset;
      const nextBlocks = [...preset.blocks];
      const [moved] = nextBlocks.splice(index, 1);
      nextBlocks.splice(targetIndex, 0, moved);
      return { ...preset, blocks: nextBlocks };
    });
  };

  const handleAddBlock = () => {
    if (!activePreset) return;
    const newBlock = createNativeBlock({
      name: `New Block ${activePreset.blocks.length + 1}`,
      text: '',
      role: 'system',
      enabled: true,
    });
    updateActivePreset((preset) => ({
      ...preset,
      blocks: [...preset.blocks, newBlock],
    }));
    setSelectedBlockId(newBlock.id);
    notify(`Added "${newBlock.name}".`);
  };

  const handleUpdateBlock = (blockId: string, patch: Partial<PromptBlock>) => {
    updateActivePreset((preset) => ({
      ...preset,
      blocks: preset.blocks.map((block) =>
        block.id === blockId ? { ...block, ...patch } : block,
      ),
    }));
  };

  const handleDeleteBlock = (blockId: string) => {
    if (!activePreset) return;
    const target = activePreset.blocks.find((block) => block.id === blockId);
    if (!target || target.marker) return;
    updateActivePreset((preset) => ({
      ...preset,
      blocks: preset.blocks.filter((block) => block.id !== blockId),
    }));
    if (selectedBlockId === blockId) {
      setSelectedBlockId(null);
    }
    setConfirmingDeleteBlockId(null);
    notify(`Deleted block "${target.name}".`);
  };

  // ---- Regex Script handlers ----
  const handleToggleRegex = (scriptId: string) => {
    updateActivePreset((preset) => ({
      ...preset,
      regexScripts: (preset.regexScripts ?? []).map((script) =>
        script.id === scriptId ? { ...script, disabled: !script.disabled } : script,
      ),
    }));
  };

  const handleMoveRegex = (scriptId: string, direction: -1 | 1) => {
    updateActivePreset((preset) => {
      const list = preset.regexScripts ?? [];
      const index = list.findIndex((script) => script.id === scriptId);
      if (index === -1) return preset;
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= list.length) return preset;
      const nextList = [...list];
      const [moved] = nextList.splice(index, 1);
      nextList.splice(targetIndex, 0, moved);
      return { ...preset, regexScripts: nextList };
    });
  };

  const handleAddRegex = () => {
    if (!activePreset) return;
    const nextScript = createNativeRegexScript({
      scriptName: `Regex Script ${regexScripts.length + 1}`,
      findRegex: '',
      replaceString: '',
      placement: [2],
      markdownOnly: true,
      promptOnly: false,
    });
    updateActivePreset((preset) => ({
      ...preset,
      regexScripts: [...(preset.regexScripts ?? []), nextScript],
    }));
    setSelectedRegexId(nextScript.id);
    notify(`Added regex "${nextScript.scriptName}".`);
  };

  const handleUpdateRegex = (scriptId: string, patch: Partial<PromptRegexScript>) => {
    updateActivePreset((preset) => ({
      ...preset,
      regexScripts: (preset.regexScripts ?? []).map((script) =>
        script.id === scriptId ? { ...script, ...patch } : script,
      ),
    }));
  };

  const handleToggleRegexPlacement = (script: PromptRegexScript, code: 1 | 2) => {
    const has = script.placement.includes(code);
    const next = has
      ? script.placement.filter((entry) => entry !== code)
      : [...script.placement, code];
    handleUpdateRegex(script.id, { placement: next });
  };

  const handleDeleteRegex = (scriptId: string) => {
    if (!activePreset) return;
    const target = regexScripts.find((script) => script.id === scriptId);
    if (!target) return;
    updateActivePreset((preset) => {
      const remaining = (preset.regexScripts ?? []).filter((script) => script.id !== scriptId);
      const updated = { ...preset };
      if (remaining.length > 0) {
        updated.regexScripts = remaining;
      } else {
        delete updated.regexScripts;
      }
      return updated;
    });
    if (selectedRegexId === scriptId) {
      setSelectedRegexId(null);
    }
    setConfirmingDeleteRegexId(null);
    notify(`Deleted regex "${target.scriptName}".`);
  };

  const handleUpdateSampler = (
    field: keyof PromptPresetSamplers,
    rawValue: string,
  ) => {
    const parsed =
      field === 'maxResponseTokens'
        ? parseOptionalPositiveInt(rawValue)
        : parseOptionalNumber(rawValue);
    updateActivePreset((preset) => {
      const next: PromptPresetSamplers = { ...(preset.samplers ?? {}) };
      if (parsed === undefined) {
        delete next[field];
      } else {
        next[field] = parsed;
      }
      const hasAny = Object.keys(next).length > 0;
      const updated: PromptPreset = { ...preset };
      if (hasAny) {
        updated.samplers = next;
      } else {
        delete updated.samplers;
      }
      return updated;
    });
  };

  const handleClearSamplers = () => {
    updateActivePreset((preset) => {
      const updated = { ...preset };
      delete updated.samplers;
      return updated;
    });
    notify('Cleared sampler overrides (using connection defaults).');
  };

  const processImportedJsonText = (rawText: string, fallbackName: string) => {
    try {
      const parsed: unknown = JSON.parse(rawText);
      const { preset: imported, report } = importSillyTavernPreset(parsed, fallbackName);
      setPresets((current) => [...current, imported]);
      setActivePresetId(imported.id);
      setSelectedBlockId(null);
      setSelectedRegexId(null);
      setImportReport(report);
      setErrorMessage(null);
      setStatusMessage(null);
    } catch (error) {
      notifyError(
        error instanceof Error
          ? `Import failed: ${error.message}`
          : 'Import failed: invalid SillyTavern preset JSON.',
      );
    }
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      processImportedJsonText(text, file.name);
    };
    reader.onerror = () => {
      notifyError('Could not read the selected preset file.');
    };
    reader.readAsText(file);
  };

  const handleImportFromClipboard = async () => {
    try {
      const text = await readTextFromClipboard();
      if (!text.trim()) {
        notifyError('Clipboard is empty.');
        return;
      }
      processImportedJsonText(text, 'Pasted SillyTavern Preset');
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Could not read clipboard.');
    }
  };

  const handleApplyImportedSamplers = () => {
    if (!activePreset || !importReport?.detectedSamplers) return;
    const detected = importReport.detectedSamplers;
    updateActivePreset((preset) => ({
      ...preset,
      samplers: { ...detected },
    }));
    setSamplersOpen(true);
    notify('Applied imported sampler overrides to this preset.');
  };

  const handleExportPreset = () => {
    if (!activePreset) return;
    const payload = JSON.stringify(exportSillyTavernPreset(activePreset), null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${sanitizeFilename(activePreset.name)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Exported "${activePreset.name}" as SillyTavern JSON.`);
  };

  const handleCopyExportJson = async () => {
    if (!activePreset) return;
    try {
      const payload = JSON.stringify(exportSillyTavernPreset(activePreset), null, 2);
      await copyTextToClipboard(payload);
      notify(`Copied "${activePreset.name}" JSON to clipboard.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Could not copy preset JSON.');
    }
  };

  const handleCopyBlockText = async (block: PromptBlock) => {
    try {
      await copyTextToClipboard(block.text);
      notify(`Copied "${block.name}" text.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Could not copy block text.');
    }
  };

  const handlePasteBlockText = async (block: PromptBlock) => {
    try {
      const text = await readTextFromClipboard();
      handleUpdateBlock(block.id, { text });
      notify(`Pasted clipboard into "${block.name}".`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Could not paste from clipboard.');
    }
  };

  const activeSamplerCount = countActiveSamplers(activePreset?.samplers);
  const activeRegexCount = regexScripts.filter((script) => !script.disabled).length;
  const isEditing = Boolean(selectedBlock || selectedRegex);

  return (
    <div
      className="dialog-backdrop"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="text-dialog prompt-presets-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Prompt Presets"
      >
        <div className="dialog-header">
          <div>
            <h2>Prompts</h2>
            <p>
              Toggleable prompt blocks and SillyTavern regex scripts for Normal RP (channel 0).
              Changes apply on the next turn without modifying your workflow file.
            </p>
          </div>
          <button
            type="button"
            className="close-button"
            onClick={onClose}
            aria-label="Close Prompts dialog"
          >
            ✕
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportFileChange}
          aria-label="Import SillyTavern preset JSON file"
          style={{ display: 'none' }}
        />

        <div
          ref={bodyRef}
          className={`pp-dialog-body${isEditing ? ' is-editing-block' : ''}`}
        >
          <div className="pp-column-list">
            <div className="pp-preset-bar">
              <label className="pp-field-label" htmlFor="pp-preset-select">
                Active preset (Normal RP)
              </label>
              <select
                id="pp-preset-select"
                className="pp-preset-select"
                value={activePresetId ?? ''}
                onChange={(event) => handleSelectPreset(event.target.value)}
              >
                <option value="">None (Use workflow default)</option>
                {presets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </select>

              {renaming && activePreset && (
                <div className="pp-inline-row">
                  <input
                    type="text"
                    className="pp-text-input"
                    value={renameDraft}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') handleCommitRename();
                      if (event.key === 'Escape') setRenaming(false);
                    }}
                    aria-label="New preset name"
                    placeholder="Preset name"
                  />
                  <button
                    type="button"
                    className="connection-button pp-action-btn"
                    onClick={handleCommitRename}
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    className="connection-button pp-action-btn"
                    onClick={() => setRenaming(false)}
                  >
                    Cancel
                  </button>
                </div>
              )}

              <div className="pp-action-grid">
                <button
                  type="button"
                  className="connection-button pp-action-btn"
                  onClick={handleSaveConfirm}
                  disabled={!activePreset}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="connection-button pp-action-btn"
                  onClick={handleStartRename}
                  disabled={!activePreset}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="connection-button pp-action-btn"
                  onClick={handleDuplicate}
                  disabled={!activePreset}
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  className="connection-button pp-action-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Import…
                </button>
                <button
                  type="button"
                  className="connection-button pp-action-btn"
                  onClick={handleExportPreset}
                  disabled={!activePreset}
                >
                  Export
                </button>
                <button
                  type="button"
                  className="connection-button pp-action-btn pp-danger-btn"
                  onClick={() => setConfirmingDeletePreset(true)}
                  disabled={!activePreset}
                >
                  Delete
                </button>
              </div>

              <div className="pp-secondary-actions">
                <button
                  type="button"
                  className="connection-button pp-secondary-btn"
                  onClick={handleCreateNewPreset}
                >
                  + New preset
                </button>
                {workflowNormalSlot && (
                  <button
                    type="button"
                    className="connection-button pp-secondary-btn"
                    onClick={handleSeedFromWorkflow}
                  >
                    Seed from workflow
                  </button>
                )}
                <button
                  type="button"
                  className="connection-button pp-secondary-btn"
                  onClick={() => void handleImportFromClipboard()}
                >
                  Paste ST JSON
                </button>
                {activePreset && (
                  <button
                    type="button"
                    className="connection-button pp-secondary-btn"
                    onClick={() => void handleCopyExportJson()}
                  >
                    Copy JSON
                  </button>
                )}
              </div>

              {confirmingDeletePreset && activePreset && (
                <div className="pp-confirm-bar" role="alert">
                  <span>Delete &ldquo;{activePreset.name}&rdquo;?</span>
                  <div className="pp-inline-row">
                    <button
                      type="button"
                      className="connection-button pp-action-btn pp-danger-btn"
                      onClick={handleDeletePreset}
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      className="connection-button pp-action-btn"
                      onClick={() => setConfirmingDeletePreset(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {statusMessage && (
              <div className="pp-banner pp-banner-info" role="status">
                <span>{statusMessage}</span>
                <button
                  type="button"
                  className="pp-banner-dismiss"
                  onClick={() => setStatusMessage(null)}
                  aria-label="Dismiss notice"
                >
                  ✕
                </button>
              </div>
            )}

            {errorMessage && (
              <div className="pp-banner pp-banner-error" role="alert">
                <span>{errorMessage}</span>
                <button
                  type="button"
                  className="pp-banner-dismiss"
                  onClick={() => setErrorMessage(null)}
                  aria-label="Dismiss error"
                >
                  ✕
                </button>
              </div>
            )}

            {importReport && (
              <div className="pp-import-report" role="status">
                <div className="pp-import-report-head">
                  <strong>Import Report</strong>
                  <button
                    type="button"
                    className="pp-banner-dismiss"
                    onClick={() => setImportReport(null)}
                    aria-label="Dismiss import report"
                  >
                    ✕
                  </button>
                </div>
                <ul className="pp-import-report-list">
                  {importReport.lines.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
                {importReport.detectedSamplers && activePreset && (
                  <button
                    type="button"
                    className="connection-button pp-action-btn"
                    onClick={handleApplyImportedSamplers}
                  >
                    Apply imported samplers
                  </button>
                )}
              </div>
            )}

            {!activePreset ? (
              <div className="pp-empty-state">
                <p>
                  No preset override is active. RPGraph will use your workflow&apos;s default Normal
                  RP prompt.
                </p>
                <p>
                  Pick a preset above, create a new one, or import a SillyTavern Chat Completion
                  preset JSON.
                </p>
              </div>
            ) : (
              <>
                <div className="pp-tab-bar" role="tablist" aria-label="Preset sections">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'blocks'}
                    className={`pp-tab-btn${activeTab === 'blocks' ? ' is-active' : ''}`}
                    onClick={() => handleSwitchTab('blocks')}
                  >
                    Blocks ({activePreset.blocks.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'regex'}
                    className={`pp-tab-btn${activeTab === 'regex' ? ' is-active' : ''}`}
                    onClick={() => handleSwitchTab('regex')}
                  >
                    Regex ({regexScripts.length})
                  </button>
                </div>

                {activeTab === 'blocks' ? (
                  <>
                    <div className="pp-section-header">
                      <div>
                        <span className="pp-section-title">Blocks</span>
                        <span className="pp-section-meta">
                          {tokenEstimate
                            ? `${tokenEstimate.activeBlockCount} active / ${activePreset.blocks.length} total`
                            : ''}
                        </span>
                      </div>
                      {tokenEstimate && (
                        <span className="pp-token-total" title="Estimated tokens for enabled blocks">
                          Est. {formatEstimatedTokens(tokenEstimate.totalTokens)} tok
                        </span>
                      )}
                    </div>

                    <div className="pp-block-list" role="list" aria-label="Prompt blocks">
                      {activePreset.blocks.map((block, index) => {
                        const pureMarker = isReadOnlyMarker(block.marker);
                        const isSelected = selectedBlockId === block.id;
                        const blockTokens = tokenEstimate?.blockTokensById[block.id] ?? 0;
                        const isDepthImported = block.importedMeta?.injectionPosition === 1;

                        return (
                          <div
                            key={block.id}
                            role="listitem"
                            className={`pp-block-row${block.enabled ? '' : ' is-disabled'}${block.marker ? ' is-marker' : ''}${isSelected ? ' is-selected' : ''}`}
                          >
                            <div className="pp-reorder-col">
                              <button
                                type="button"
                                className="pp-icon-btn"
                                onClick={() => handleMoveBlock(block.id, -1)}
                                disabled={index === 0}
                                aria-label={`Move ${block.name} up`}
                                title="Move up"
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                className="pp-icon-btn"
                                onClick={() => handleMoveBlock(block.id, 1)}
                                disabled={index === activePreset.blocks.length - 1}
                                aria-label={`Move ${block.name} down`}
                                title="Move down"
                              >
                                ▼
                              </button>
                            </div>

                            <div className="pp-block-main">
                              <div className="pp-block-name-row">
                                {block.marker && (
                                  <span className="pp-pin-badge" aria-hidden="true">
                                    📌
                                  </span>
                                )}
                                <span className="pp-block-name">
                                  {block.name || '(Untitled block)'}
                                </span>
                              </div>
                              <div className="pp-block-meta">
                                {block.marker && (
                                  <span className="pp-chip pp-chip-marker">
                                    {MARKER_HINTS[block.marker]}
                                  </span>
                                )}
                                {!pureMarker && (
                                  <span className="pp-chip">
                                    ~{formatEstimatedTokens(blockTokens)} tok
                                  </span>
                                )}
                                {!pureMarker && block.role !== 'system' && (
                                  <span className="pp-chip pp-chip-role">{block.role}</span>
                                )}
                                {isDepthImported && (
                                  <span className="pp-chip pp-chip-warn">depth→list</span>
                                )}
                              </div>
                            </div>

                            <div className="pp-block-controls">
                              {!pureMarker && (
                                <button
                                  type="button"
                                  className={`pp-icon-btn pp-edit-btn${isSelected ? ' is-active' : ''}`}
                                  onClick={() =>
                                    setSelectedBlockId(isSelected ? null : block.id)
                                  }
                                  aria-label={`Edit ${block.name}`}
                                  aria-pressed={isSelected}
                                  title="Edit block"
                                >
                                  ✎
                                </button>
                              )}
                              <button
                                type="button"
                                className={`pp-toggle-btn${block.enabled ? ' is-on' : ' is-off'}`}
                                onClick={() => handleToggleBlock(block.id)}
                                aria-pressed={block.enabled}
                                aria-label={`Toggle ${block.name}`}
                              >
                                {block.enabled ? 'ON' : 'OFF'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pp-add-row">
                      <button
                        type="button"
                        className="connection-button pp-add-block-btn"
                        onClick={handleAddBlock}
                      >
                        + Add block
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="pp-section-header">
                      <div>
                        <span className="pp-section-title">Regex scripts</span>
                        <span className="pp-section-meta">
                          {activeRegexCount} active / {regexScripts.length} total
                        </span>
                      </div>
                    </div>

                    {regexScripts.length === 0 ? (
                      <div className="pp-empty-state">
                        <p>
                          No regex scripts in this preset yet. Import a SillyTavern preset with{' '}
                          <code>extensions.regex_scripts</code> or add one below.
                        </p>
                      </div>
                    ) : (
                      <div className="pp-block-list" role="list" aria-label="Regex scripts">
                        {regexScripts.map((script, index) => {
                          const isSelected = selectedRegexId === script.id;
                          const compiled = compileStRegex(script.findRegex, {
                            substituteRegex: script.substituteRegex,
                          });
                          const depthLabel = regexDepthLabel(script);
                          const modeLabels = regexModeLabels(script);

                          return (
                            <div
                              key={script.id}
                              role="listitem"
                              className={`pp-block-row${script.disabled ? ' is-disabled' : ''}${isSelected ? ' is-selected' : ''}`}
                            >
                              <div className="pp-reorder-col">
                                <button
                                  type="button"
                                  className="pp-icon-btn"
                                  onClick={() => handleMoveRegex(script.id, -1)}
                                  disabled={index === 0}
                                  aria-label={`Move ${script.scriptName} up`}
                                  title="Move up"
                                >
                                  ▲
                                </button>
                                <button
                                  type="button"
                                  className="pp-icon-btn"
                                  onClick={() => handleMoveRegex(script.id, 1)}
                                  disabled={index === regexScripts.length - 1}
                                  aria-label={`Move ${script.scriptName} down`}
                                  title="Move down"
                                >
                                  ▼
                                </button>
                              </div>

                              <div className="pp-block-main">
                                <div className="pp-block-name-row">
                                  <span className="pp-block-name">
                                    {script.scriptName || '(Unnamed regex)'}
                                  </span>
                                </div>
                                <div className="pp-block-meta">
                                  {modeLabels.map((label) => (
                                    <span
                                      key={label}
                                      className={`pp-chip${label === 'Prompt' ? ' pp-chip-role' : ' pp-chip-marker'}`}
                                    >
                                      {label}
                                    </span>
                                  ))}
                                  <span className="pp-chip">
                                    {regexPlacementLabel(script.placement)}
                                  </span>
                                  {depthLabel && <span className="pp-chip">{depthLabel}</span>}
                                  {!compiled.regex && (
                                    <span className="pp-chip pp-chip-warn">Invalid regex</span>
                                  )}
                                </div>
                              </div>

                              <div className="pp-block-controls">
                                <button
                                  type="button"
                                  className={`pp-icon-btn pp-edit-btn${isSelected ? ' is-active' : ''}`}
                                  onClick={() =>
                                    setSelectedRegexId(isSelected ? null : script.id)
                                  }
                                  aria-label={`Edit ${script.scriptName}`}
                                  aria-pressed={isSelected}
                                  title="Edit regex script"
                                >
                                  ✎
                                </button>
                                <button
                                  type="button"
                                  className={`pp-toggle-btn${!script.disabled ? ' is-on' : ' is-off'}`}
                                  onClick={() => handleToggleRegex(script.id)}
                                  aria-pressed={!script.disabled}
                                  aria-label={`Toggle ${script.scriptName}`}
                                >
                                  {!script.disabled ? 'ON' : 'OFF'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="pp-add-row">
                      <button
                        type="button"
                        className="connection-button pp-add-block-btn"
                        onClick={handleAddRegex}
                      >
                        + Add regex
                      </button>
                    </div>
                  </>
                )}

                <div className="pp-samplers-section">
                  <button
                    type="button"
                    className="pp-collapse-btn"
                    onClick={() => setSamplersOpen((open) => !open)}
                    aria-expanded={samplersOpen}
                  >
                    <span>{samplersOpen ? '▾' : '▸'} Generation settings</span>
                    <span className="pp-section-meta">
                      {activeSamplerCount > 0
                        ? `${activeSamplerCount} override${activeSamplerCount === 1 ? '' : 's'}`
                        : 'Using connection defaults'}
                    </span>
                  </button>

                  {samplersOpen && (
                    <div className="pp-samplers-grid">
                      <label className="pp-sampler-field">
                        <span>Temperature</span>
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          max="2"
                          className="pp-text-input"
                          value={activePreset.samplers?.temperature ?? ''}
                          onChange={(event) =>
                            handleUpdateSampler('temperature', event.target.value)
                          }
                          placeholder={
                            activeConnection?.temperature !== undefined
                              ? `Connection (${activeConnection.temperature})`
                              : 'Connection default'
                          }
                        />
                      </label>

                      <label className="pp-sampler-field">
                        <span>Top P</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="1"
                          className="pp-text-input"
                          value={activePreset.samplers?.topP ?? ''}
                          onChange={(event) => handleUpdateSampler('topP', event.target.value)}
                          placeholder={
                            activeConnection?.topP !== undefined
                              ? `Connection (${activeConnection.topP})`
                              : 'Connection default'
                          }
                        />
                      </label>

                      <label className="pp-sampler-field">
                        <span>Presence Penalty</span>
                        <input
                          type="number"
                          step="0.05"
                          min="-2"
                          max="2"
                          className="pp-text-input"
                          value={activePreset.samplers?.presencePenalty ?? ''}
                          onChange={(event) =>
                            handleUpdateSampler('presencePenalty', event.target.value)
                          }
                          placeholder={
                            activeConnection?.presencePenalty !== undefined
                              ? `Connection (${activeConnection.presencePenalty})`
                              : 'Connection default'
                          }
                        />
                      </label>

                      <label className="pp-sampler-field">
                        <span>Frequency Penalty</span>
                        <input
                          type="number"
                          step="0.05"
                          min="-2"
                          max="2"
                          className="pp-text-input"
                          value={activePreset.samplers?.frequencyPenalty ?? ''}
                          onChange={(event) =>
                            handleUpdateSampler('frequencyPenalty', event.target.value)
                          }
                          placeholder={
                            activeConnection?.frequencyPenalty !== undefined
                              ? `Connection (${activeConnection.frequencyPenalty})`
                              : 'Connection default'
                          }
                        />
                      </label>

                      <label className="pp-sampler-field">
                        <span>Max Response Tokens</span>
                        <input
                          type="number"
                          step="50"
                          min="1"
                          className="pp-text-input"
                          value={activePreset.samplers?.maxResponseTokens ?? ''}
                          onChange={(event) =>
                            handleUpdateSampler('maxResponseTokens', event.target.value)
                          }
                          placeholder={
                            activeConnection?.maxTokens !== undefined
                              ? `Connection (${activeConnection.maxTokens})`
                              : 'Connection default'
                          }
                        />
                      </label>

                      {activeSamplerCount > 0 && (
                        <div className="pp-sampler-actions">
                          <button
                            type="button"
                            className="connection-button pp-secondary-btn"
                            onClick={handleClearSamplers}
                          >
                            Clear overrides
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className={`pp-column-editor${isEditing ? ' has-selection' : ''}`}>
            {selectedBlock && !isReadOnlyMarker(selectedBlock.marker) ? (
              <div className="pp-editor-card">
                <div className="pp-editor-header">
                  <strong>Edit Block</strong>
                  <button
                    type="button"
                    className="connection-button pp-secondary-btn"
                    onClick={() => {
                      setSelectedBlockId(null);
                      setConfirmingDeleteBlockId(null);
                    }}
                  >
                    Done editing
                  </button>
                </div>

                <label className="pp-field-label" htmlFor="pp-block-name-input">
                  Block name
                </label>
                <input
                  id="pp-block-name-input"
                  type="text"
                  className="pp-text-input"
                  value={selectedBlock.name}
                  onChange={(event) =>
                    handleUpdateBlock(selectedBlock.id, { name: event.target.value })
                  }
                  placeholder="Block name (emoji allowed)"
                />

                <div className="pp-editor-row">
                  <label className="pp-field-label" htmlFor="pp-block-role-select">
                    Role metadata
                    <select
                      id="pp-block-role-select"
                      className="pp-preset-select"
                      value={selectedBlock.role}
                      onChange={(event) =>
                        handleUpdateBlock(selectedBlock.id, {
                          role: event.target.value as PromptBlockRole,
                        })
                      }
                    >
                      <option value="system">system</option>
                      <option value="user">user</option>
                      <option value="assistant">assistant</option>
                    </select>
                  </label>
                  <div className="pp-editor-token-badge">
                    Est. ~{formatEstimatedTokens(tokenEstimate?.blockTokensById[selectedBlock.id] ?? 0)} tok
                  </div>
                </div>

                <label className="pp-field-label" htmlFor="pp-block-text-area">
                  Prompt text (supports {'{{user}}'}, {'{{char}}'}, {'{{trim}}'}, {'{{//comment}}'})
                </label>
                <textarea
                  id="pp-block-text-area"
                  className="pp-textarea"
                  value={selectedBlock.text}
                  onChange={(event) =>
                    handleUpdateBlock(selectedBlock.id, { text: event.target.value })
                  }
                  rows={14}
                  placeholder="Enter prompt instructions..."
                />

                <div className="pp-editor-actions">
                  <button
                    type="button"
                    className="connection-button pp-secondary-btn"
                    onClick={() => void handleCopyBlockText(selectedBlock)}
                  >
                    Copy text
                  </button>
                  <button
                    type="button"
                    className="connection-button pp-secondary-btn"
                    onClick={() => void handlePasteBlockText(selectedBlock)}
                  >
                    Paste text
                  </button>
                  {!selectedBlock.marker &&
                    (confirmingDeleteBlockId === selectedBlock.id ? (
                      <>
                        <button
                          type="button"
                          className="connection-button pp-secondary-btn pp-danger-btn"
                          onClick={() => handleDeleteBlock(selectedBlock.id)}
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          className="connection-button pp-secondary-btn"
                          onClick={() => setConfirmingDeleteBlockId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="connection-button pp-secondary-btn pp-danger-btn"
                        onClick={() => setConfirmingDeleteBlockId(selectedBlock.id)}
                      >
                        Delete block
                      </button>
                    ))}
                </div>
              </div>
            ) : selectedRegex ? (
              <div className="pp-editor-card">
                <div className="pp-editor-header">
                  <strong>Edit Regex Script</strong>
                  <button
                    type="button"
                    className="connection-button pp-secondary-btn"
                    onClick={() => {
                      setSelectedRegexId(null);
                      setConfirmingDeleteRegexId(null);
                    }}
                  >
                    Done editing
                  </button>
                </div>

                <label className="pp-field-label" htmlFor="pp-regex-name-input">
                  Script name
                </label>
                <input
                  id="pp-regex-name-input"
                  type="text"
                  className="pp-text-input"
                  value={selectedRegex.scriptName}
                  onChange={(event) =>
                    handleUpdateRegex(selectedRegex.id, { scriptName: event.target.value })
                  }
                  placeholder="Script name"
                />

                <label className="pp-field-label" htmlFor="pp-regex-find-input">
                  Find regex (/pattern/flags)
                </label>
                <input
                  id="pp-regex-find-input"
                  type="text"
                  className="pp-text-input pp-mono-input"
                  value={selectedRegex.findRegex}
                  onChange={(event) =>
                    handleUpdateRegex(selectedRegex.id, { findRegex: event.target.value })
                  }
                  placeholder="/pattern/gi"
                />
                {selectedRegexCompile && !selectedRegexCompile.regex && (
                  <div className="pp-banner pp-banner-error" role="alert">
                    <span>Pattern error: {selectedRegexCompile.error}</span>
                  </div>
                )}

                <label className="pp-field-label" htmlFor="pp-regex-replace-area">
                  Replace with
                </label>
                <textarea
                  id="pp-regex-replace-area"
                  className="pp-textarea pp-textarea-compact"
                  value={selectedRegex.replaceString}
                  onChange={(event) =>
                    handleUpdateRegex(selectedRegex.id, { replaceString: event.target.value })
                  }
                  rows={5}
                  placeholder="Replacement string (supports $1, $2, {{match}})"
                />

                <div className="pp-regex-toggles">
                  <button
                    type="button"
                    className={`pp-toggle-btn${selectedRegex.promptOnly ? ' is-on' : ' is-off'}`}
                    aria-pressed={selectedRegex.promptOnly}
                    onClick={() =>
                      handleUpdateRegex(selectedRegex.id, {
                        promptOnly: !selectedRegex.promptOnly,
                      })
                    }
                  >
                    Prompt only
                  </button>
                  <button
                    type="button"
                    className={`pp-toggle-btn${selectedRegex.markdownOnly ? ' is-on' : ' is-off'}`}
                    aria-pressed={selectedRegex.markdownOnly}
                    onClick={() =>
                      handleUpdateRegex(selectedRegex.id, {
                        markdownOnly: !selectedRegex.markdownOnly,
                      })
                    }
                  >
                    Display only
                  </button>
                  <button
                    type="button"
                    className={`pp-toggle-btn${selectedRegex.placement.includes(1) ? ' is-on' : ' is-off'}`}
                    aria-pressed={selectedRegex.placement.includes(1)}
                    onClick={() => handleToggleRegexPlacement(selectedRegex, 1)}
                  >
                    User input
                  </button>
                  <button
                    type="button"
                    className={`pp-toggle-btn${selectedRegex.placement.includes(2) ? ' is-on' : ' is-off'}`}
                    aria-pressed={selectedRegex.placement.includes(2)}
                    onClick={() => handleToggleRegexPlacement(selectedRegex, 2)}
                  >
                    AI output
                  </button>
                </div>

                <div className="pp-samplers-grid">
                  <label className="pp-sampler-field">
                    <span>Min depth (0 = latest)</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      className="pp-text-input"
                      value={selectedRegex.minDepth ?? ''}
                      onChange={(event) =>
                        handleUpdateRegex(selectedRegex.id, {
                          minDepth: parseOptionalDepth(event.target.value),
                        })
                      }
                      placeholder="Any"
                    />
                  </label>
                  <label className="pp-sampler-field">
                    <span>Max depth</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      className="pp-text-input"
                      value={selectedRegex.maxDepth ?? ''}
                      onChange={(event) =>
                        handleUpdateRegex(selectedRegex.id, {
                          maxDepth: parseOptionalDepth(event.target.value),
                        })
                      }
                      placeholder="Any"
                    />
                  </label>
                  <label className="pp-sampler-field">
                    <span>Macro substitution</span>
                    <select
                      className="pp-preset-select"
                      value={selectedRegex.substituteRegex}
                      onChange={(event) =>
                        handleUpdateRegex(selectedRegex.id, {
                          substituteRegex: Number(event.target.value) || 0,
                        })
                      }
                    >
                      <option value={0}>None (0)</option>
                      <option value={1}>Raw (1)</option>
                      <option value={2}>Escaped (2)</option>
                    </select>
                  </label>
                </div>

                <label className="pp-field-label" htmlFor="pp-regex-trims-area">
                  Trim strings (one per line)
                </label>
                <textarea
                  id="pp-regex-trims-area"
                  className="pp-textarea pp-textarea-tiny"
                  value={selectedRegex.trimStrings.join('\n')}
                  onChange={(event) =>
                    handleUpdateRegex(selectedRegex.id, {
                      trimStrings:
                        event.target.value === '' ? [] : event.target.value.split('\n'),
                    })
                  }
                  rows={2}
                  placeholder="Optional substrings to trim out of matches"
                />

                <label className="pp-field-label" htmlFor="pp-regex-test-input">
                  Test sample (live preview)
                </label>
                <textarea
                  id="pp-regex-test-input"
                  className="pp-textarea pp-textarea-tiny"
                  value={regexTestInput}
                  onChange={(event) => setRegexTestInput(event.target.value)}
                  rows={2}
                  placeholder="Paste sample text to test this regex..."
                />
                {regexTestInput && (
                  <pre className="pp-preview-pre">{selectedRegexTestOutput}</pre>
                )}

                <div className="pp-editor-actions">
                  {confirmingDeleteRegexId === selectedRegex.id ? (
                    <>
                      <button
                        type="button"
                        className="connection-button pp-secondary-btn pp-danger-btn"
                        onClick={() => handleDeleteRegex(selectedRegex.id)}
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        className="connection-button pp-secondary-btn"
                        onClick={() => setConfirmingDeleteRegexId(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="connection-button pp-secondary-btn pp-danger-btn"
                      onClick={() => setConfirmingDeleteRegexId(selectedRegex.id)}
                    >
                      Delete regex
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="pp-editor-placeholder">
                <p>
                  {activeTab === 'regex'
                    ? 'Select ✎ on any regex script to inspect, edit, or live-test its pattern.'
                    : 'Select ✎ on any block to edit its text, name, or role metadata.'}
                </p>
                {activePreset && activeTab === 'blocks' && (
                  <div className="pp-preview-section">
                    <button
                      type="button"
                      className="connection-button pp-secondary-btn"
                      onClick={() => setShowComposedPreview((show) => !show)}
                      aria-expanded={showComposedPreview}
                    >
                      {showComposedPreview ? 'Hide composed preview' : 'Preview composed prompt'}
                    </button>
                    {composedPreview && (
                      <div className="pp-composed-preview">
                        <div>
                          <div className="pp-field-label">Before Chat History</div>
                          <pre className="pp-preview-pre">
                            {composedPreview.before || '(empty)'}
                          </pre>
                        </div>
                        <div>
                          <div className="pp-field-label">After Chat History</div>
                          <pre className="pp-preview-pre">
                            {composedPreview.after || '(empty)'}
                          </pre>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="dialog-footer pp-dialog-footer">
          <span className="pp-footer-note">
            {activePreset
              ? `Active: ${activePreset.name}${regexScripts.length ? ` (${activeRegexCount}/${regexScripts.length} regex)` : ''}`
              : 'Active: Workflow default'}
          </span>
          <button type="button" className="connection-button pp-done-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

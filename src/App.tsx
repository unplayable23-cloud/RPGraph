import { clampPhoneReadState, remapPhoneReadState } from './chat/phoneReadState';
import { openingHistoryNpcParticipantsFromNodes } from './characters/npcParticipantRuntime';
import { getAccountPassword } from './accounts/accountSession';
import { npcSaveDestination } from './characters/librarySummary';
import { useUserQuestion } from './app/useUserQuestion';
import { imageModelContext } from './images/loraCompatibility';
import { isImageGenerationConnection, supportsImageGenerationReferences } from './images/providers';
import { ModelAssignmentContext, type ModelAssignmentContextValue } from './llm/ModelAssignmentContext';
import type { MediaModelRow } from './dialogs/ModelAssignmentPanel';
import { imageReferenceAttachments } from './images/references';
import { isComfyImageConnection } from './comfy/connectionRole';
import { needsOpeningMessageSync } from './chat/openingMessage';
import { markUiEvent, measureUiWork, profileUiRender, setUiPerformanceContext } from './diagnostics/uiPerformance';
import { UiRenderMark } from './components/UiPerformanceDiagnostics';
import { highlightingSpeakerReferences, type HighlightingSpeakerContext } from './nodes/output/speakerSelection';
import { textEffectsStyle } from './chat/textEffects';
import { CharacterName } from './components/CharacterName';
import { AppMessageAvatars } from './components/AppMessageAvatars';
import { CharacterAvatar } from './components/CharacterAvatar';
import { phoneConversationKeyTwins } from './chat/phoneCharacters';
import { characterPortraitUrl } from './characters/portraits';
import { createNodeViewSnapshot } from './app/nodeViewSnapshot';
import { useNodeViewContent } from './nodes/nodeViewContent';
import { useStorybookContentNodes } from './storybook/useStorybookContentNodes';
import { onlyFriendsWalletBalance } from './chat/onlyFriendsWallet';
import { planNpcCopyEdit } from './characters/editNpcCopy';
import { CharacterRemovalDialog } from './components/CharacterRemovalDialog';
import { createCharacterContainer } from './characters/creator';
import { shieldTranslationAccountLinks, restoreTranslationAccountLinks } from './chat/accountLinks';
import { AccountLinkContext } from './chat/accountLinkContext';
import { npcSeedPostAccountId } from './characters/npcParticipants';
import { useNpcParticipants } from './characters/useNpcParticipants';
import { resolveWhatsUpMessageParticipants, whatsUpAliasInUse } from './characters/messageIdentity';
import type { AppAvatarChoice } from './characters/character';
import { phoneImageSource } from './characters/appRuntime';
import { removeEdgesConnectedToIncompatibleNodes } from './workflow/persistence';
import { edgesAfterNodeUpgrade } from './nodes/nodeUpgrade';
import { useMatchMeMigration } from './chat/useMatchMeMigration';
import { matchMeState, matchMeMessageAllowed, migrateDatingHistory } from './chat/matchMe';
import { prepareMatchMePromptSlots } from './chat/matchMePrompt';
import type { DatingProfile } from './chat/datingProfile';
import {
  Profiler,
  type FormEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { encode } from '@toon-format/toon';
import packageMetadata from '../package.json';
import {
  ImagePreviewDialog,
  CustomNodeAssistantDialog,
  OutputFormatHelpDialog,
  RunLlmReportDialog,
  StorybookCreatorDialog,
  SystemLogDialog,
} from './components/AppDialogs';
import { StorybookEditorDialog } from './components/StorybookEditorDialog';
import { runLlmReportTotals, tokenCell } from './components/runLlmReportTotals';
import {
  AssistantDialog,
  type AssistantMessage as AssistantChatMessage,
  type DebugSnapshotAssistantSection,
} from './components/AssistantDialog';
import { EdgeCharacterPicker } from './components/EdgeCharacterPicker';
import { runProgress } from './chat/runProgress';
import { ChatConversationPanel } from './components/ChatConversationPanel';
import { EventsPanel } from './components/EventsPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PhoneNotificationBanners } from './components/PhoneNotificationBanners';
import { latestRoundBaselineMessageId } from './chat/phoneBanners';
import { PhonePanel } from './components/PhonePanel';
import { useChatGpdPhoneApp } from './chat/useChatGpdPhoneApp';
import { useAutoplay, type AutoplayRunRequest } from './chat/useAutoplay';
import { PhoneTab } from './chat/PhoneTab';
import {
  panelViewSwitchHoldMs,
  panelViewSwitchPressEvent,
  panelViewSwitchReleaseEvent,
} from './app/panelViewSwitchEvent';
import { PhoneStatusBar } from './components/PhoneStatusBar';
import { PhoneTabletFrame } from './components/PhoneTabletFrame';
import { PhoneAppListScaleContext } from './components/phoneAppListScale';
import {
  AutoTurnIcon,
  CancelRunIcon,
  EnterBigScreenIcon,
  EventsIcon,
  ExitBigScreenIcon,
  InventoryIcon,
  LaptopIcon,
  PhoneIcon,
  RegenerateIcon,
  RunEventIcon,
  SwitchPlayerIcon,
  UndoTurnIcon,
  WalletIcon,
} from './components/BigScreenIcons';
import { LaptopPanel } from './components/LaptopPanel';
import { DeviceScreenWrap } from './components/DeviceDisplayOverlay';
import { InventoryDialog } from './dialogs/InventoryDialog';
import { PromptPresetsDialog } from './dialogs/PromptPresetsDialog';
import { seedPresetFromWorkflowSlot } from './prompts/promptPresets';
import { processTurnForCharactersInventoryDetailed } from './devices/automaticTurnInventory';
import {
  applyBankCashOperation,
  cashCounterpartyPattern,
} from './devices/bankCashLink';
import {
  applyMarketplaceBuy,
  applyMarketplaceSell,
  buildMarketplaceListingsPrompt,
  emptyMarketplaceState,
  parseMarketplaceListingsResponse,
  type MarketplacePaymentMethod,
} from './devices/marketplaceData';
import {
  applyCryptoBuy,
  applyCryptoSell,
  cryptoMarketForTurns,
  type CryptoSymbol,
} from './devices/cryptoData';
import {
  applyDeviceTransition,
  emptyCharacterDevices,
  normalizeCharacterDevices,
  revertTurnInventoryForAll,
  type CharacterDevices,
  type DeviceTransition,
} from './devices/deviceInventory';
import {
  autoplayMessageFormat,
  localActivityPromptSlot,
  socialMediaMessageFormat,
} from './chat/messageFormats';
import { PromptPresetOverview } from './components/PromptPresetOverview';
import { ResourceMonitor } from './components/ResourceMonitor';
import {
  autoTurnNarratorInstruction,
  autoTurnNarratorPhoneInstruction,
  autoTurnPhoneInstruction,
  autoTurnRpInstruction,
  autoTurnInstructionSettings,
  eventChatDisplayText,
  eventGraphInputText,
} from './chat/instructions';
import {
  parsePhoneGraphInput,
  phoneNamesMatch,
  type ParsedPhoneMessage,
} from './chat/phoneMessages';
import { useNextTurnReferenceImages } from './chat/useNextTurnReferenceImages';
import {
  fixedReferenceImageOptions,
  phoneReferenceImageScope,
  rpReferenceImageScope,
  unknownConversationReferenceImageScope,
} from './chat/referenceImages';
import { shieldTranslationEmoji, restoreTranslationEmoji } from './chat/translationEmojiShield';
import { findOutputActionPlayer, type OutputActionContextCapacityRequest } from './chat/outputActions';
import {
  applyTimeCommandsToWorkflowNodes,
  structuredInputPayload,
  type CommandInputCommand,
  type StructuredInputCommand,
} from './chat/structuredCommands';
import {
  directInputPrompt,
  translationPrompt,
} from './chat/inputTransforms';
import {
  bankTransferHistoryText,
  bankTransferMessages,
  bankingBalanceForCharacter,
} from './chat/bankTransfers';
import {
  socialDirectMessageActor,
  socialDirectMessageInputText,
  socialDirectMessageHistoryText,
  socialIdentityMatches,
  socialPostInputText,
  socialThreadActionInputText,
  socialThreadRunContextFromInput,
} from './chat/socialMedia';
import {
  extractDialogueQuotes,
} from './chat/textRendering';
import {
  imageGenerationAssistantPrompt,
  parseImageGenerationAssistantResult,
} from './chat/imageGenerationAssistant';
import { lastTurnMessages } from './data-management/historyStore';
import { DATA_MANAGEMENT_BUDGETS } from './data-management/budgets';
import { turnUndoAvailable } from './data-management/checkpointStore';
import {
  chatAttachmentFromStorybookImage,
  findChatEndpoints,
  isStorybookSourceNode,
  storybookOpeningSituation,
  storyCharactersFromNodes,
  type StorybookCharacter,
} from './storybook/runtime';
import {
  formatDebugSnapshot as formatDataManagementDebugSnapshot,
  formatEventsContext,
  formatPhoneContext,
  formatTimelineContext,
} from './data-management/formatters';
import {
  debugSnapshotNode,
  type DebugSnapshot,
  compactDebugValue,
  recentTurnDebugSummaries,
  sanitizeDebugSnapshotValue,
} from './app/debugSnapshot';
import { useTurnTraceState } from './app/useTurnTraceState';
import { createWorkflowAssistantSnapshotJson } from './assistant/workflowSnapshot';
import {
  suggestedSessionNameFromCharacters,
  suggestedWorkflowNameFromPath,
  workflowSnapshotFromGraph,
} from './app/workflowSnapshot';
import { hydrateLoadedWorkflow, type HydratedWorkflow } from './app/workflowHydration';
import { workspaceReady } from './app/startupSplash';
import {
  lastMessage,
  narratorCharacterId,
  narratorSpeakerName,
} from './app/runOrchestration';
import {
  useGraphRun,
  type OutputAttribution,
  type PhoneMessageSound,
} from './app/useGraphRun';
import { useDirectAppActions } from './app/useDirectAppActions';
import {
  latestHistoryRpDateTime,
  matchingPhoneName,
  phoneConversationKey,
  phoneMessageShouldBeMarkedSeen,
} from './data-management/selectors';
import {
  appStateFromSessionV2,
  latestSessionV2TurnNumber,
  sessionV2FromCurrentState,
  type SessionV2CurrentStateInput,
  workflowV2ToWorkflowFile,
} from './data-management/sessionStore';
import { isRpgraphSessionV2 } from './data-management/validation';
import type { RpgraphSessionV2 } from './data-management/types';
import { BigScreenRunSteps } from './components/BigScreenRunSteps';
import { LiveRunClock } from './components/LiveRunClock';
import {
  appointmentsFromEventEntities,
  eventEntitiesFromNodes,
  normalizeEventAppointments,
} from './data-management/eventStore';
import { useStorybookActions } from './storybook/useStorybookActions';
import { storybookImageIdsUsedByMessages } from './storybook/imageUsage';
import storybookFormatVersions from './storybook/formatVersions.json';
import { storybookDisplayName } from './storybook/displayName';
import {
  openingHistoryEventsFromNodes,
  openingHistoryChatGpdChatsFromNodes,
  openingHistoryCheckpointsFromNodes,
  openingHistoryDynamicSocialUsersFromNodes,
  openingHistoryNotesFromNodes,
  openingHistorySocialConnectionsFromNodes,
  openingHistoryOnlyFriendsPurchasesFromNodes,
  openingHistorySocialLikesFromNodes,
  openingHistoryTurnsFromNodes,
  openingHistoryReadStateFromNodes,
  remapOpeningTurnMessageIds,
} from './storybook/openingHistoryRuntime';
import {
  deletePhoneNotesForTurn,
  mergePhoneAppRecordsByCharacter,
  replaceCreatedPhoneNotesForTurn,
  replaceSimulatedAiChatsForTurn,
} from './chat/phoneAppsSessions';
import {
  archivedSimulatedAiChatIds,
  revertCreatedPhoneNotesForMessages,
  revertSimulatedAiChatsForMessages,
} from './chat/phoneAppHistoryMessages';
import {
  flattenTurnMessages,
  lastSessionTurn,
  lastSessionTurnIndex,
  restoreTurnRuntime,
  turnMessageIds,
} from './chat/turns';
import { useTurnRecordState } from './chat/useTurnRecordState';
import { migrateStoredSession } from './session/migrations';
import { currentSessionFormatVersion } from './session/version';
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  type Connection,
  type Edge,
  type EdgeTypes,
  type ReactFlowInstance,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import { StudioDialogs } from './dialogs/StudioDialogs';
import { WebServerDialog, type WebServerStatusData } from './dialogs/WebServerDialog';
import { ComfyGeneratedImageDialog } from './comfy/ComfyGeneratedImageDialog';
import { isComfyVoiceConnection } from './comfy/connectionRole';
import { useDialogueVoice } from './chat/useDialogueVoice';
import { latestOutputTurnMessages } from './chat/dialogueVoiceSegments';
import { WelcomeDialog } from './components/WelcomeDialog';
import {
  buildNpcPortraitPrompt,
  detectTurnNpcAndContacts,
  normalizeCandidateName,
  saveNpcCandidateWithOptionalPortrait,
  type NpcCandidate,
} from './characters/automaticTurnNpcCapture';
import { resolveStorySocialFollowProposals } from './characters/storySocialFollows';
import { linkAcceptedNpcToContacts, resolveStoryContactProposals, unlinkIntroducedNumber } from './characters/storyContacts';
import { retractStoryContacts } from './characters/messageContacts';
import { normalizeGeneratedCharacterImage } from './characters/assistantMedia';
import { imageGenerationCharacterContext } from './chat/imageGenerationAssistant';
import type { ImageGenerationAssistantDialogProps } from './components/ImageGenerationAssistantDialog';
import { npcPromotionCard } from './characters/promotion';
import { NpcCaptureDialog } from './dialogs/NpcCaptureDialog';
import { NpcLibraryDialog } from './components/NpcLibraryDialog';
import { CharacterAssistantDialog } from './components/CharacterAssistantDialog';
import { useNpcLibrary } from './characters/useNpcLibrary';
import {
  filterNpcLibrarySnapshotForSelection,
  normalizeStorybookNpcSetSelection,
  storybookNpcSetDisplayName,
  storybookNpcSetKey,
  type StorybookNpcSetSelection,
} from './characters/npcLibrarySets';
import { WorkflowCapabilityStrip } from './components/WorkflowCapabilityStrip';
import {
  useEdgeRelevantNodes,
  withSourceNodeStatusConnectionColors,
  workflowEdgeType,
} from './graph/edges';
import { WorkflowEdge } from './graph/WorkflowEdge';
import { validatePortConnection } from './graph/portCompatibility';
import { useImageAttachments } from './hooks/useImageAttachments';
import { useSystemLog } from './hooks/useSystemLog';
import type { NodeLlmApi } from './llm/NodeLlmApi';
import {
  isGeminiConnection,
  isLmStudioConnection,
  isOllamaConnection,
  isLlamaCppConnection,
  isOpenRouterConnection,
} from './llm/providerKind';
import { TextMetricsApi } from './llm/tokenMetrics';
import {
  assignedNodeConnectionPatch,
  assignSlotConnection,
  assignTierConnection,
  assistantsModelSlotKey,
  modelSlotForNode,
  resolveSlotConnectionId,
  resolveTierConnectionId,
  type ModelAssignments,
  type ModelTier,
} from './llm/modelAssignments';
import { encodedDataUrlBytes, normalizeImageAttachment } from './utils/imageNormalization';
import { NodeActionsContext } from './nodes/NodeActionsContext';
import type { OutputFormatHelpKind } from './nodes/output/formatHelp';
import type { ExecuteTraceFormatResult } from './nodes/types';
import { getRegisteredCoreNode } from './nodes/registry';
import { buildUpgradedNode, storybookOrSingletonUpgradeConflict } from './nodes/nodeUpgrade';
import type { NodeViewValues } from './nodes/types';
import { NodeViewContext } from './nodes/NodeViewContext';
import { WorkflowNodeRenderer } from './nodes/WorkflowNodeRenderer';
import { resetCharacterStatsRuntimeData } from './nodes/character-stats/runtime';
import { contextCompressionCapacitySegments } from './nodes/context-compression/capacity';
import {
  defaultRpStorybookImageDescriptionPrompt,
  emptyRpStorybook,
  isEmptyRpStorybook,
  parseRpStorybookJson,
  type RpStorybookCharacterImage,
  type RpStorybook,
} from './nodes/rp-storybook/model';
import { importLorebook, exportStWorldInfo } from './lorebook/importExport';
import { buildStoryMemoryPrompt, defaultStoryMemoryState, normalizeStoryMemoryState, storyMemoryEventsText, storyMemoryPendingMessages } from './lorebook/storyMemory';
import { storyMemoryPromptText } from './nodes/story-memory/execute';
import { defaultCharacterMemoryState, memoryKeywords, normalizeCharacterMemoryState, type CharacterMemoryRecord } from './lorebook/characterMemory';
import { normalizeLorebook } from './lorebook/model';
import { lorebookInjectionSettings } from './nodes/lorebook/model';
import {
  buildOutputSpeakerPromptPreview,
  outputSpeakerFormatInstructions,
  outputSpeakerResponseFormat,
  parseOutputSpeakerResponse,
  speakerDataForFormat,
} from './nodes/output/speakerPrompt';
import {
  defaultChatPanelWidth,
  defaultBigScreenPanelWidth,
  defaultBigScreenPhoneWidth,
  defaultChatPhoneWidth,
  defaultPhoneAppListScales,
  defaultBigScreenPhoneAppListScales,
  defaultConnection,
  useAppSettings,
} from './settings';
import {
  incompatibleSessionStatus,
  incompatibleStorybookStatus,
  incompatibleCharacterCardStatus,
  incompatibleWorkflowStatus,
  useRpgraphFiles,
  workflowName,
} from './app/useRpgraphFiles';
import { useUiScaling } from './app/useUiScaling';
import { useNodeContextMenu } from './app/useNodeContextMenu';
import { useNodePalette } from './app/useNodePalette';
import { useRunLifecycle } from './app/useRunLifecycle';
import { useProviderConnections } from './app/useProviderConnections';
import { useNodeLlmApi } from './app/useNodeLlmApi';
import { BenchmarkDialog } from './benchmarks/BenchmarkDialog';
import { useRuntimeNodePatching } from './app/useRuntimeNodePatching';
import { useNodeActionsController } from './app/useNodeActionsController';
import { useRoleplayPanelRuntime } from './app/useRoleplayPanelRuntime';
import { useWorkflowVariables } from './app/useWorkflowVariables';
import { useWorkflowCapabilities } from './app/useWorkflowCapabilities';
import { useCustomNodeAssistant } from './app/useCustomNodeAssistant';
import { useStorybookPhoneImages } from './storybook/useStorybookPhoneImages';
import type {
  ChatImageAttachment,
  ImageCaptionChange,
  InputActionSelection,
  MessageRecord,
  PhoneAppListId,
  SocialDirectMessageRecord,
  SocialPostRecord,
  SocialReactionComment,
  SocialThreadActionRecord,
  TurnRecord,
  MessageVoiceClip,
  OutputActionContextCapacityBar,
  ConnectionPreset,
  RpAppointment,
  RpDateTimeFormat,
  RpWeekdayLanguage,
  SavedFileSummary,
  WorkflowFile,
  WorkflowNode,
  WorkflowNodeData,
} from './types';
import type { WorkflowVariableSetCommand } from './workflow';
import {
  currentWorkflowFormatVersion,
  createInitialEdges,
  createInitialNodes,
  formatChatHistory,
  formatLastMessageForContext,
  llmPromptSwitchPromptAfters,
  llmPromptSwitchPromptBefores,
  llmPromptSwitchPromptTitles,
  persistentNodeData,
  validEstimatedTokenBytesPerToken,
} from './workflow';
import { randomId } from './utils/randomId';

const currentStorybookFormatVersion = storybookFormatVersions.storybook;

type CopiedGraphSelection = {
  nodes: WorkflowNode[];
  edges: Edge[];
};

type DeletedGraphRestoreAction = {
  nodes: WorkflowNode[];
  edges: Edge[];
};




const maxDeletedNodeRestoreActions = 30;

const phoneMessageSoundUrls = {
  sent: new URL('./assets/sounds/message-send.mp3', import.meta.url).href,
  received: new URL('./assets/sounds/new-notification.mp3', import.meta.url).href,
} as const;

const phoneMessageAudio = new Map<PhoneMessageSound, HTMLAudioElement>();

function phoneMessageAudioElement(sound: PhoneMessageSound) {
  const cached = phoneMessageAudio.get(sound);
  if (cached) {
    return cached;
  }
  const audio = new Audio(phoneMessageSoundUrls[sound]);
  audio.preload = 'auto';
  phoneMessageAudio.set(sound, audio);
  return audio;
}

function primePhoneMessageSounds() {
  (Object.keys(phoneMessageSoundUrls) as PhoneMessageSound[]).forEach((sound) => {
    const audio = phoneMessageAudioElement(sound);
    const previousMuted = audio.muted;
    audio.muted = true;
    const playPromise = audio.play();
    if (playPromise) {
      void playPromise
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = previousMuted;
        })
        .catch(() => {
          audio.muted = previousMuted;
        });
    } else {
      audio.muted = previousMuted;
    }
  });
}

function playPhoneMessageSound(sound: PhoneMessageSound) {
  const audio = phoneMessageAudioElement(sound);
  audio.muted = false;
  audio.pause();
  audio.currentTime = 0;
  void audio.play().catch(() => {
    // Browsers may block audio until the user has interacted with the page.
  });
}

function storedAutoTurnInputText(graphText: string) {
  const withoutMarker = graphText.replace(/^\[AUTO TURN\]\s*/i, '').trim();
  const phoneInput = parsePhoneGraphInput(withoutMarker);
  if (!phoneInput) {
    return withoutMarker;
  }
  const separatorIndex = withoutMarker.indexOf(':');
  const text = separatorIndex >= 0 ? withoutMarker.slice(separatorIndex + 1).trim() : withoutMarker;
  return text || `${phoneInput.from} texts ${phoneInput.to}.`;
}

function storedNarratorInputText(graphText: string) {
  return graphText.replace(/^Narrator:\s*/i, '').trim();
}

function normalizedEventAppointments(appointments: WorkflowNodeData['eventAppointments']) {
  return normalizeEventAppointments(appointments ?? []);
}

function mergeSeenStates(...states: Array<Record<string, number> | undefined>) {
  return states.reduce<Record<string, number>>((merged, state) => {
    Object.entries(state ?? {}).forEach(([key, value]) => {
      merged[key] = Math.max(merged[key] ?? 0, value);
    });
    return merged;
  }, {});
}

function lastMessageNodeText(
  message: MessageRecord | undefined,
  includeRpDateTime: boolean | undefined,
  rpDateTimeFormat: RpDateTimeFormat,
  rpWeekdayLanguage: RpWeekdayLanguage,
  characters: StorybookCharacter[],
) {
  if (!message) {
    return '';
  }
  return formatLastMessageForContext(
    message,
    false,
    rpDateTimeFormat,
    rpWeekdayLanguage,
    includeRpDateTime ?? false,
    characters,
  );
}

function errorMessage(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': Error: /,
    '',
  );
}

function workflowFileMissing(error: unknown) {
  return errorMessage(error).includes('ENOENT');
}

function displayStorybookName(
  headerStorybookFileName: string | undefined,
  headerStorybookJson: string | undefined,
) {
  if (!headerStorybookJson || isEmptyRpStorybook(headerStorybookJson)) {
    return 'not loaded';
  }
  if (headerStorybookFileName) {
    return storybookDisplayName(headerStorybookFileName);
  }
  try {
    const storybook = parseRpStorybookJson(headerStorybookJson);
    const title = storybook.title || 'untitled';
    return storybookDisplayName(title);
  } catch {
    return 'Untitled storybook';
  }
}

const legacyAssistantConnectionStorageKey = 'rpgraph.assistantConnectionId';

function loadLegacyAssistantConnectionId() {
  try {
    return window.localStorage.getItem(legacyAssistantConnectionStorageKey) || undefined;
  } catch {
    return undefined;
  }
}

const minChatPanelWidth = 779;
const minGraphPanelWidth = 520;
const minBigScreenPanelWidth = 480;
const minBigScreenPhoneWidth = 420;
// Big Screen keeps the outer fifth on each side free for the menu and turn controls.
const maxBigScreenPanelWidthRatio = 0.6;
// The Phone view is framed as a tablet; the side bezels double as resize handles.
const bigScreenTabletBezelWidth = 18;
const bigScreenChatEdgeWidth = 7;

// In the side drawer the tablet sits inside the chat column and never exceeds it.
const minChatPhoneWidth = 320;
const chatPhoneStageInset = 16;

function maxChatPhoneWidth(chatWidth: number) {
  return Math.max(minChatPhoneWidth, chatWidth - (chatPhoneStageInset + bigScreenTabletBezelWidth) * 2);
}

function clampBigScreenWidth(width: number, minimum: number) {
  const maximum = Math.max(minimum, window.innerWidth * maxBigScreenPanelWidthRatio);
  return Math.round(Math.min(maximum, Math.max(minimum, width)));
}
const phoneEmojiOptions = [
  '🙂',
  '😀',
  '😂',
  '😊',
  '😍',
  '😘',
  '😏',
  '😢',
  '😡',
  '😳',
  '👍',
  '❤️',
  '🤣',
  '🥰',
  '😇',
  '😉',
  '🤔',
  '🙄',
  '😅',
  '😭',
  '😎',
  '🤗',
  '🙏',
  '🔥',
  '👌',
  '👏',
  '💯',
  '✨',
  '🎉',
  '💀',
  '🥺',
  '😬',
  '🤩',
  '😴',
  '🤦',
  '💔',
  '🥳',
  '😋',
  '😜',
  '🤪',
  '🤤',
  '😒',
  '😔',
  '😩',
  '😤',
  '😱',
  '😰',
  '🤢',
  '🤮',
  '🤫',
  '🥱',
  '🤐',
  '🤨',
  '😐',
  '😑',
  '😶',
  '💩',
  '🤡',
  '👾',
  '👽',
  '👻',
  '👑',
  '💸',
  '👀',
  '💪',
  '✌️',
  '🤟',
  '🤞',
  '🤙',
  '🎈',
  '🍀',
  '🌟',
];

const pastePositionOffset = 36;
const connectionRadius = 66;
const reconnectRadius = 54;
const fitViewPadding = 0.12;

function isEditableKeyboardTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    !!target.closest('input, textarea, select, [contenteditable="true"]')
  );
}

function normalizedCharacterName(value: string) {
  return value.trim().toLocaleLowerCase();
}

function textMentionsCharacter(text: string, character: StorybookCharacter) {
  const names = [
    character.name,
    character.name.trim().split(/\s+/)[0] ?? '',
  ].filter(Boolean);
  return names.some((name) => {
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${escapedName}($|[^\\p{L}\\p{N}_])`, 'iu').test(text);
  });
}

function eventStoryCharacter(event: RpAppointment, characters: StorybookCharacter[]) {
  const explicitName = event.assignedTo ?? event.requestedBy;
  if (explicitName) {
    const normalizedExplicitName = normalizedCharacterName(explicitName);
    const explicitMatch = characters.find(
      (character) =>
        normalizedCharacterName(character.name) === normalizedExplicitName ||
        normalizedCharacterName(character.name.trim().split(/\s+/)[0] ?? '') === normalizedExplicitName,
    );
    if (explicitMatch) {
      return explicitMatch;
    }
  }

  const eventText = [event.title, event.details, event.condition].filter(Boolean).join('\n');
  const mentionedCharacters = characters.filter((character) => textMentionsCharacter(eventText, character));
  return mentionedCharacters.length === 1 ? mentionedCharacters[0] : characters[0];
}

type PreviewImageState = {
  image: ChatImageAttachment;
};

function App() {
  markUiEvent('app.render', { phase: 'start' });
  useLayoutEffect(() => { markUiEvent('app.commit', { phase: 'layout' }); });
  useEffect(() => { markUiEvent('app.commit', { phase: 'effects' }); });
  const npcLibrary = useNpcLibrary();
  const [npcCandidates, setNpcCandidates] = useState<NpcCandidate[]>([]);
  const [npcCaptureBusy, setNpcCaptureBusy] = useState(false);
  const [npcCaptureError, setNpcCaptureError] = useState<string | null>(null);
  const [characterRemoval, setCharacterRemoval] = useState<{ nodeId: string; characterId: string } | null>(null);
  const editedNpcSnapshotRef = useRef<import('./characters/npcParticipants').NpcParticipantSnapshots[string] | undefined>(undefined);
  const [characterAssistantEntry, setCharacterAssistantEntry] = useState<import('./characters/npcLibrary').NpcLibraryEntry | undefined>();
  const [showCharacterAssistant, setShowCharacterAssistant] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>(createInitialNodes());
  const [edges, setEdges, onEdgesChange] = useEdgesState(createInitialEdges());
  const nodesRef = useRef(nodes);
  const commitNodes = useCallback((nextNodes: WorkflowNode[]) => {
    nodesRef.current = nextNodes;
    setNodes(nextNodes);
  }, [setNodes]);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  // Reuse content for position-only changes without an extra render-phase
  // state update on every runtime node patch.
  const [selectNodeViewSnapshot] = useState(createNodeViewSnapshot);
  const nodeViewNodes = selectNodeViewSnapshot(nodes);
  const [showWelcome, setShowWelcome] = useState(() => {
    return window.localStorage.getItem('rpgraph.welcomeSeen') !== 'true';
  });
  // The first-run guide explains the workflow view, so Big Screen defers it
  // until that view is entered. Opening it from the brand shows it anywhere.
  const [welcomeRequested, setWelcomeRequested] = useState(false);
  const {
    connections,
    setConnections,
    defaultConnectionId,
    setDefaultConnectionId,
    englishProcessingEnabled,
    setEnglishProcessingEnabled,
    inputTranslationOnlyEnabled,
    setInputTranslationOnlyEnabled,
    displayLanguage,
    setDisplayLanguage,
    tokenEstimateBytesPerToken,
    setTokenEstimateBytesPerToken,
    autoCalibrateTokenEstimate,
    setAutoCalibrateTokenEstimate,
    calibratedTokenBytesPerToken,
    setCalibratedTokenBytesPerToken,
    workflowSettingsValues,
    setWorkflowSettingsValues,
    promptActionCustomPresets,
    setPromptActionCustomPresets,
    promptActionSettings,
    setPromptActionSettings,
    promptTextCustomPresets,
    refusedNpcCandidates,
    setRefusedNpcCandidates,
    npcSetSelectionByStorybook,
    setNpcSetSelectionByStorybook,
    setPromptTextCustomPresets,
    promptPresets,
    setPromptPresets,
    activePromptPresetId,
    setActivePromptPresetId,
    textEffects,
    setTextEffects,
    chatTextBrightness,
    setChatTextBrightness,
    chatColorIntensity,
    setChatColorIntensity,
    chatMessageAvatarSize,
    setChatMessageAvatarSize,
    appMessageAvatarsEnabled,
    setAppMessageAvatarsEnabled,
    chatMessageAvatarsEnabled,
    setChatMessageAvatarsEnabled,
    chatTextSize,
    setChatTextSize,
    phoneChatTextSize,
    setPhoneChatTextSize,
    phoneDesktopLayout,
    setPhoneDesktopLayout,
    phoneDesktopIconSize,
    setPhoneDesktopIconSize,
    phoneStatusBarEnabled,
    setPhoneStatusBarEnabled,
    chatGpdSidebarOpen,
    setChatGpdSidebarOpen,
    chatGpdSidebarWidth,
    setChatGpdSidebarWidth,
    phoneAppListScales,
    setPhoneAppListScales,
    bigScreenPhoneAppListScales,
    setBigScreenPhoneAppListScales,
    chatGpdModel,
    setChatGpdModel,
    smoothChatAutoScrollEnabled,
    setSmoothChatAutoScrollEnabled,
    smoothChatAutoScrollMinSpeed,
    setSmoothChatAutoScrollMinSpeed,
    thoughtTextStyle,
    setThoughtTextStyle,
    rpDateTimeFormat,
    setRpDateTimeFormat,
    rpWeekdayLanguage,
    setRpWeekdayLanguage,
    chatPanelWidth: storedChatPanelWidth,
    setChatPanelWidth: setStoredChatPanelWidth,
    bigScreenPanelWidth: storedBigScreenPanelWidth,
    setBigScreenPanelWidth: setStoredBigScreenPanelWidth,
    bigScreenPhoneWidth: storedBigScreenPhoneWidth,
    setBigScreenPhoneWidth: setStoredBigScreenPhoneWidth,
    chatPhoneWidth: storedChatPhoneWidth,
    setChatPhoneWidth: setStoredChatPhoneWidth,
    settingsLoadComplete,
    settingsStatus,
    glassDesignEnabled,
    setGlassDesignEnabled,
    glassDesignOpacity,
    setGlassDesignOpacity,
    nodeTextSize,
    setNodeTextSize,
    uiScale,
    setUiScale,
    retryFormatErrorsEnabled,
    setRetryFormatErrorsEnabled,
    dialogueVoiceMode,
    setDialogueVoiceMode,
    dialogueNarratorProviderId,
    setDialogueNarratorProviderId,
    dialogueCloneVoiceProviderId,
    setDialogueCloneVoiceProviderId,
    edgeCharacterPickerHintSeen,
    setEdgeCharacterPickerHintSeen,
    aiInitiativeUsed,
    setAiInitiativeUsed,
    phoneNotificationSwitchHintSeen,
    setPhoneNotificationSwitchHintSeen,
    defaultCharacterExportDestination,
    setDefaultCharacterExportDestination,
    autoInventoryEnabled,
    setAutoInventoryEnabled,
    autoNpcCaptureEnabled,
    setAutoNpcCaptureEnabled,
    autoWhatsUpContactsEnabled,
    setAutoWhatsUpContactsEnabled,
    modelAssignments,
    setModelAssignments,
  } = useAppSettings();
  const {
    appliedUiScale,
    minUiScale: minimumAllowedUiScale,
    maxUiScale: allowedUiScale,
    changeUiScale,
  } = useUiScaling(uiScale, setUiScale);
  const activeTokenEstimateBytesPerToken = validEstimatedTokenBytesPerToken(
    autoCalibrateTokenEstimate
      ? calibratedTokenBytesPerToken ?? tokenEstimateBytesPerToken
      : tokenEstimateBytesPerToken,
  );
  function isLlmConnection(connection: ConnectionPreset) {
    return connection.kind !== 'comfyui';
  }
  function firstLlmConnection(connectionsToSearch = connections) {
    return connectionsToSearch.find(isLlmConnection) ?? defaultConnection;
  }
  const llmConnectionIds = useMemo(
    () => new Set(connections.filter(isLlmConnection).map((connection) => connection.id)),
    [connections],
  );
  const modelFallbackConnectionId = llmConnectionIds.has(defaultConnectionId)
    ? defaultConnectionId
    : firstLlmConnection().id;
  const assistantConnectionId = resolveSlotConnectionId(
    modelAssignments,
    assistantsModelSlotKey,
    llmConnectionIds,
    modelFallbackConnectionId,
  );
  const helperConnectionId = resolveTierConnectionId(
    modelAssignments,
    'helper',
    llmConnectionIds,
    modelFallbackConnectionId,
  );
  const laptopBrowserConnectionId = resolveSlotConnectionId(
    modelAssignments,
    'laptop-browser',
    llmConnectionIds,
    modelFallbackConnectionId,
  );
  const assignModelSlot = useCallback((key: string, connectionId: string | undefined) => {
    setModelAssignments((current) =>
      assignSlotConnection(current, key, connectionId, llmConnectionIds, modelFallbackConnectionId),
    );
  }, [llmConnectionIds, modelFallbackConnectionId, setModelAssignments]);
  const assignNodeModel = useCallback((nodeType: WorkflowNodeData['nodeType'], connectionId: string) => {
    const slot = modelSlotForNode(nodeType);
    if (slot) {
      assignModelSlot(slot.key, connectionId);
    }
  }, [assignModelSlot]);
  const assignModelTier = useCallback((tier: ModelTier, connectionId: string, clearOverrides = true) => {
    setModelAssignments((current) => {
      // Pin both tiers first so changing one never moves the other through the shared fallback.
      const pinned: ModelAssignments = {
        ...current,
        main: resolveTierConnectionId(current, 'main', llmConnectionIds, modelFallbackConnectionId),
        helper: resolveTierConnectionId(current, 'helper', llmConnectionIds, modelFallbackConnectionId),
      };
      return assignTierConnection(pinned, tier, connectionId, clearOverrides);
    });
    if (tier === 'main') {
      setDefaultConnectionId(connectionId);
    }
  }, [llmConnectionIds, modelFallbackConnectionId, setDefaultConnectionId, setModelAssignments]);
  const activeModelSlotKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const node of nodeViewNodes) {
      const slot = modelSlotForNode(node.data.nodeType);
      if (slot) {
        keys.add(slot.key);
      }
    }
    return keys;
  }, [nodeViewNodes]);
  const connectionHasVision = useCallback((connectionId?: string) => {
    const connection = connections.find(
      (entry) => entry.id === (connectionId ?? defaultConnectionId),
    );
    return !!connection && isLlmConnection(connection) && !!connection.vision;
  }, [connections, defaultConnectionId]);
  const nodeHasVision = useCallback((node: WorkflowNode) => {
    return node.data.kind === undefined && connectionHasVision(node.data.connectionId);
  }, [connectionHasVision]);
  function nodeCanUseUploadedImages(node: WorkflowNode) {
    return (
      node.data.kind === undefined &&
      (
        node.data.nodeType === 'llm-prompt' ||
        node.data.nodeType === 'llm-prompt-switch' ||
        node.data.nodeType === 'custom'
      )
    );
  }
  const imageUploadVisionEnabled = useMemo(
    () => nodeViewNodes.some((node) => nodeCanUseUploadedImages(node) && nodeHasVision(node)),
    [nodeHasVision, nodeViewNodes],
  );
  const referenceImageOptions = useMemo(
    () => ({ ...fixedReferenceImageOptions, enabled: imageUploadVisionEnabled }),
    [imageUploadVisionEnabled],
  );
  const {
    definitions: settingsValueDefinitions,
    definitionsRef: settingsValueDefinitionsRef,
    resolvedValues: resolvedWorkflowSettingsValues,
    valuesRef: workflowSettingsValuesRef,
    replaceValues: replaceWorkflowSettingsValues,
    valuesForGraph: workflowSettingsValuesForGraph,
    changeValue: changeWorkflowSettingsValue,
    setValuesFromCommands: setWorkflowVariablesFromCommands,
    addValue: addWorkflowSettingsValue,
    renameValue: renameWorkflowSettingsValue,
    removeValue: removeWorkflowSettingsValue,
  } = useWorkflowVariables({
    nodes: nodeViewNodes,
    edges,
    values: workflowSettingsValues,
    setValues: setWorkflowSettingsValues,
    setNodes,
  });
  const [draft, setDraft] = useState('');
  const [draftCommands, setDraftCommands] = useState<CommandInputCommand[]>([]);
  const [draftImages, setDraftImages] = useState<ChatImageAttachment[]>([]);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [previewImage, setPreviewImage] = useState<PreviewImageState | null>(null);
  const {
    isRunning,
    setIsRunning,
    isPaused,
    setIsPaused,
    runLlmReport,
    setRunLlmReport,
    showRunLlmReport,
    setShowRunLlmReport,
    runDurationMs,
    setRunDurationMs,
    runHistory,
    setRunHistory,
    activeRunRef,
    activeRunId,
    setActiveRunId,
    lastRunDebugRef,
    activeRunCancelReasonRef,
    runCancelRequestedRef,
    activeRunLlmReportRef,
    pendingRunRestartRef,
    runStartTimeRef,
    runEndTimeRef,
    runStartTimeMs,
    setRunStartTimeMs,
    cancelCurrentRun,
  } = useRunLifecycle();
  const autoplayGraphRunRef = useRef<((request: AutoplayRunRequest) => Promise<boolean>) | null>(null);
  const requestAutoplayRun = useCallback(
    (request: AutoplayRunRequest) => autoplayGraphRunRef.current?.(request) ?? Promise.resolve(false),
    [],
  );
  const autoplay = useAutoplay({
    isRunning,
    runAutoplay: requestAutoplayRun,
  });
  const [characterDropdownOpen, setCharacterDropdownOpen] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [showBenchmarks, setShowBenchmarks] = useState(false);
  const [webServerStatus, setWebServerStatus] = useState<WebServerStatusData>({
    running: false,
    port: 3040,
    host: '0.0.0.0',
    autoStart: false,
    ips: [],
    url: '',
    localUrl: '',
  });
  const [showWebServerDialog, setShowWebServerDialog] = useState(false);
  const [showInventoryDialog, setShowInventoryDialog] = useState(false);
  const [showPromptPresetsDialog, setShowPromptPresetsDialog] = useState(false);
  const activePromptPreset = useMemo(
    () => promptPresets.find((entry) => entry.id === activePromptPresetId),
    [promptPresets, activePromptPresetId],
  );
  const [inventoryCharacterId, setInventoryCharacterId] = useState<string | null>(null);
  const [inventoryInitialTab, setInventoryInitialTab] = useState<'inventory' | 'wallet'>('inventory');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileDockMoreOpen, setMobileDockMoreOpen] = useState(false);
  // The desktop "Play as" dropdown lives in a header big screen mode hides, so on
  // a phone this sheet is the only place a character can be chosen.
  const [mobileCharacterPickerOpen, setMobileCharacterPickerOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') return window.matchMedia('(max-width: 900px)').matches;
    return window.innerWidth <= 900;
  });
  const sidebarTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleSidebarTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (touch) sidebarTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleSidebarTouchMove = (e: React.TouchEvent) => {
    if (!sidebarTouchStartRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    const deltaX = touch.clientX - sidebarTouchStartRef.current.x;
    const deltaY = touch.clientY - sidebarTouchStartRef.current.y;
    if (deltaX < -45 && Math.abs(deltaX) > Math.abs(deltaY)) {
      setMobileSidebarOpen(false);
      sidebarTouchStartRef.current = null;
    }
  };

  const handleSidebarTouchEnd = () => {
    sidebarTouchStartRef.current = null;
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(max-width: 900px)');
      const onChange = (event: MediaQueryListEvent) => {
        setIsMobile(event.matches);
        if (!event.matches) setMobileDockMoreOpen(false);
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
      }
      mq.addListener(onChange);
      return () => mq.removeListener(onChange);
    }
    const handleResize = () => {
      const next = window.innerWidth <= 900;
      setIsMobile(next);
      if (!next) setMobileDockMoreOpen(false);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!mobileDockMoreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDockMoreOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileDockMoreOpen]);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileSidebarOpen]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const updateVisualViewport = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const keyboardOffset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--keyboard-offset', `${Math.round(keyboardOffset)}px`);
      document.documentElement.style.setProperty('--visual-viewport-height', `${Math.round(vv.height)}px`);
      // An on-screen keyboard leaves ~450px of height; the dock's second row
      // would eat a quarter of it, so it steps aside while typing. The 120px
      // threshold keeps Safari's collapsing toolbar from tripping this.
      document.body.classList.toggle('keyboard-open', keyboardOffset > 120);
    };
    window.visualViewport.addEventListener('resize', updateVisualViewport);
    window.visualViewport.addEventListener('scroll', updateVisualViewport);
    updateVisualViewport();
    return () => {
      window.visualViewport?.removeEventListener('resize', updateVisualViewport);
      window.visualViewport?.removeEventListener('scroll', updateVisualViewport);
    };
  }, []);

  // The mobile dock wraps onto a second row when its controls cannot fit one,
  // so the space the chat reserves for it has to follow its measured height
  // rather than a fixed 72px, or the extra row covers the last messages.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    const root = document.documentElement;
    let rail: Element | null = null;
    const sizeObserver = new ResizeObserver(() => {
      if (!rail) return;
      // Only ever publish a real measurement. While the keyboard hides the
      // dock, CSS overrides this to 0 on body.keyboard-open, which avoids
      // depending on the observer firing again as the dock comes back.
      const height = Math.round(rail.getBoundingClientRect().height);
      if (height > 0) root.style.setProperty('--mobile-dock-height', `${height}px`);
    });
    const attach = () => {
      const next = document.querySelector('.big-screen-rail');
      if (next === rail) return;
      if (rail) sizeObserver.unobserve(rail);
      rail = next;
      if (rail) sizeObserver.observe(rail);
      else root.style.removeProperty('--mobile-dock-height');
    };
    attach();
    const treeObserver = new MutationObserver(attach);
    treeObserver.observe(document.body, { childList: true, subtree: true });
    return () => {
      treeObserver.disconnect();
      sizeObserver.disconnect();
      root.style.removeProperty('--mobile-dock-height');
    };
  }, []);

  // P1-3: Progressive fallback for browsers / iOS < 15.4 without CSS :has() support.
  // Keeps body.modal-open synchronized whenever any .dialog-backdrop is mounted.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    const syncModalClass = () => {
      const hasModal = Boolean(document.querySelector('.dialog-backdrop'));
      document.body.classList.toggle('modal-open', hasModal);
    };
    syncModalClass();
    const observer = new MutationObserver(syncModalClass);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      document.body.classList.remove('modal-open');
    };
  }, []);
  const [textDialogNodeId, setTextDialogNodeId] = useState<string | null>(null);
  const [textDialogView, setTextDialogView] =
      useState<
        | 'text'
        | 'output-highlighting'
        | 'character-stats-context'
        | 'character-stats-response'
        | 'character-stats-prompts'
        | 'character-stats-chart'
        | 'history-time-response'
        | 'event-manager-response'
        | 'event-manager-appointments'
        | 'lorebook-editor'
        | 'lorebook-inspector'
        | 'story-memory'
        | 'character-memory'
      >('text');
  const [jsonDialogNodeId, setJsonDialogNodeId] = useState<string | null>(null);
  const [storybookEditorNodeId, setStorybookEditorNodeId] = useState<string | null>(null);
  const [nodeAssistantNodeId, setNodeAssistantNodeId] = useState<string | null>(null);
  const [nodeAssistantHistories, setNodeAssistantHistories] = useState<Record<string, AssistantChatMessage[]>>({});
  const [workflowAssistantOpen, setWorkflowAssistantOpen] = useState(false);
  const [workflowAssistantMessages, setWorkflowAssistantMessages] = useState<AssistantChatMessage[]>([]);
  const [outputFormatHelpKind, setOutputFormatHelpKind] =
    useState<OutputFormatHelpKind | null>(null);
  const [chatWidth, setChatWidth] = useState(defaultChatPanelWidth);
  const [isChatPanelOpen, setIsChatPanelOpen] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  // Most players use Big Screen, so every app start opens in it.
  const [bigScreenMode, setBigScreenMode] = useState(true);
  const [bigScreenWidth, setBigScreenWidth] = useState(defaultBigScreenPanelWidth);
  const [bigScreenPhoneWidth, setBigScreenPhoneWidth] = useState(defaultBigScreenPhoneWidth);
  const bigScreenWidthRef = useRef(bigScreenWidth);
  const bigScreenPhoneWidthRef = useRef(bigScreenPhoneWidth);
  const [chatPhoneWidth, setChatPhoneWidth] = useState(defaultChatPhoneWidth);
  const chatPhoneWidthRef = useRef(chatPhoneWidth);
  const [isPhoneResizing, setIsPhoneResizing] = useState(false);
  const [showDeletedNodeRestoreButton, setShowDeletedNodeRestoreButton] = useState(false);
  const [activeWorkflowProtection, setActiveWorkflowProtection] = useState<'plain' | 'encrypted'>('plain');
  const workflowFromRpSaveRef = useRef(false);
  const [activeStorybookProtection, setActiveStorybookProtection] = useState<'plain' | 'encrypted'>('plain');
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<WorkflowNode> | null>(null);
  const flowInstanceRef = useRef<ReactFlowInstance<WorkflowNode> | null>(null);
  const activeStorybookFileNamesForSets = useMemo(
    () =>
      [
        ...new Set(
          nodes
            .filter(isStorybookSourceNode)
            .flatMap((node) => (node.data.storybookFileName ? [node.data.storybookFileName] : [])),
        ),
      ].sort(),
    [nodes],
  );
  const activeNpcSetKey = useMemo(
    () => storybookNpcSetKey(activeStorybookFileNamesForSets, nodes),
    [activeStorybookFileNamesForSets, nodes],
  );
  const activeNpcSetLabel = useMemo(
    () => storybookNpcSetDisplayName(activeStorybookFileNamesForSets, nodes),
    [activeStorybookFileNamesForSets, nodes],
  );
  const activeNpcSetSelection = useMemo(
    () =>
      normalizeStorybookNpcSetSelection(
        npcSetSelectionByStorybook[activeNpcSetKey],
        npcLibrary.snapshot?.sets,
      ),
    [npcSetSelectionByStorybook, activeNpcSetKey, npcLibrary.snapshot?.sets],
  );
  const updateActiveNpcSetSelection = useCallback(
    (next: StorybookNpcSetSelection) => {
      setNpcSetSelectionByStorybook((current) => ({
        ...current,
        [activeNpcSetKey]: next,
      }));
    },
    [activeNpcSetKey, setNpcSetSelectionByStorybook],
  );
  const scopedNpcLibrarySnapshot = useMemo(
    () => filterNpcLibrarySnapshotForSelection(npcLibrary.snapshot, activeNpcSetSelection),
    [npcLibrary.snapshot, activeNpcSetSelection],
  );
  const npcParticipants = useNpcParticipants(nodesRef, scopedNpcLibrarySnapshot, setNodes);
  // External sources are selected per active Storybook; prepared, RP-pinned entries come from the participants runtime.
  const effectiveNpcLibrary = npcParticipants.library();
  const activeStorybookFileNamesKey = npcParticipants.activeStorybookFileNames().join('\u0000');
  const setNpcLibraryActiveStorybooks = npcLibrary.setActiveStorybooks;
  useEffect(() => {
    setNpcLibraryActiveStorybooks(activeStorybookFileNamesKey ? activeStorybookFileNamesKey.split('\u0000') : []);
  }, [activeStorybookFileNamesKey, setNpcLibraryActiveStorybooks]);
  useEffect(() => { markUiEvent('run.state', { isRunning }); }, [isRunning]);
  const lifecycleRunningRef = useRef(isRunning);
  useEffect(() => { lifecycleRunningRef.current = isRunning; }, [isRunning]);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const characterDropdownRef = useRef<HTMLDivElement | null>(null);
  const {
    messageStream,
    messages,
    setMessages,
    messagesRef,
    turns,
    setTurns,
    turnsRef,
    turnCheckpoints,
    setTurnCheckpoints,
    turnCheckpointsRef,
    nextMessageIdRef,
    activeTurnCollectorRef,
    appendMessage,
    updateMessage,
    replaceMessages,
    updateHistoryMessageTimes,
    updatePhoneImageDescriptions,
    removeMessage,
    replaceLastTurnCreatedPhoneNote,
    removeLastTurnCreatedPhoneNote,
    applyTurnRuntime,
    applyTurnCheckpointRuntime,
    removeTurnCheckpoint,
    commitCollectedTurn,
    commitLocalAppTurn,
    appendMessageToCommittedTurn,
  } = useTurnRecordState({
    appCharacters: npcParticipants.characters,
    captureNpcMessages: npcParticipants.captureMessages,
    reconcileNpcMessages: npcParticipants.reconcileMessages,
    nodesRef,
    setNodes,
    workflowVariablesRef: workflowSettingsValuesRef,
    setWorkflowVariables: replaceWorkflowSettingsValues,
  });
  const storeMessageVoiceClip = useCallback((messageId: number, clip: MessageVoiceClip) => {
    const existingMessage = messagesRef.current.find((message) => message.id === messageId);
    if (!existingMessage) {
      return;
    }
    const existingClips = existingMessage.voiceClips ?? [];
    if (existingClips.some((entry) =>
      entry.speakerName === clip.speakerName &&
      entry.text === clip.text &&
      entry.source === clip.source
    )) {
      return;
    }
    updateMessage(messageId, {
      voiceClips: [...existingClips, clip],
    });
  }, [messagesRef, updateMessage]);
  const {
    turnTraces,
    recordTurnTrace,
    removeTurnTracesForTurn,
    clearTurnTraces,
  } = useTurnTraceState();
  const notifySystemRef = useRef<(level: 'info' | 'warning' | 'error', message: string) => void>(() => {});
  const storybookContentNodes = useStorybookContentNodes(nodeViewNodes);
  // findChatEndpoints only filters to storybook-source nodes for this destructured
  // field (its inputNode/outputNode are unused here), so the already-stable,
  // narrower storybookContentNodes can stand in for nodeViewNodes: a keystroke in
  // an unrelated node no longer produces a new characterStorybookNodes reference.
  const { characterStorybookNodes } = useMemo(() => findChatEndpoints(storybookContentNodes), [storybookContentNodes]);
  const storybooksByNodeId = useMemo(() => {
    return new Map(
      storybookContentNodes.flatMap((node) => {
        if (!isStorybookSourceNode(node) || !node.data.storybookJson) {
          return [];
        }
        try {
          const storybook = parseRpStorybookJson(node.data.storybookJson);
          return [[node.id, storybook] as const];
        } catch {
          return [];
        }
      }),
    );
  }, [storybookContentNodes]);
  const {
    panelSessionRevision,
    resetPanelSession,
    chatPanelView,
    selectChatPanelView,
    selectPhonePanelView,
    laptopAvailable,
    selectLaptopPanelView,
    phoneAvailable,
    cyclePhoneNotificationOwner,
    setSelectedCharacterId,
    selectedCharacter,
    narratorSelected,
    storyCharacters,
    playerCharacters,
    phoneCharacters,
    characterColors,
    characterColorSlots,
    characterActivity,
    setCharacterColorSlots,
    characterColorStyle,
    viewedPhoneCharacter,
    phoneGalleryImages,
    selectChatCharacter,
    rememberChatCharacter,
    openPhoneConversation,
    phoneContacts,
    selectedPhoneContact,
    phoneSenderAccountId,
    viewedPhoneAliasInUse,
    phoneWritesAsAlias,
    phoneSenderUnknownToContact,
    setPhoneWritesAsAlias,
    openPhoneContact,
    switchActivePlayer,
    selectedPhoneConversation,
    selectedPhoneDividerAfterId,
    eventManagerAvailable,
    upcomingEvents,
    selectedEvent,
    selectedEventId,
    setSelectedEventId,
    closeEvent,
    cancelEvent,
    addEvent,
    highlightedEventIds,
    unreadPhoneConversations,
    unreadPhoneNotificationCount,
    viewedPhoneHasNotifications,
    unreadPhoneSwitchName,
    openUnreadPhoneConversation,
    openEmbeddedPhoneMessage,
    openEmbeddedSocialMessage,
    openSocialPost,
    socialPostOpenRequest,
    socialDirectMessageOpenRequest,
    socialImageById,
    socialLikesByAccount,
    setSocialLikesByAccount,
    socialDirectoryUsers,
    dynamicSocialUsers,
    setDynamicSocialUsers,
    socialConnectionsByCharacter,
    interactedCharacterIds,
    persistedSocialConnectionsByCharacter,
    savedSocialConnectionsByCharacter,
    setSocialConnectionsByCharacter,
    addSocialConnection,
    accountLinkContext,
    phoneNotesByCharacter,
    setPhoneNotesByCharacter,
    devicesByCharacter,
    setDevicesByCharacter,
    chatGpdChatsByCharacter,
    setChatGpdChatsByCharacter,
    toggleSocialLike,
    onlyFriendsPurchasesByCharacter,
    setOnlyFriendsPurchasesByCharacter,
    unlockOnlyFriendsPost,
    unreadEventCount,
    unreadChatCount,
    unreadBankingCount,
    markViewedBankingSeen,
    phoneAppNotificationCounts,
    markViewedPhoneAppSeen,
    markViewedSocialDmSeen,
    unreadSocialDirectMessages,
    phoneAppSeenByCharacter,
    setPhoneAppSeenByCharacter,
    phoneAuthorBadgesEnabled,
    changePhoneAuthorBadgesEnabled,
    chatReadsPhoneAppsEnabled,
    changeChatReadsPhoneAppsEnabled,
    autoTurnDisabled,
    autoTurnTitle,
    autoTurnLabel,
    phoneInitiativeAutoTurn,
    phoneScreen,
    setPhoneScreen,
    switchPlayerDisabled,
    switchPlayerTitle,
    highlightedPhoneMessage,
    phoneSeenByConversation,
    setPhoneSeenByConversation,
    bankingSeenByCharacter,
    setBankingSeenByCharacter,
    bankingContactsByCharacter,
    setBankingContactsByCharacter,
    addBankingContact,
    markSelectedPhoneConversationSeen,
    phoneHomeRequestId,
    phoneAppOpenRequest,
    phoneBanners,
    openPhoneBanner,
    phoneDividerAfterByConversation,
    setPhoneDividerAfterByConversation,
    openedPhoneConversationKey,
    setOpenedPhoneConversationKey,
    phoneReplyToMessage,
    selectPhoneReply,
    clearPhoneReply,
    phoneDraft,
    setPhoneDraft,
    phoneDraftCommands,
    setPhoneDraftCommands,
    phoneImages,
    setPhoneImages,
    showPhoneEmojiPicker,
    setShowPhoneEmojiPicker,
    recentlyUsedEmojis,
    setRecentlyUsedEmojis,
    setRecentChatCharacterIds,
    chatThreadRef,
    phoneImageInputRef,
    phoneEmojiPickerRef,
    phoneThreadRef,
    scrollPhoneThreadToBottom,
    scrollChatThreadToBottomIfFollowing,
    smoothChatAutoScrollActive,
    selectPhoneReplyFromComposer,
    selectPhoneGalleryImageFromComposer,
    selectPhoneEmoji,
  } = useRoleplayPanelRuntime({
    appCharacters: npcParticipants.characters(),
    captureNpcParticipants: npcParticipants.capture,
    nodeViewNodes,
    nodesRef,
    messages,
    turns,
    storybooksByNodeId,
    characterStorybookNodeCount: characterStorybookNodes.length,
    imageUploadVisionEnabled,
    englishProcessingEnabled,
    smoothChatAutoScrollEnabled,
    smoothChatAutoScrollMinSpeed,
    isRunning,
    commitNodes,
    replaceMessages,
    notifySystem: (level, message) => notifySystemRef.current(level, message),
  });
  const bigScreenTablet = bigScreenMode && chatPanelView === 'phone';
  // Big Screen and the side drawer keep separate app list widths.
  const phoneAppListScaleContext = useMemo(() => {
    const setScales = bigScreenMode ? setBigScreenPhoneAppListScales : setPhoneAppListScales;
    return {
      scales: bigScreenMode ? bigScreenPhoneAppListScales : phoneAppListScales,
      defaultScales: bigScreenMode ? defaultBigScreenPhoneAppListScales : defaultPhoneAppListScales,
      onScaleChange: (app: PhoneAppListId, scale: number) =>
        setScales((current) => ({ ...current, [app]: scale })),
    };
  }, [
    bigScreenMode,
    bigScreenPhoneAppListScales,
    phoneAppListScales,
    setBigScreenPhoneAppListScales,
    setPhoneAppListScales,
  ]);
  const bigScreenPlayerName = narratorSelected
    ? narratorSpeakerName
    : selectedCharacter?.name ?? 'No character';
  const bigScreenColumnWidth = bigScreenTablet ? bigScreenPhoneWidth : bigScreenWidth;
  const bigScreenEdgeWidth = bigScreenTablet ? bigScreenTabletBezelWidth : bigScreenChatEdgeWidth;
  // The rail stays beside the wider of the two views so switching views does not move it.
  const bigScreenRailOffset = Math.max(
    bigScreenWidth / 2 + bigScreenChatEdgeWidth,
    bigScreenPhoneWidth / 2 + bigScreenTabletBezelWidth,
  );
  const usedStorybookImageIds = useMemo(
    () => storybookImageIdsUsedByMessages(messages),
    [messages],
  );
  // The preview of attached reference images follows the open conversation,
  // matching the scope the next run in this view will use.
  const referenceImageScope = chatPanelView !== 'phone'
    ? rpReferenceImageScope
    : phoneScreen === 'whatsup' && viewedPhoneCharacter && selectedPhoneContact
      ? phoneReferenceImageScope(viewedPhoneCharacter.name, selectedPhoneContact.character.name)
      : unknownConversationReferenceImageScope;
  const scopedReferenceImageOptions = useMemo(
    () => ({ ...referenceImageOptions, scope: referenceImageScope }),
    [referenceImageOptions, referenceImageScope],
  );
  const {
    contextualImageIds: contextualReferenceImageIds,
    selectedImageIds: selectedReferenceImageIds,
    nextTurnOptions: nextTurnReferenceImageOptions,
    optionsForRun: referenceImageOptionsForRun,
    toggleSelectedImage: toggleReferenceImage,
    retainMessageImages: retainReplyReferenceImages,
    clearSelectedImages: clearTemporaryReferenceImages,
  } = useNextTurnReferenceImages({
    messages,
    nodes: nodeViewNodes,
    options: scopedReferenceImageOptions,
    replyToMessage: phoneReplyToMessage,
  });
  const pendingViewport = useRef<WorkflowFile['viewport']>(undefined);
  const pendingFitView = useRef(false);
  const uniqueId = () => randomId();
  const {
    systemLog,
    systemLogCounts,
    systemLogBadgeCount,
    visibleLogEntry,
    showSystemLog,
    setShowSystemLog,
    notifySystem,
    clearSystemLog,
    resetSystemLog,
  } = useSystemLog();
  useEffect(() => {
    notifySystemRef.current = notifySystem;
  }, [notifySystem]);

  useEffect(() => {
    void window.rpgraph?.webServer?.getStatus?.().then((status) => {
      if (status) setWebServerStatus(status);
    });
  }, []);

  const handleStartWebServer = useCallback(async (port: number, options?: { rotateToken?: boolean }) => {
    const status = await window.rpgraph?.webServer?.start?.({ port, host: '0.0.0.0', ...options });
    if (status) {
      setWebServerStatus(status);
      notifySystem(
        'info',
        options?.rotateToken
          ? `Web server pairing token reset on ${status.url}`
          : `Web server online: ${status.url}`,
      );
    }
  }, [notifySystem]);

  const handleStopWebServer = useCallback(async () => {
    await window.rpgraph?.webServer?.stop?.();
    const status = await window.rpgraph?.webServer?.getStatus?.();
    if (status) {
      setWebServerStatus(status);
      notifySystem('info', 'Web server stopped.');
    }
  }, [notifySystem]);
  markUiEvent('app.render', { phase: 'chatRuntimeEnd' });
  const activeCharacterNameDiagnostics = npcParticipants.registry().diagnostics.filter((diagnostic) =>
    diagnostic.code === 'shadowed-character-name' || diagnostic.code === 'duplicate-character-name');
  const activeCharacterNameDiagnosticSignature = JSON.stringify(activeCharacterNameDiagnostics.map((diagnostic) =>
    diagnostic.message));
  const previousCharacterNameDiagnosticSignatureRef = useRef('[]');
  useEffect(() => {
    if (activeCharacterNameDiagnosticSignature === previousCharacterNameDiagnosticSignatureRef.current) return;
    previousCharacterNameDiagnosticSignatureRef.current = activeCharacterNameDiagnosticSignature;
    (JSON.parse(activeCharacterNameDiagnosticSignature) as string[]).forEach((message) =>
      notifySystem('warning', message));
  }, [activeCharacterNameDiagnosticSignature, notifySystem]);
  const replaceCurrentChatWithOpeningHistoryRef = useRef(false);
  const {
    updateRuntimeNode,
    updateLlmNodeActive,
    recordNodeLlmCall,
    clearAllRunActiveTimers,
  } = useRuntimeNodePatching({
    nodesRef,
    commitNodes,
    activeRunRef,
    activeRunLlmReportRef,
    setRunLlmReport,
    openingHistorySignature: storybookOpeningHistorySignature,
    onStorybookOpeningHistoryChanged: syncOpeningHistoryFromNodes,
    replaceCurrentChatWithOpeningHistoryRef,
  });
  const {
    showConnections,
    comfyPreview,
    setComfyPreview,
    editingConnection,
    connectionDraftPending,
    availableConnectionModels,
    chatgptModelsByProfileId,
    selectChatGPTProfile,
    refreshChatGPTConnections,
    availableComfyModels,
    comfyWorkflowInspection,
    connectionStatus,
    providerHealthById,
    imageAssistantModelStateById,
    comfyProviderActionActive,
    voiceGenerationActive,
    lmStudioModelActionActive,
    ollamaModelActionActive,
    editingConnectionCapabilities,
    editingConnectionArchitecture,
    editingConnectionReasoning,
    editingConnectionSupportedVoices,
    editingConnectionSupportedParameters,
    comfyWorkflowRepairStatus,
    comfyWorkflowRepairReady,
    comfyWorkflowRepairInspection,
    modelCapabilitiesSourceLabel,
    openConnectionManager,
    openOpenRouterTtsSetup,
    closeConnectionManager,
    selectConnection,
    newConnection,
    applyProviderPreset,
    applyComfyConnectionRole,
    editConnection,
    loadConnectionModels,
    deleteConnection,
    checkConnectionModels,
    loadComfyModelLists,
    connectionFromEditingConnection,
    selectBundledComfyWorkflow,
    confirmComfyWorkflowSetup,
    repairComfyWorkflow,
    applyComfyWorkflowRepair,
    generateComfyTestImage,
    unloadComfyModels,
    loadLmStudioModel,
    unloadLmStudioModels,
    loadOllamaModel,
    unloadOllamaModels,
    loadLlamaCppModel,
    unloadLlamaCppModels,
    unloadAllProviderModelsForClose,
    applyConnectionToModelTier,
    checkProviderConnection,
    checkProviderConnectionById,
    loadCharacterComfyLoras,
    generateCharacterComfyPreview,
    generateImageAssistantImages,
    prepareImageAssistantLlmProvider,
    setImageAssistantLlmModelLoaded,
    unloadImageAssistantComfyModel,
    refreshImageAssistantModelState,
    generateCharacterVoicePreview,
    unloadCharacterComfyModels,
    resolveConnection,
  } = useProviderConnections({
    connections,
    setConnections,
    defaultConnectionId,
    setDefaultConnectionId,
    settingsLoadComplete,
    isRunning,
    notifySystem,
    onAssignModelTier: assignModelTier,
  });
  const narratorProviderOptions = connections.flatMap((connection) => {
    const status = providerHealthById[connection.id]?.status ?? 'unknown';
    if (isComfyVoiceConnection(connection) && connection.comfyNarratorVoice?.dataUrl) {
      return [{ value: connection.id, label: `${connection.label} — ComfyUI narrator`, status }];
    }
    const capabilities = providerHealthById[connection.id]?.capabilities;
    if (
      (isOpenRouterConnection(connection) || isGeminiConnection(connection)) &&
      capabilities?.voice === true &&
      capabilities.text !== true &&
      connection.ttsVoice
    ) {
      return [{ value: connection.id, label: `${connection.label} — ${connection.ttsVoice}`, status }];
    }
    return [];
  });
  const resolvedNarratorProviderId = narratorProviderOptions.some(
    (option) => option.value === dialogueNarratorProviderId,
  )
    ? dialogueNarratorProviderId
    : narratorProviderOptions[0]?.value ?? '';
  const cloneVoiceProviderOptions = connections
    .filter(isComfyVoiceConnection)
    .map((connection) => ({
      value: connection.id,
      label: connection.label,
      status: providerHealthById[connection.id]?.status ?? 'unknown',
    }));
  const resolvedCloneVoiceProviderId = cloneVoiceProviderOptions.some(
    (option) => option.value === dialogueCloneVoiceProviderId,
  )
    ? dialogueCloneVoiceProviderId
    : cloneVoiceProviderOptions[0]?.value ?? '';
  const imageProviderOptions = connections
    .filter((connection) => isImageGenerationConnection(connection, providerHealthById[connection.id]))
    .map((connection) => ({
      value: connection.id,
      label: connection.label,
      status: providerHealthById[connection.id]?.status ?? 'unknown',
    }));
  const resolvedImageProviderId = imageProviderOptions.some(
    (option) => option.value === modelAssignments.image,
  )
    ? modelAssignments.image ?? ''
    : imageProviderOptions[0]?.value ?? '';
  const assignImageConnection = useCallback((connectionId: string) => {
    setModelAssignments((current) =>
      current.image === connectionId ? current : { ...current, image: connectionId },
    );
  }, [setModelAssignments]);
  const assignAssistantConnection = useCallback(
    (connectionId: string) => assignModelSlot(assistantsModelSlotKey, connectionId),
    [assignModelSlot],
  );
  const modelAssignmentContext = useMemo<ModelAssignmentContextValue>(() => ({
    assistantConnectionId,
    imageConnectionId: resolvedImageProviderId,
    assignAssistantConnection,
    assignImageConnection,
  }), [assistantConnectionId, resolvedImageProviderId, assignAssistantConnection, assignImageConnection]);
  const mediaModelRows: MediaModelRow[] = [
    {
      key: 'image',
      label: 'Image Generation',
      description: 'Image assistant and generated pictures.',
      options: imageProviderOptions,
      value: resolvedImageProviderId,
      onChange: assignImageConnection,
    },
    {
      key: 'narrator',
      label: 'Narrator Voice',
      description: 'Reads narration aloud.',
      options: narratorProviderOptions,
      value: resolvedNarratorProviderId,
      onChange: setDialogueNarratorProviderId,
    },
    {
      key: 'character-voices',
      label: 'Character Voices',
      description: 'Clones character voices from samples.',
      options: cloneVoiceProviderOptions,
      value: resolvedCloneVoiceProviderId,
      onChange: setDialogueCloneVoiceProviderId,
    },
  ];
  // A voice provider can be selectable in the Voice Playback dialog while its
  // setup is still incomplete (e.g. OpenRouter TTS without an API key). Surface
  // the health detail as a warning next to the provider picker.
  const voiceProviderSetupWarning = (connectionId: string) => {
    if (!connectionId) {
      return null;
    }
    const health = providerHealthById[connectionId];
    if (!health || health.status === 'online' || health.status === 'checking') {
      return null;
    }
    return health.detail ?? 'Provider is not connected.';
  };
  const narratorProviderWarning = voiceProviderSetupWarning(resolvedNarratorProviderId);
  const cloneVoiceProviderWarning = voiceProviderSetupWarning(resolvedCloneVoiceProviderId);
  const {
    dialogueVoiceSpeakerNames,
    narratorVoiceReady,
    narratorOnlyReady,
    apiNarratorGenerationActive,
    activeDialogueVoiceKey,
    readAloudActive,
    speakDialogue,
    preloadTurnVoices,
    readMessagesAloud,
    readMessagesAsNarrator,
    readTextAsApiNarratorEarly,
    generateVoiceMessageClip,
    stopDialogueVoice,
  } = useDialogueVoice({
    storyCharacters,
    connections,
    messages,
    englishProcessingEnabled,
    cloneVoiceProviderId: resolvedCloneVoiceProviderId,
    narratorOnlyProviderId: resolvedNarratorProviderId,
    generateVoiceClip: generateCharacterVoicePreview,
    generateApiNarratorClip: (connection, input, onChunk) =>
      isGeminiConnection(connection)
        ? window.rpgraph.generateGeminiSpeech({ connection, input }, onChunk)
        : window.rpgraph.generateOpenRouterSpeech({ connection, input }, onChunk),
    unloadVoiceModels: unloadCharacterComfyModels,
    onVoiceClipGenerated: storeMessageVoiceClip,
    notifySystem,
  });
  const dialogueVoicePreloadDisabledReason = !connections.some(isComfyVoiceConnection)
    ? 'Requires a ComfyUI voice provider.'
    : dialogueVoiceSpeakerNames.size === 0
      ? 'Requires at least one character voice sample in the storybook.'
      : null;
  const charactersWithoutVoice = storyCharacters
    .filter((character) => !character.voiceConfig?.sampleDataUrl)
    .map((character) => character.name);
  const dialogueVoiceReadAloudDisabledReason =
    dialogueVoicePreloadDisabledReason ??
    (!narratorVoiceReady
      ? 'Requires a narrator voice sample in the ComfyUI voice provider.'
      : charactersWithoutVoice.length > 0
        ? `Requires a voice sample for every storybook character (missing: ${charactersWithoutVoice.join(', ')}).`
      : null);
  const dialogueNarratorOnlyDisabledReason = narratorOnlyReady
    ? null
    : 'Requires a configured ComfyUI narrator, OpenRouter TTS, or Google Gemini TTS provider.';

  const sessionEpochRef = useRef(0);
  // Newest inventory extraction per turn; a regenerated turn keeps its id, so the id alone cannot spot a stale reply.
  // The post-turn analysis finishes renders later; it must compare against the follows of that moment.
  const socialConnectionsRef = useRef(socialConnectionsByCharacter);
  useEffect(() => {
    socialConnectionsRef.current = socialConnectionsByCharacter;
  }, [socialConnectionsByCharacter]);
  const inventoryRequestsRef = useRef(new Map<string, symbol>());
  const [sessionDirtyRevision, setSessionDirtyRevision] = useState(0);
  const sessionDirtyRevisionRef = useRef(0);
  const [lastSavedRevision, setLastSavedRevision] = useState(0);
  const lastSavedRevisionRef = useRef(0);
  const lastRecoveryFlushedRevisionRef = useRef(0);
  const bumpSessionDirty = useCallback(() => {
    const next = sessionDirtyRevisionRef.current + 1;
    sessionDirtyRevisionRef.current = next;
    setSessionDirtyRevision(next);
  }, []);
  const markSessionClean = useCallback(() => {
    const rev = sessionDirtyRevisionRef.current;
    lastSavedRevisionRef.current = rev;
    lastRecoveryFlushedRevisionRef.current = rev;
    setLastSavedRevision(rev);
  }, []);
  const isSessionDirty = sessionDirtyRevision > lastSavedRevision && turns.length > 0;
  const wasRunningForDialogueVoiceRef = useRef(false);
  const lastOutputIdBeforeRunRef = useRef(0);
  useEffect(() => {
    const wasRunning = wasRunningForDialogueVoiceRef.current;
    wasRunningForDialogueVoiceRef.current = isRunning;
    if (isRunning === wasRunning) {
      return;
    }
    if (isRunning) {
      // Voice generation unloads local LLM models; never keep it running into a chat run.
      stopDialogueVoice();
      lastOutputIdBeforeRunRef.current = messages.reduce(
        (latest, message) => (message.role === 'output' ? Math.max(latest, message.id) : latest),
        0,
      );
      return;
    }
    // A cancelled or failed run adds no output; the previous turn must not be voiced again.
    if (!latestOutputTurnMessages(messages).some((message) => message.id > lastOutputIdBeforeRunRef.current)) {
      return;
    }
    if (dialogueVoiceMode === 'preload') {
      void preloadTurnVoices(latestOutputTurnMessages(messages));
    } else if (dialogueVoiceMode === 'read-aloud') {
      void readMessagesAloud(latestOutputTurnMessages(messages));
    } else if (dialogueVoiceMode === 'narrator-only') {
      void readMessagesAsNarrator(latestOutputTurnMessages(messages));
    }
  }, [
    isRunning,
    dialogueVoiceMode,
    messages,
    preloadTurnVoices,
    readMessagesAloud,
    readMessagesAsNarrator,
    stopDialogueVoice,
  ]);
  const {
    showFiles,
    setShowFiles,
    showStorybookPicker,
    setShowStorybookPicker,
    showStartDialog,
    startSelectionLoading,
    cancelStartSelection,
    startWorkflowFileName,
    setStartWorkflowFileName,
    startTargetFileName,
    setStartTargetFileName,
    openStartDialog,
    closeStartDialog,
    openStartSelection,
    savedFiles,
    fileDisplayName,
    rememberFileDisplayName,
    selectedFile,
    setSelectedFile,
    workflowNameDraft,
    setWorkflowNameDraft,
    storybookNameDraft,
    setStorybookNameDraft,
    characterNameDraft,
    setCharacterNameDraft,
    fileStorageStatus,
    setFileStorageStatus,
    workflowOverwritePending,
    setWorkflowOverwritePending,
    activeSessionFileName,
    setActiveSessionFileName,
    activeSessionSavedTurn,
    setActiveSessionSavedTurn,
    activeSessionPathRef,
    activeSessionProtection,
    setActiveSessionProtection,
    activeSessionPasswordRef,
    sessionName,
    setSessionName,
    sessionPassword,
    setSessionPassword,
    sessionPasswordAction,
    setSessionPasswordAction,
    fileProtection,
    setFileProtection,
    workflowSaveScope,
    setWorkflowSaveScope,
    sessionOverwritePending,
    setSessionOverwritePending,
    chooseSaveLocation,
    setChooseSaveLocation,
    characterSaveLocation,
    setCharacterSaveLocation,
    includeCharacterReceivedImages,
    setIncludeCharacterReceivedImages,
    includeCharacterOwnPosts,
    setIncludeCharacterOwnPosts,
    returnToFilesAfterSaveRef,
    pendingSessionFilePath,
    setPendingSessionFilePath,
    setPendingStorybookLoad,
    activeWorkflowPath,
    activeWorkflowFileName,
    activeWorkflowResetSnapshotRef,
    activateWorkflowPath,
    refreshFiles,
    openFiles,
    openStorybookPicker,
    saveNamedWorkflow,
    requestExportWorkflow,
    requestSaveStorybook,
    requestSaveCharacter,
    openStoredFile,
    deleteStoredFile,
    requestSaveSession,
    requestOpenFile,
    saveSession,
    saveStorybook,
    saveCharacter,
    unlockStorybookFile,
    unlockOpenFilePath,
    unlockStoredFile,
    saveCurrentSession,
    saveSessionAsNewSlot,
    saveRecoverySession,
    detachRecoverySession,
    recoveryFailed,
    openStartDialogAtStartup,
    restoreDefaultFiles,
    resetWorkflow,
    saveCurrentWorkflow,
    workspacePasswordRef,
    workspacePassword,
    setWorkspacePassword,
    completeStorybookReplacement,
    checkImportedPassword,
    encryptionRequired,
  } = useRpgraphFiles({
    currentWorkflowForSave,
    currentSession,
    currentStorybookForSave,
    latestSessionTurnNumber,
    suggestedWorkflowName,
    suggestedSessionName,
    applyLoadedRpgraphFile,
    applyLoadedWorkflow,
    applyStorybookToNode: (...args) => applyStorybookToNode(...args),
    updateRuntimeNode,
    notifySystem,
    errorMessage,
    workflowFileMissing,
    setActiveWorkflowProtection,
    setActiveStorybookProtection,
    clearWorkspace,
    workspaceEmpty: () => nodesRef.current.length === 0,
    onWorkspacePasswordChange: npcLibrary.setGamePassword,
    workflowRequiresProtection: () => activeWorkflowProtection === 'encrypted',
    workflowFollowsStorybookProtection: () => workflowFromRpSaveRef.current,
    defaultCharacterExportDestination,
    onManualSessionSaved: markSessionClean,
  });
  const saveRecoverySessionRef = useRef(saveRecoverySession);
  saveRecoverySessionRef.current = saveRecoverySession;

  const flushRecoveryIfDirty = useCallback(async () => {
    const targetRev = sessionDirtyRevisionRef.current;
    if (
      targetRev <= lastSavedRevisionRef.current ||
      targetRev <= lastRecoveryFlushedRevisionRef.current ||
      turnsRef.current.length === 0 ||
      activeRunRef.current
    ) {
      return;
    }
    const ok = await saveRecoverySessionRef.current();
    if (ok) {
      lastRecoveryFlushedRevisionRef.current = Math.max(
        lastRecoveryFlushedRevisionRef.current,
        targetRev,
      );
    }
  }, [activeRunRef, turnsRef]);

  useEffect(() => {
    if (!isSessionDirty || isRunning) return;
    if (lastRecoveryFlushedRevisionRef.current >= sessionDirtyRevision) return;
    const timer = window.setTimeout(() => {
      void flushRecoveryIfDirty();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [flushRecoveryIfDirty, isRunning, isSessionDirty, sessionDirtyRevision]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushRecoveryIfDirty();
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const unFlushed =
        sessionDirtyRevisionRef.current > lastSavedRevisionRef.current &&
        sessionDirtyRevisionRef.current > lastRecoveryFlushedRevisionRef.current &&
        turnsRef.current.length > 0;
      if (unFlushed) {
        void flushRecoveryIfDirty();
        if (!window.rpgraph?.isDesktopApp) {
          event.preventDefault();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flushRecoveryIfDirty, turnsRef]);

  useEffect(() => {
    return window.rpgraph.onWindowCleanupBeforeClose(async () => {
      try {
        await flushRecoveryIfDirty();
        await unloadAllProviderModelsForClose();
      } finally {
        await window.rpgraph.finishWindowCloseCleanup();
      }
    });
  }, [flushRecoveryIfDirty, unloadAllProviderModelsForClose]);
  const nodeLlm = useNodeLlmApi({
    resolveConnection,
    recordCall: recordNodeLlmCall,
    onReasoningActivity: (nodeId, active) => {
      updateRuntimeNode(nodeId, { runReasoningActive: active });
    },
    onReasoningTokens: (nodeId, tokenCount) => {
      updateRuntimeNode(nodeId, { llmActiveReasoningTokens: tokenCount });
    },
  });
  const customNodeAssistant = useCustomNodeAssistant({
    nodes: nodeViewNodes,
    nodesRef,
    edges,
    inputImages: [...draftImages, ...phoneImages],
    nodeLlm,
    updateRuntimeNode,
  });
  const {
    imageDescriptionById: storybookImageDescriptionById,
    imageCaptionChangesById: phoneImageCaptionChangesById,
    currentImageSourceById: currentStorybookImageSourceById,
    changePhonePortraits,
    changePhoneWallpaper: changeStorybookPhoneWallpaper,
    saveSocialUsername: saveStorybookSocialUsername,
    saveWhatsUpAlias,
    saveDatingProfile,
    imageIdsFromAttachments,
    imageDescriptionFromAttachments,
    ensureImagesForCharacter: ensureImagesForStorybookCharacter,
    ensurePhoneImages: ensurePhoneImagesInStorybooks,
    changeCaptionUpdate: changeImageCaptionUpdate,
    pruneExternalImagesForMessages: pruneStorybookExternalImagesForMessages,
    applyPhoneImageAction: applyPhoneImageActionFromLlm,
  } = useStorybookPhoneImages({
    storybooksByNodeId,
    storyCharacters,
    dynamicSocialUsers,
    messages,
    messagesRef,
    nodesRef,
    updateNpcImages: npcParticipants.updateImages,
    currentCharacterRegistry: npcParticipants.registry,
    characterRegistryForStorybook: npcParticipants.registryForStorybook,
    currentTurnInputMessages: () => activeTurnCollectorRef.current?.inputMessages ?? [],
    updateRuntimeNode,
    updateMessage,
    updatePhoneImageDescriptions,
    notifySystem,
  });
  const chatGpd = useChatGpdPhoneApp({
    nodes,
    nodesRef,
    viewedCharacterId: viewedPhoneCharacter?.id,
    chatsByCharacter: chatGpdChatsByCharacter,
    setChatsByCharacter: setChatGpdChatsByCharacter,
    model: chatGpdModel,
    onModelChange: setChatGpdModel,
    nodeLlm,
    updateLlmNodeActive,
    notifySystem,
  });
  const {
    storybookCreatorNodeId,
    setStorybookCreatorNodeId,
    storybookCreatorMessages,
    storybookCreatorSubmitting,
    openStorybookCreator,
    ensureCurrentStorybook,
    submitStorybookCreatorMessage,
    clearStorybookCreatorChat,
    retryStorybookCreatorMessage,
    importSillyTavernStory,
    updateStorybook,
    commitStorybookToNode,
    applyStorybookToNode,
    importCurrentSessionAsOpeningHistory,
    clearStorybookOpeningHistory,
    resetStorybook,
    importSillyTavernCharacter,
    exportStorybookCharacter,
    removeStorybookCharacter,
    removalInfo,
    importCharacterCard,
    showCharacterFiles,
    characterImportChoices,
    selectedCharacterImportKey,
    characterFileStatus,
    setSelectedCharacterImportKey,
    closeCharacterFiles,
    cancelCharacterCardUnlock,
    importSelectedCharacterCard,
    openExternalCharacterCard,
    applyCharacterCardToNode,
    unlockCharacterCard,
    loadStorybookFile,
    pendingStorybookConversion,
    beginPendingStorybookReview,
    improvePendingStorybookConversion,
    applyPendingStorybookConversion,
    cancelPendingStorybookConversion,
  } = useStorybookActions({
    nodesRef,
    turnsRef,
    turnCheckpointsRef,
    replaceCurrentChatWithOpeningHistoryRef,
    nodeLlm,
    updateRuntimeNode,
    errorMessage,
    refreshFiles,
    rememberFileDisplayName,
    setPendingStorybookLoad,
    setPendingSessionFilePath,
    setSessionPassword,
    sessionPassword,
    setFileStorageStatus,
    setSessionPasswordAction,
    setActiveStorybookProtection: (protection) => {
      setActiveStorybookProtection(protection);
      if (typeof protection === 'string') completeStorybookReplacement(protection);
    },
    notifySystem,
    usedStorybookImageIds,
    currentNpcParticipants: npcParticipants.current,
    restoreNpcParticipants: npcParticipants.restore,
    commitLifecycleNodes: (nextNodes) => commitNodes(nextNodes),
    currentLibraryEntries: () => npcParticipants.library()?.entries ?? [],
    currentLibraryFiles: () => npcParticipants.library()?.files ?? [],
    reloadLibrary: async () => {
      const snapshot = await npcLibrary.reload();
      return snapshot ? npcParticipants.prepareLibrary(snapshot) ?? undefined : undefined;
    },
    workspacePassword: () => workspacePasswordRef.current,
    preferredNpcDestination: () => getAccountPassword() ? defaultCharacterExportDestination : 'npc-characters',
    setWorkspacePassword,
    lifecycleBusy: () => !!activeRunRef.current || lifecycleRunningRef.current,
    saveNpcCharacter: async (character, overwrite) => {
      if (!window.rpgraph?.saveCharacter) throw new Error('Saving requires the desktop application.');
      const library = await window.rpgraph.reloadNpcLibrary();
      const destination = npcSaveDestination(library.entries, character.id,
        getAccountPassword() ? defaultCharacterExportDestination : 'npc-characters');
      const targetSetId = activeNpcSetSelection.saveTargetSetId;
      const matches = library.entries.filter((entry) =>
        entry.tier === (destination === 'account-npc-characters' ? 'account' : 'user') &&
        entry.character.id === character.id &&
        (destination !== 'npc-characters' || (entry.setId ?? 'default') === targetSetId),
      );
      if (matches.length > 1) throw new Error('Multiple local NPC files use this identity. Resolve the duplicate files first.');
      if (matches.length && !overwrite) throw new Error('A local NPC with this identity now exists. Reopen Remove to review the overwrite option.');
      const name = (matches[0]?.fileName.split('/').pop() ?? matches[0]?.fileName)?.replace(/\.json$/i, '') ?? character.name;
      const password = getAccountPassword() || workspacePasswordRef.current;
      const npcSetArg =
        destination === 'npc-characters' && targetSetId && targetSetId !== 'default'
          ? ([targetSetId] as const)
          : [];
      const result = await window.rpgraph.saveCharacter(
        name,
        createCharacterContainer(character, true),
        password ? 'encrypted' : 'plain',
        password,
        !!matches.length && overwrite,
        destination,
        ...npcSetArg,
      );
      if (result.conflict) throw new Error('A different NPC file already uses this filename. Save through Export Character with a unique filename first.');
      await npcLibrary.reload();
    },
    currentCharacterRegistry: npcParticipants.registry,
    characterRegistryForStorybook: npcParticipants.registryForStorybook,
    currentTimelineMessages: () => messagesRef.current,
    currentSocialLikesByAccount: () => socialLikesByAccount,
    currentOnlyFriendsPurchasesByCharacter: () => onlyFriendsPurchasesByCharacter,
    currentDynamicSocialUsers: () => dynamicSocialUsers,
    currentSocialConnectionsByCharacter: () => persistedSocialConnectionsByCharacter,
    currentPhoneReadState: () => ({
      phoneSeenByConversation, bankingSeenByCharacter, phoneAppSeenByCharacter, phoneDividerAfterByConversation,
    }),
    currentPhoneNotesByCharacter: () => phoneNotesByCharacter,
    currentChatGpdChatsByCharacter: () => chatGpdChatsByCharacter,
    clearCurrentSession: () => clearCurrentSession(),
    requestSaveCharacter,
  });
  async function describeStorybookCharacterImage(
    node: WorkflowNode,
    characterContext: string,
    image: RpStorybookCharacterImage,
    descriptionPrompt: string,
  ) {
    if (node.data.nodeType !== 'rp-storybook') {
      throw new Error('Storybook image descriptions require an RP Storybook node.');
    }
    const prompt = [
      'Storybook context:',
      characterContext.trim() || 'Name: selected character',
      '',
      descriptionPrompt.trim() || defaultRpStorybookImageDescriptionPrompt,
    ].join('\n');
    const visionEnabled = await nodeLlm.supportsVision(
      node.data.connectionId,
      'Storybook image description',
    );
    if (!visionEnabled) {
      throw new Error('Storybook image descriptions require a provider with Activate vision features enabled.');
    }
    const completion = await nodeLlm.complete({
      connectionId: node.data.connectionId,
      nodeId: node.id,
      label: 'Storybook Image Description',
      prompt,
      images: [image],
      temperature: 0.2,
    });
    return completion.text.trim().replace(/^["']|["']$/g, '');
  }
  const {
    addDraftImages,
    addPhoneImages,
    selectDraftImages,
    selectPhoneImages,
  } = useImageAttachments({
    createId: () => `image-${uniqueId()}`,
    setDraftImages,
    setPhoneImages,
    draftImageInputRef: imageInputRef,
    phoneImageInputRef,
    onError: (error) => notifySystem('error', error instanceof Error ? error.message : String(error)),
  });
  const copiedSelection = useRef<CopiedGraphSelection | null>(null);
  const deletedNodeRestoreStack = useRef<DeletedGraphRestoreAction[]>([]);
  const pasteCount = useRef(0);
  const chatWidthRef = useRef(chatWidth);
  const edgesRef = useRef(edges);
  const commitEdges = useCallback((nextEdges: Edge[]) => {
    edgesRef.current = nextEdges;
    setEdges(nextEdges);
  }, [setEdges]);
  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);
  const nodeTypes = useMemo(() => ({ workflow: WorkflowNodeRenderer }), []);
  const edgeTypes = useMemo<EdgeTypes>(() => ({ [workflowEdgeType]: WorkflowEdge }), []);
  // storybookOpeningSituation only reads storybook-source nodes' storybookJson,
  // exactly what storybookContentNodes already stably narrows nodeViewNodes to.
  const openingSituation = useMemo(
    () => storybookOpeningSituation(storybookContentNodes),
    [storybookContentNodes],
  );
  const {
    groupedNodePaletteItems,
    nodeMenu,
    setNodeMenu,
    favoriteNodeTypeSet,
    favoriteNodeItems,
    splitWireLink,
    connectNodes,
    reconnectNodes,
    startReconnect,
    finishReconnect,
    openNodeMenu,
    nodeTypeUnavailable,
    addNode,
    toggleFavoriteNodeType,
    startNodeDrag,
    allowNodeDrop,
    dropNode,
  } = useNodePalette({
    nodes,
    nodesRef,
    edgesRef,
    setNodes,
    setEdges,
    flowInstance,
    defaultConnectionId,
    messages,
    rpDateTimeFormat,
    rpWeekdayLanguage,
    settingsValueDefinitions,
    createId: uniqueId,
    notifySystem,
  });
  const {
    nodeContextMenu,
    closeNodeContextMenu,
    resetNodeContextMenuState,
    openNodeContextMenu,
    openSelectionContextMenu,
    handleBeforeNodeDelete,
    removeNodes,
    pendingBulkNodeRemoval,
    cancelBulkNodeRemoval,
    confirmBulkNodeRemoval,
  } = useNodeContextMenu({ nodesRef, flowInstanceRef });

  useEffect(() => {
    chatWidthRef.current = chatWidth;
  }, [chatWidth]);

  useEffect(() => {
    bigScreenWidthRef.current = bigScreenWidth;
    bigScreenPhoneWidthRef.current = bigScreenPhoneWidth;
  }, [bigScreenWidth, bigScreenPhoneWidth]);

  useEffect(() => {
    // One-time migration of the former browser-local assistant preset into the global assignments.
    if (!settingsLoadComplete) {
      return;
    }
    const legacyId = loadLegacyAssistantConnectionId();
    if (!legacyId) {
      return;
    }
    window.localStorage.removeItem(legacyAssistantConnectionStorageKey);
    if (!modelAssignments.slots[assistantsModelSlotKey] && llmConnectionIds.has(legacyId)) {
      queueMicrotask(() => assignModelSlot(assistantsModelSlotKey, legacyId));
    }
  }, [assignModelSlot, llmConnectionIds, modelAssignments, settingsLoadComplete]);

  useEffect(() => {
    function primeSounds() {
      primePhoneMessageSounds();
    }
    window.addEventListener('pointerdown', primeSounds, { once: true });
    window.addEventListener('keydown', primeSounds, { once: true });
    return () => {
      window.removeEventListener('pointerdown', primeSounds);
      window.removeEventListener('keydown', primeSounds);
    };
  }, []);

  useEffect(() => {
    if (!showPhoneEmojiPicker) {
      return;
    }
    const closePhoneEmojiPicker = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !phoneEmojiPickerRef.current?.contains(event.target)
      ) {
        setShowPhoneEmojiPicker(false);
      }
    };
    document.addEventListener('pointerdown', closePhoneEmojiPicker);
    return () => document.removeEventListener('pointerdown', closePhoneEmojiPicker);
  }, [phoneEmojiPickerRef, setShowPhoneEmojiPicker, showPhoneEmojiPicker]);

  useEffect(() => {
    if (!characterDropdownOpen) {
      return;
    }
    const closeCharacterDropdown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !characterDropdownRef.current?.contains(event.target)
      ) {
        setCharacterDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeCharacterDropdown);
    return () => document.removeEventListener('pointerdown', closeCharacterDropdown);
  }, [characterDropdownOpen]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) {
        return;
      }
      const fallbackLlmConnection = connections.find(isLlmConnection) ?? defaultConnection;
      if (!connections.some((connection) => connection.id === defaultConnectionId && isLlmConnection(connection))) {
        setDefaultConnectionId(fallbackLlmConnection.id);
      }
    });
    return () => {
      active = false;
    };
  }, [connections, defaultConnectionId, setDefaultConnectionId]);

  useEffect(() => {
    // Nodes always display the globally assigned presets; workflows do not own a provider choice.
    const needsSync = nodes.some((node) =>
      assignedNodeConnectionPatch(node.data, modelAssignments, llmConnectionIds, modelFallbackConnectionId),
    );
    if (!needsSync) {
      return;
    }
    let active = true;
    queueMicrotask(() => {
      if (!active) {
        return;
      }
      setNodes((currentNodes) => {
        let changed = false;
        const nextNodes = currentNodes.map((node) => {
          const patch = assignedNodeConnectionPatch(
            node.data,
            modelAssignments,
            llmConnectionIds,
            modelFallbackConnectionId,
          );
          if (!patch) {
            return node;
          }
          changed = true;
          return { ...node, data: { ...node.data, ...patch } as WorkflowNodeData };
        });
        return changed ? nextNodes : currentNodes;
      });
    });
    return () => {
      active = false;
    };
  }, [llmConnectionIds, modelAssignments, modelFallbackConnectionId, nodes, setNodes]);


  useEffect(() => {
    // setMessages also reconciles contacts and publishes the live snapshot.
    // An unrelated App render must not trigger those writes for an unchanged opening.
    if (!needsOpeningMessageSync(messagesRef.current, openingSituation)) return;
    setMessages((currentMessages) => {
      const hasStartedConversation = currentMessages.some(
        (message) => !message.isOpening && message.role !== 'error' && message.channel !== 'phone',
      );
      if (hasStartedConversation) {
        messagesRef.current = currentMessages;
        return currentMessages;
      }

      const existingOpening = currentMessages.find((message) =>
        message.isOpening &&
        message.speakerName === 'Opening' &&
        !message.turnId
      );
      if (!openingSituation) {
        const nextMessages = existingOpening
          ? currentMessages.filter((message) => message.id !== existingOpening.id)
          : currentMessages;
        messagesRef.current = nextMessages;
        return nextMessages;
      }

      if (existingOpening) {
        if (existingOpening.originalText === openingSituation) {
          messagesRef.current = currentMessages;
          return currentMessages;
        }
        const nextMessages = currentMessages.map((message) =>
          message.id === existingOpening.id ? { ...message, originalText: openingSituation } : message,
        );
        messagesRef.current = nextMessages;
        return nextMessages;
      }

      const id = nextMessageIdRef.current;
      nextMessageIdRef.current += 1;
      const openingMessage: MessageRecord = {
        id,
        role: 'output',
        originalText: openingSituation,
        includeInHistory: true,
        isOpening: true,
        speakerName: 'Opening',
        speakerNames: ['Opening'],
      };
      const nextMessages = [
        openingMessage,
        ...currentMessages,
      ];
      messagesRef.current = nextMessages;
      return nextMessages;
    });
  }, [messagesRef, nextMessageIdRef, openingSituation, setMessages]);

  useEffect(() => {
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.data.displayTokenBytesPerToken === activeTokenEstimateBytesPerToken
          ? node
          : {
              ...node,
              data: {
                ...node.data,
                displayTokenBytesPerToken: activeTokenEstimateBytesPerToken,
              },
            },
      ),
    );
  }, [activeTokenEstimateBytesPerToken, setNodes]);

  const historyAppCharacters = useEffectEvent(() => npcParticipants.characters());

  useEffect(() => {
    // Streaming updates the live output message repeatedly. Rebuilding all
    // history strings for every partial chunk creates extreme allocation
    // pressure, especially when messages contain base64 image data. The graph
    // run receives its history directly; node previews only need the completed
    // message once the run has finished.
    if (isRunning) {
      return;
    }
    const characters = historyAppCharacters();
    const rawHistory = measureUiWork('history.serialize', () => JSON.stringify(messages, null, 2), { messageCount: messages.length });
    const originalHistory = measureUiWork('history.originalHistory', () => formatChatHistory(
      messages,
      false,
      rpDateTimeFormat,
      rpWeekdayLanguage,
      undefined,
      characters,
    ));
    const translatedHistory = measureUiWork('history.translatedHistory', () => formatChatHistory(
      messages,
      true,
      rpDateTimeFormat,
      rpWeekdayLanguage,
      undefined,
      characters,
    ));
    const latestHistoryMessage = [...messages].reverse().find(
      (message) =>
        message.includeInHistory !== false &&
        (message.role === 'user' || message.role === 'output'),
    );
    const latestTurnHasVisibleInput =
      !!latestHistoryMessage?.turnId &&
      messages.some(
        (message) =>
          message.turnId === latestHistoryMessage.turnId &&
          message.turnPart === 'input' &&
          message.role === 'user' &&
          message.includeInHistory !== false,
      );
    const lastUserMessage =
      latestHistoryMessage?.role === 'output' &&
      latestHistoryMessage.turnId &&
      !latestTurnHasVisibleInput
        ? undefined
        : lastMessage(messages, 'user');
    const lastRpOutputMessage = lastMessage(messages, 'output');
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.data.nodeType === 'history'
          ? {
              ...node,
              data: {
                ...node.data,
                preview: originalHistory ? 'Conversation available' : 'No conversation yet',
                rawHistory,
                originalHistory,
                translatedHistory,
              },
            }
          : node.data.nodeType === 'last-user-input'
            ? {
                ...node,
                data: {
                  ...node.data,
                  preview: lastUserMessage ? 'Last user input available' : 'No user input yet',
                  fullText: lastMessageNodeText(
                    lastUserMessage,
                    node.data.includeRpDateTime,
                    rpDateTimeFormat,
                    rpWeekdayLanguage,
                    characters,
                  ),
                },
              }
          : node.data.nodeType === 'last-rp-output'
            ? {
                ...node,
                data: {
                  ...node.data,
                  preview: lastRpOutputMessage ? 'Last RP output available' : 'No RP output yet',
                  fullText: lastMessageNodeText(
                    lastRpOutputMessage,
                    node.data.includeRpDateTime,
                    rpDateTimeFormat,
                    rpWeekdayLanguage,
                    characters,
                  ),
                },
              }
          : node,
      ),
    );
  }, [isRunning, messages, rpDateTimeFormat, rpWeekdayLanguage, setNodes]);

  useEffect(() => {
    if (settingsLoadComplete) {
      const maximum = Math.max(minChatPanelWidth, window.innerWidth - minGraphPanelWidth);
      queueMicrotask(() => {
        setChatWidth(Math.min(maximum, Math.max(minChatPanelWidth, storedChatPanelWidth)));
      });
    }
  }, [settingsLoadComplete, storedChatPanelWidth]);

  useEffect(() => {
    if (!settingsLoadComplete) {
      return;
    }
    // A small window only narrows the shown widths; the saved widths return
    // as soon as the window is large enough again.
    function fitBigScreenPanel() {
      if (isMobile) return;
      setBigScreenWidth(clampBigScreenWidth(storedBigScreenPanelWidth, minBigScreenPanelWidth));
      setBigScreenPhoneWidth(clampBigScreenWidth(storedBigScreenPhoneWidth, minBigScreenPhoneWidth));
    }
    queueMicrotask(fitBigScreenPanel);
    window.addEventListener('resize', fitBigScreenPanel);
    return () => window.removeEventListener('resize', fitBigScreenPanel);
  }, [isMobile, settingsLoadComplete, storedBigScreenPanelWidth, storedBigScreenPhoneWidth]);

  useEffect(() => {
    if (settingsLoadComplete) {
      queueMicrotask(() => {
        chatPhoneWidthRef.current = storedChatPhoneWidth;
        setChatPhoneWidth(storedChatPhoneWidth);
      });
    }
  }, [settingsLoadComplete, storedChatPhoneWidth]);

  useEffect(() => {
    if (!isPhoneResizing) {
      return;
    }

    function resize(event: PointerEvent) {
      // The tablet stays centered in the drawer and grows symmetrically.
      const center = window.innerWidth - chatWidthRef.current / 2;
      const requestedWidth = Math.abs(event.clientX - center) * 2 - bigScreenTabletBezelWidth * 2;
      const width = Math.round(Math.min(
        maxChatPhoneWidth(chatWidthRef.current),
        Math.max(minChatPhoneWidth, requestedWidth),
      ));
      chatPhoneWidthRef.current = width;
      setChatPhoneWidth(width);
    }

    function stopResize() {
      setIsPhoneResizing(false);
      if (isMobile) return;
      setStoredChatPhoneWidth(chatPhoneWidthRef.current);
    }

    document.body.classList.add('resizing-panels');
    window.addEventListener('pointermove', resize);
    window.addEventListener('pointerup', stopResize);
    window.addEventListener('pointercancel', stopResize);
    window.addEventListener('blur', stopResize);

    return () => {
      document.body.classList.remove('resizing-panels');
      window.removeEventListener('pointermove', resize);
      window.removeEventListener('pointerup', stopResize);
      window.removeEventListener('pointercancel', stopResize);
      window.removeEventListener('blur', stopResize);
    };
  }, [isMobile, isPhoneResizing, setStoredChatPhoneWidth]);

  useEffect(() => {
    if (!isResizing) {
      return;
    }

    function resize(event: PointerEvent) {
      if (bigScreenMode) {
        // The centered panel grows symmetrically from both edges.
        const requestedWidth = Math.abs(event.clientX - window.innerWidth / 2) * 2;
        if (bigScreenTablet) {
          const width = clampBigScreenWidth(requestedWidth - bigScreenTabletBezelWidth * 2, minBigScreenPhoneWidth);
          bigScreenPhoneWidthRef.current = width;
          setBigScreenPhoneWidth(width);
        } else {
          const width = clampBigScreenWidth(requestedWidth - bigScreenChatEdgeWidth * 2, minBigScreenPanelWidth);
          bigScreenWidthRef.current = width;
          setBigScreenWidth(width);
        }
        return;
      }
      const maximum = Math.max(minChatPanelWidth, window.innerWidth - minGraphPanelWidth);
      const width = Math.min(maximum, Math.max(minChatPanelWidth, window.innerWidth - event.clientX));
      chatWidthRef.current = width;
      setChatWidth(width);
    }

    function stopResize() {
      setIsResizing(false);
      if (isMobile) return;
      if (bigScreenTablet) {
        setStoredBigScreenPhoneWidth(bigScreenPhoneWidthRef.current);
      } else if (bigScreenMode) {
        setStoredBigScreenPanelWidth(bigScreenWidthRef.current);
      } else {
        setStoredChatPanelWidth(chatWidthRef.current);
        // Narrowing the chat also narrows the tablet; widening it leaves the tablet as set.
        const phoneMaximum = maxChatPhoneWidth(chatWidthRef.current);
        if (chatPhoneWidthRef.current > phoneMaximum) {
          chatPhoneWidthRef.current = phoneMaximum;
          setChatPhoneWidth(phoneMaximum);
          setStoredChatPhoneWidth(phoneMaximum);
        }
      }
    }

    document.body.classList.add('resizing-panels');
    window.addEventListener('pointermove', resize);
    window.addEventListener('pointerup', stopResize);
    window.addEventListener('pointercancel', stopResize);
    window.addEventListener('blur', stopResize);

    return () => {
      document.body.classList.remove('resizing-panels');
      window.removeEventListener('pointermove', resize);
      window.removeEventListener('pointerup', stopResize);
      window.removeEventListener('pointercancel', stopResize);
      window.removeEventListener('blur', stopResize);
    };
  }, [
    bigScreenMode,
    bigScreenTablet,
    isMobile,
    isResizing,
    setStoredBigScreenPanelWidth,
    setStoredBigScreenPhoneWidth,
    setStoredChatPanelWidth,
    setStoredChatPhoneWidth,
  ]);

  useEffect(() => {
    if (!previewImage) {
      return;
    }
    function closePreview(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setPreviewImage(null);
      }
    }
    window.addEventListener('keydown', closePreview);
    return () => window.removeEventListener('keydown', closePreview);
  }, [previewImage]);

  function persistentDeletedNodeData(data: WorkflowNodeData) {
    try {
      return persistentNodeData(data);
    } catch {
      return structuredClone(data);
    }
  }

  function updateDeletedNodeRestoreButton() {
    setShowDeletedNodeRestoreButton(deletedNodeRestoreStack.current.length > 0);
  }

  // Deleted nodes can only be restored into the graph they were removed from.
  function clearDeletedNodeRestoreStack() {
    deletedNodeRestoreStack.current = [];
    setShowDeletedNodeRestoreButton(false);
  }

  function rememberDeletedNodes(deletedNodes: WorkflowNode[]) {
    if (deletedNodes.length === 0) {
      return;
    }

    const deletedNodeIds = new Set(deletedNodes.map((node) => node.id));
    const connectedEdges = edgesRef.current.filter(
      (edge) => deletedNodeIds.has(edge.source) || deletedNodeIds.has(edge.target),
    );
    deletedNodeRestoreStack.current.push(
      {
        nodes: deletedNodes.map((node) => {
          const storedNode = structuredClone(node);
          return {
            ...storedNode,
            selected: true,
            dragging: false,
            data: persistentDeletedNodeData(node.data),
          };
        }),
        edges: connectedEdges.map((edge) => ({
          ...structuredClone(edge),
          selected: false,
        })),
      },
    );
    if (deletedNodeRestoreStack.current.length > maxDeletedNodeRestoreActions) {
      deletedNodeRestoreStack.current.shift();
    }
    updateDeletedNodeRestoreButton();
  }

  function edgeTargetPortIsFree(edgesToCheck: Edge[], edge: Edge) {
    return !edgesToCheck.some(
      (candidate) =>
        candidate.id !== edge.id &&
        candidate.target === edge.target &&
        (candidate.targetHandle ?? null) === (edge.targetHandle ?? null),
    );
  }

  function restorableDeletedEdges(
    deletedEdges: Edge[],
    restoredNodes: WorkflowNode[],
    currentEdges: Edge[],
  ) {
    const nextNodes = [...nodesRef.current, ...restoredNodes];
    const existingNodeIds = new Set(nextNodes.map((node) => node.id));
    const nextEdges = currentEdges.map((edge) => ({ ...edge, selected: false }));
    const existingEdgeIds = new Set(nextEdges.map((edge) => edge.id));
    const restoredEdges: Edge[] = [];

    for (const edge of deletedEdges) {
      if (
        existingEdgeIds.has(edge.id) ||
        !existingNodeIds.has(edge.source) ||
        !existingNodeIds.has(edge.target) ||
        !edgeTargetPortIsFree(nextEdges, edge)
      ) {
        continue;
      }

      const connection: Connection = {
        source: edge.source,
        sourceHandle: edge.sourceHandle ?? null,
        target: edge.target,
        targetHandle: edge.targetHandle ?? null,
      };
      const compatibility = validatePortConnection(
        nextNodes,
        nextEdges,
        connection,
        undefined,
        settingsValueDefinitionsRef.current,
      );
      if (!compatibility.ok) {
        continue;
      }

      const restoredEdge = { ...structuredClone(edge), selected: false };
      restoredEdges.push(restoredEdge);
      nextEdges.push(restoredEdge);
      existingEdgeIds.add(restoredEdge.id);
    }

    return restoredEdges;
  }

  function restoreLastDeletedNodes() {
    while (deletedNodeRestoreStack.current.length > 0) {
      const deletedAction = deletedNodeRestoreStack.current.pop();
      if (!deletedAction) {
        continue;
      }
      const existingNodeIds = new Set(nodesRef.current.map((node) => node.id));
      const existingSingletonTypes = new Set(
        nodesRef.current
          .filter((node) => node.data.kind === undefined && getRegisteredCoreNode(node.data.nodeType)?.singleton)
          .map((node) => node.data.nodeType),
      );
      // Storybook sources are mutually exclusive (v1 XOR editor): keep at most one
      // across existing + restored nodes.
      const storybookSourceExists = nodesRef.current.some(isStorybookSourceNode);
      let storybookSourceRestored = false;
      const restoredNodes = deletedAction.nodes.filter((node) => {
        if (existingNodeIds.has(node.id)) {
          return false;
        }
        if (isStorybookSourceNode(node)) {
          if (storybookSourceExists || storybookSourceRestored) {
            return false;
          }
          storybookSourceRestored = true;
          return true;
        }
        return !getRegisteredCoreNode(node.data.nodeType)?.singleton ||
          !existingSingletonTypes.has(node.data.nodeType);
      });

      if (restoredNodes.length === 0) {
        continue;
      }

      const restoredEdges = restorableDeletedEdges(
        deletedAction.edges,
        restoredNodes,
        edgesRef.current,
      );
      const nextNodes = [
        ...nodesRef.current.map((node) => ({ ...node, selected: false })),
        ...restoredNodes.map((node) => ({
          ...structuredClone(node),
          selected: true,
          dragging: false,
        })),
      ];
      commitNodes(nextNodes);
      if (restoredEdges.length > 0) {
        const nextEdges = [
          ...edgesRef.current.map((edge) => ({ ...edge, selected: false })),
          ...restoredEdges,
        ];
        commitEdges(nextEdges);
      }
      setNodeMenu(null);
      resetNodeContextMenuState();
      updateDeletedNodeRestoreButton();
      return true;
    }

    updateDeletedNodeRestoreButton();
    return false;
  }
  const restoreLastDeletedNodesRef = useRef(restoreLastDeletedNodes);

  useEffect(() => {
    restoreLastDeletedNodesRef.current = restoreLastDeletedNodes;
  });

  // A short Tab press switches between the Chat and Phone views while the panel
  // is on screen. The switch happens on release, because holding Tab on the
  // Phone view changes its notification owner instead, like a double-click on
  // the Phone tab.
  const pressPanelViewSwitchRef = useRef(() => {});
  const releasePanelViewSwitchRef = useRef(() => {});
  const holdPanelViewSwitchRef = useRef(() => {});
  const panelViewSwitchPressRef = useRef<{ holdTimer?: number; held: boolean } | undefined>(undefined);
  useEffect(() => {
    holdPanelViewSwitchRef.current = () => {
      if (cyclePhoneNotificationOwner()) {
        setPhoneNotificationSwitchHintSeen(true);
      }
    };
    pressPanelViewSwitchRef.current = () => {
      if (
        (!bigScreenMode && !isChatPanelOpen) ||
        document.querySelector('[role="dialog"], .dialog-backdrop')
      ) {
        return;
      }
      const press: { holdTimer?: number; held: boolean } = { held: false };
      if (chatPanelView === 'phone') {
        press.holdTimer = window.setTimeout(() => {
          press.held = true;
          holdPanelViewSwitchRef.current();
        }, panelViewSwitchHoldMs);
      }
      panelViewSwitchPressRef.current = press;
    };
    releasePanelViewSwitchRef.current = () => {
      const press = panelViewSwitchPressRef.current;
      if (!press) {
        return;
      }
      cancelPanelViewSwitchPress();
      if (press.held) {
        return;
      }
      if (chatPanelView === 'chat' && phoneAvailable) {
        selectPhonePanelView();
      } else if (chatPanelView !== 'chat') {
        selectChatPanelView('chat');
      }
    };
  });
  function cancelPanelViewSwitchPress() {
    window.clearTimeout(panelViewSwitchPressRef.current?.holdTimer);
    panelViewSwitchPressRef.current = undefined;
  }
  useEffect(() => {
    const onPress = () => pressPanelViewSwitchRef.current();
    const onRelease = () => releasePanelViewSwitchRef.current();
    window.addEventListener(panelViewSwitchPressEvent, onPress);
    window.addEventListener(panelViewSwitchReleaseEvent, onRelease);
    // A press that loses the window never sees its release.
    window.addEventListener('blur', cancelPanelViewSwitchPress);
    return () => {
      window.removeEventListener(panelViewSwitchPressEvent, onPress);
      window.removeEventListener(panelViewSwitchReleaseEvent, onRelease);
      window.removeEventListener('blur', cancelPanelViewSwitchPress);
      cancelPanelViewSwitchPress();
    };
  }, []);

  useEffect(() => {
    // Big Screen hides the graph, so its shortcuts must not edit it unseen.
    if (bigScreenMode) {
      return;
    }
    function onGraphKeyboardShortcut(event: KeyboardEvent) {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        isEditableKeyboardTarget(event.target)
      ) {
        return;
      }

      const key = event.key.toLocaleLowerCase();
      if (key === 'z' && !event.shiftKey && !document.querySelector('[role="dialog"], .dialog-backdrop')) {
        if (restoreLastDeletedNodesRef.current()) {
          event.preventDefault();
        }
        return;
      }

      if (key === 'c') {
        if (window.getSelection()?.toString()) {
          return;
        }
        const selectedNodes = nodesRef.current.filter((node) => node.selected);
        if (selectedNodes.length === 0) {
          return;
        }

        const selectedIds = new Set(selectedNodes.map((node) => node.id));
        copiedSelection.current = {
          nodes: selectedNodes.map((node) => ({
            ...node,
            selected: false,
            data: structuredClone(persistentNodeData(node.data)),
          })),
          edges: edgesRef.current
            .filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target))
            .map((edge) => ({ ...edge, selected: false })),
        };
        pasteCount.current = 0;
        event.preventDefault();
        return;
      }

      if (key !== 'v' || !copiedSelection.current) {
        return;
      }

      const copied = copiedSelection.current;
      const existingSingletons = new Set(
        nodesRef.current
          .filter((node) => getRegisteredCoreNode(node.data.nodeType)?.singleton)
          .map((node) => node.data.nodeType),
      );
      // Storybook sources are mutually exclusive (v1 XOR editor): keep at most one
      // across existing + pasted nodes.
      const storybookSourceExists = nodesRef.current.some(isStorybookSourceNode);
      let storybookSourcePasted = false;
      const pasteableNodes = copied.nodes.filter((node) => {
        if (isStorybookSourceNode(node)) {
          if (storybookSourceExists || storybookSourcePasted) {
            return false;
          }
          storybookSourcePasted = true;
          return true;
        }
        return (
          !getRegisteredCoreNode(node.data.nodeType)?.singleton ||
          !existingSingletons.has(node.data.nodeType)
        );
      });
      if (pasteableNodes.length === 0) {
        event.preventDefault();
        return;
      }

      pasteCount.current += 1;
      const offset = pastePositionOffset * pasteCount.current;
      const idMap = new Map(
        pasteableNodes.map((node) => [
          node.id,
          `${node.data.nodeType}-copy-${uniqueId()}`,
        ]),
      );
      const pastedNodes = pasteableNodes.map((node) => {
        const data = node.data.kind === 'incompatible-core-node'
          ? structuredClone(node.data)
          : structuredClone(persistentNodeData(node.data));
        return {
          ...node,
          id: idMap.get(node.id)!,
          position: { x: node.position.x + offset, y: node.position.y + offset },
          selected: true,
          data,
        };
      });
      const pastedEdges = copied.edges.flatMap((edge) => {
        const source = idMap.get(edge.source);
        const target = idMap.get(edge.target);
        return source && target
          ? [{
              ...edge,
              id: `copied-edge-${uniqueId()}`,
              source,
              target,
              selected: false,
            }]
          : [];
      });

      setNodes((currentNodes) => [
        ...currentNodes.map((node) => ({ ...node, selected: false })),
        ...pastedNodes,
      ]);
      setEdges((currentEdges) => [
        ...currentEdges.map((edge) => ({ ...edge, selected: false })),
        ...pastedEdges,
      ]);
      event.preventDefault();
    }

    window.addEventListener('keydown', onGraphKeyboardShortcut);
    return () => window.removeEventListener('keydown', onGraphKeyboardShortcut);
  }, [bigScreenMode, setEdges, setNodes]);

  useEffect(() => {
    function handleF1Key(event: KeyboardEvent) {
      if (
        event.key === 'F1' &&
        !event.defaultPrevented &&
        !isEditableKeyboardTarget(event.target) &&
        !document.querySelector('[role="dialog"], .dialog-backdrop')
      ) {
        const selected = nodesRef.current.find((n) => n.selected);
        if (selected) {
          event.preventDefault();
          setNodeAssistantNodeId(selected.id);
        } else {
          event.preventDefault();
          setWorkflowAssistantOpen(true);
        }
      }
    }
    window.addEventListener('keydown', handleF1Key);
    return () => window.removeEventListener('keydown', handleF1Key);
  }, []);

  useEffect(() => {
    if (!settingsLoadComplete) {
      return;
    }
    void openStartDialogAtStartup().finally(workspaceReady);
    // The start dialog opens on an empty workspace once settings are ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLoadComplete]);

  function changeTokenEstimateBytesPerToken(value: number) {
    setTokenEstimateBytesPerToken(validEstimatedTokenBytesPerToken(value));
    setCalibratedTokenBytesPerToken(undefined);
  }

  function changeAutoCalibrateTokenEstimate(enabled: boolean) {
    setAutoCalibrateTokenEstimate(enabled);
    setCalibratedTokenBytesPerToken(undefined);
  }

  function changeEnglishProcessing(enabled: boolean) {
    setEnglishProcessingEnabled(enabled);
    if (enabled) {
      setInputTranslationOnlyEnabled(false);
    }
  }

  function changeInputTranslationOnly(enabled: boolean) {
    setInputTranslationOnlyEnabled(enabled);
    if (enabled) {
      setEnglishProcessingEnabled(false);
    }
  }

  function syncOpeningHistoryFromNodes(nextNodes: WorkflowNode[]) {
    const currentMessages = messagesRef.current;
    const currentTurns = turnsRef.current;
    const replaceCurrentChat = replaceCurrentChatWithOpeningHistoryRef.current;
    replaceCurrentChatWithOpeningHistoryRef.current = false;
    const preservedOpeningSituationMessages = currentMessages.filter(
      (message) => message.isOpening && !message.turnId && message.speakerName === 'Opening',
    );
    const currentOpeningMessageIds = new Set(
      currentTurns
        .filter((turn) => turn.openingHistory)
        .flatMap((turn) => [...turn.input.messages, ...turn.output.messages])
        .map((message) => message.id),
    );
    const nonOpeningMessages = replaceCurrentChat
      ? []
      : currentMessages.filter(
          (message) => !message.isOpening && !currentOpeningMessageIds.has(message.id),
        );
    const highestPreservedMessageId = [...preservedOpeningSituationMessages, ...nonOpeningMessages].reduce(
      (highest, message) => Math.max(highest, message.id),
      0,
    );
    const { remappedTurns, nextId, idMap } = remapOpeningTurnMessageIds(
      openingHistoryTurnsFromNodes(nextNodes),
      highestPreservedMessageId + 1,
    );
    const openingMessages = flattenTurnMessages(remappedTurns);
    const nextMessages = [
      ...preservedOpeningSituationMessages,
      ...openingMessages,
      ...nonOpeningMessages,
    ];
    const nextTurns = [
      ...remappedTurns,
      ...(replaceCurrentChat ? [] : currentTurns.filter((turn) => !turn.openingHistory)),
    ];
    const openingCheckpoints = openingHistoryCheckpointsFromNodes(nextNodes);
    const currentOpeningTurnIds = new Set(
      currentTurns.filter((turn) => turn.openingHistory).map((turn) => turn.id),
    );
    const nextTurnCheckpoints = [
      ...openingCheckpoints,
      ...(replaceCurrentChat
        ? []
        : turnCheckpointsRef.current.filter(
            (checkpoint) => !currentOpeningTurnIds.has(checkpoint.turnId),
          )),
    ];

    npcParticipants.importOpeningHistory(nextNodes, replaceCurrentChat);
    messagesRef.current = nextMessages;
    turnsRef.current = nextTurns;
    turnCheckpointsRef.current = nextTurnCheckpoints;
    nextMessageIdRef.current = Math.max(
      nextId,
      nextMessages.reduce((highest, message) => Math.max(highest, message.id), 0) + 1,
    );
    setMessages(nextMessages);
    setTurns(nextTurns);
    setTurnCheckpoints(nextTurnCheckpoints);
    const openingReadState = remapPhoneReadState(
      openingHistoryReadStateFromNodes(nextNodes, npcParticipants.characters()), idMap,
    );
    setPhoneSeenByConversation(current => replaceCurrentChat ? openingReadState.phoneSeenByConversation
      : mergeSeenStates(current, openingReadState.phoneSeenByConversation));
    setBankingSeenByCharacter(current => replaceCurrentChat ? openingReadState.bankingSeenByCharacter
      : mergeSeenStates(current, openingReadState.bankingSeenByCharacter));
    setPhoneAppSeenByCharacter(current => replaceCurrentChat ? openingReadState.phoneAppSeenByCharacter
      : mergeSeenStates(current, openingReadState.phoneAppSeenByCharacter));
    setPhoneDividerAfterByConversation(current => replaceCurrentChat ? openingReadState.phoneDividerAfterByConversation
      : { ...current, ...openingReadState.phoneDividerAfterByConversation });

    // Imported opening histories bring the players' likes back; when the
    // current chat is kept, the imported likes are merged in on top.
    const openingSocialLikes = openingHistorySocialLikesFromNodes(nextNodes);
    setSocialLikesByAccount((current) => {
      if (replaceCurrentChat) {
        return openingSocialLikes;
      }
      const merged = { ...current };
      Object.entries(openingSocialLikes).forEach(([accountKey, postIds]) => {
        const existing = merged[accountKey] ?? [];
        merged[accountKey] = [
          ...existing,
          ...postIds.filter((postId) => !existing.includes(postId)),
        ];
      });
      return merged;
    });

    // Purchases are part of the money ledger, so wallets replay them with the imported turns.
    const openingPurchases = openingHistoryOnlyFriendsPurchasesFromNodes(nextNodes);
    setOnlyFriendsPurchasesByCharacter((current) => {
      if (replaceCurrentChat) {
        return openingPurchases;
      }
      const merged = { ...current };
      Object.entries(openingPurchases).forEach(([characterId, purchases]) => {
        merged[characterId] = { ...purchases, ...merged[characterId] };
      });
      return merged;
    });

    const openingDynamicSocialUsers = openingHistoryDynamicSocialUsersFromNodes(nextNodes);
    setDynamicSocialUsers((current) =>
      replaceCurrentChat
        ? openingDynamicSocialUsers
        : { ...current, ...openingDynamicSocialUsers }
    );
    const openingSocialConnections = openingHistorySocialConnectionsFromNodes(nextNodes);
    setSocialConnectionsByCharacter((current) => {
      const merged = replaceCurrentChat ? {} : structuredClone(current);
      Object.entries(openingSocialConnections).forEach(([characterId, apps]) => {
        const existing = merged[characterId] ?? {};
        const mergeApp = (app: 'fotogram' | 'onlyfriends') => {
          const ids = existing[app] ?? [];
          return [...ids, ...(apps[app] ?? []).filter((id) => !ids.includes(id))];
        };
        merged[characterId] = {
          fotogram: mergeApp('fotogram'),
          onlyfriends: mergeApp('onlyfriends'),
        };
      });
      return merged;
    });

    // Notes and ChatGPD chats follow the likes: replaced on a fresh import,
    // merged in (existing entries win) when the current chat is kept.
    const openingNotes = openingHistoryNotesFromNodes(nextNodes);
    setPhoneNotesByCharacter((current) =>
      replaceCurrentChat ? openingNotes : mergePhoneAppRecordsByCharacter(current, openingNotes),
    );
    const openingChatGpdChats = openingHistoryChatGpdChatsFromNodes(nextNodes);
    setChatGpdChatsByCharacter((current) =>
      replaceCurrentChat
        ? openingChatGpdChats
        : mergePhoneAppRecordsByCharacter(current, openingChatGpdChats),
    );

    const openingEvents = openingHistoryEventsFromNodes(nextNodes);
    if (openingEvents.length > 0) {
      const nodesWithOpeningEvents = nextNodes.map((node) =>
        node.data.kind === undefined && node.data.nodeType === 'event-manager'
          ? {
              ...node,
              data: {
                ...node.data,
                eventAppointments: normalizedEventAppointments(openingEvents),
                eventStatus: `Loaded ${openingEvents.length} opening history events`,
              } as WorkflowNodeData,
            }
          : node,
      );
      commitNodes(nodesWithOpeningEvents);
    }
    setTurnCheckpoints(npcParticipants.captureHistory(nextMessages, nextTurns, nextTurnCheckpoints));
  }

  function storybookOpeningHistorySignature(storybookJson?: string) {
    if (!storybookJson) {
      return '';
    }
    try {
      return JSON.stringify(parseRpStorybookJson(storybookJson).openingHistory);
    } catch {
      return '';
    }
  }

  // ---- Story Memory actions ----

  const setStoryMemoryText = useCallback((nodeId: string, text: string) => {
    const node = nodesRef.current.find((entry) => entry.id === nodeId);
    const state = normalizeStoryMemoryState(node?.data.storyMemoryState);
    const merged: typeof state = { ...state, summaryText: text, updateMode: 'manual' };
    updateRuntimeNode(nodeId, {
      storyMemoryState: merged,
      storyMemoryStatus: text.trim() ? 'Summary edited manually — auto-updates paused' : 'Summary cleared manually — auto-updates paused',
    });
    setNodes((currentNodes) => currentNodes.map((entry) =>
      entry.id === nodeId ? { ...entry, data: { ...entry.data, storyMemoryState: merged } } : entry));
  }, [updateRuntimeNode, setNodes]);

  const setStoryMemoryUpdateMode = useCallback((nodeId: string, mode: 'auto' | 'manual') => {
    const node = nodesRef.current.find((entry) => entry.id === nodeId);
    const state = normalizeStoryMemoryState(node?.data.storyMemoryState);
    const merged: typeof state = { ...state, updateMode: mode };
    updateRuntimeNode(nodeId, {
      storyMemoryState: merged,
      storyMemoryStatus: mode === 'manual' ? 'Auto-updates paused (manual mode)' : 'Auto-updates active',
    });
    setNodes((currentNodes) => currentNodes.map((entry) =>
      entry.id === nodeId ? { ...entry, data: { ...entry.data, storyMemoryState: merged } } : entry));
  }, [updateRuntimeNode, setNodes]);

  const resetStoryMemory = useCallback(async (nodeId: string) => {
    updateRuntimeNode(nodeId, {
      storyMemoryState: defaultStoryMemoryState,
      storyMemoryStatus: 'Memory reset — the conversation is untouched',
    });
    setNodes((currentNodes) => currentNodes.map((entry) =>
      entry.id === nodeId ? { ...entry, data: { ...entry.data, storyMemoryState: defaultStoryMemoryState } } : entry));
  }, [updateRuntimeNode, setNodes]);

  // ---- Character Memory actions ----

  const removeCharacterMemory = useCallback((nodeId: string, characterId: string, memoryId: string) => {
    const node = nodesRef.current.find((entry) => entry.id === nodeId);
    const state = normalizeCharacterMemoryState(node?.data.characterMemoryState);
    const list = state.memories[characterId]?.filter((memory) => memory.id !== memoryId) ?? [];
    const merged = { memories: { ...state.memories, [characterId]: list } };
    updateRuntimeNode(nodeId, {
      characterMemoryState: merged,
      characterMemoryStatus: `Deleted memory ${memoryId}`,
    });
    setNodes((currentNodes) => currentNodes.map((entry) =>
      entry.id === nodeId ? { ...entry, data: { ...entry.data, characterMemoryState: merged } } : entry));
  }, [updateRuntimeNode, setNodes]);

  const addCharacterMemory = useCallback((nodeId: string, characterId: string, text: string) => {
    const node = nodesRef.current.find((entry) => entry.id === nodeId);
    const state = normalizeCharacterMemoryState(node?.data.characterMemoryState);
    const character = storyCharactersFromNodes(nodesRef.current)
      .find((entry) => entry.id === characterId);
    const memory: CharacterMemoryRecord = {
      id: `memory-${Math.random().toString(36).slice(2, 10)}`,
      characterId,
      characterName: character?.name ?? character?.label ?? characterId,
      text,
      createdAt: new Date().toISOString(),
      sourceMessageId: 0,
      origin: 'user',
      keywords: memoryKeywords(text),
    };
    const merged = { memories: { ...state.memories, [characterId]: [...(state.memories[characterId] ?? []), memory] } };
    updateRuntimeNode(nodeId, {
      characterMemoryState: merged,
      characterMemoryStatus: `Added user memory to ${memory.characterName}`,
    });
    setNodes((currentNodes) => currentNodes.map((entry) =>
      entry.id === nodeId ? { ...entry, data: { ...entry.data, characterMemoryState: merged } } : entry));
  }, [updateRuntimeNode, setNodes]);

  const resetCharacterMemory = useCallback(async (nodeId: string, characterId: string | null) => {
    const node = nodesRef.current.find((entry) => entry.id === nodeId);
    const state = normalizeCharacterMemoryState(node?.data.characterMemoryState);
    const merged = characterId === null
      ? defaultCharacterMemoryState
      : (() => {
          const memories = { ...state.memories };
          delete memories[characterId];
          return { memories };
        })();
    updateRuntimeNode(nodeId, {
      characterMemoryState: merged,
      characterMemoryStatus: characterId === null ? 'All character memories reset' : `Reset memories for ${characterId}`,
    });
    setNodes((currentNodes) => currentNodes.map((entry) =>
      entry.id === nodeId ? { ...entry, data: { ...entry.data, characterMemoryState: merged } } : entry));
  }, [updateRuntimeNode, setNodes]);

    const refreshStoryMemory = useCallback(async (nodeId: string) => {
    const node = nodesRef.current.find((entry) => entry.id === nodeId);
    if (!node || node.data.nodeType !== 'story-memory' || !node.data.connectionId) {
      return;
    }
    const state = normalizeStoryMemoryState(node.data.storyMemoryState);
    const pending = storyMemoryPendingMessages(messagesRef.current, state.lastCoveredMessageId);
    if (pending.length === 0) {
      updateRuntimeNode(nodeId, { storyMemoryStatus: 'Nothing new to summarize yet' });
      return;
    }
    updateRuntimeNode(nodeId, { storyMemoryStatus: `Updating story memory (${pending.length} new message(s)) ...` });
    try {
      const result = await nodeLlm.complete({
        connectionId: node.data.connectionId,
        nodeId,
        label: 'Story Memory Update',
        prompt: buildStoryMemoryPrompt({
          existingSummary: state.summaryText,
          newEvents: storyMemoryEventsText(pending),
          promptText: storyMemoryPromptText(node),
        }),
        fastTask: true,
      });
      const nextSummary = result.text.trim();
      if (!nextSummary) {
        updateRuntimeNode(nodeId, { storyMemoryStatus: 'Memory update failed — no summary returned' });
        return;
      }
      const merged = {
        summaryText: nextSummary,
        lastCoveredMessageId: Math.max(...pending.map((message) => message.id), state.lastCoveredMessageId),
        lastUpdatedTurn: pending[pending.length - 1]?.turnNumber ?? state.lastUpdatedTurn,
        lastUpdatedAt: new Date().toISOString(),
        updateMode: state.updateMode,
      };
      updateRuntimeNode(nodeId, {
        storyMemoryState: merged,
        storyMemoryStatus: `Memory updated: ${pending.length} new message(s) folded in`,
      });
      setNodes((currentNodes) => currentNodes.map((entry) =>
        entry.id === nodeId ? { ...entry, data: { ...entry.data, storyMemoryState: merged } } : entry));
    } catch {
      updateRuntimeNode(nodeId, { storyMemoryStatus: 'Memory update failed — connection error' });
    }
  }, [updateRuntimeNode, setNodes, nodeLlm, messagesRef]);

  const storyMemoryActions = useMemo(() => ({
    setStoryMemoryText,
    setStoryMemoryUpdateMode,
    refreshStoryMemory,
    resetStoryMemory,
  }), [setStoryMemoryText, setStoryMemoryUpdateMode, refreshStoryMemory, resetStoryMemory]);

  const characterMemoryActions = useMemo(() => ({
    removeCharacterMemory,
    addCharacterMemory,
    resetCharacterMemory,
  }), [removeCharacterMemory, addCharacterMemory, resetCharacterMemory]);

  // ---- Lorebook actions (Phase 1: story-scoped lorebook files) ----
  const lorebookFileLoader = useCallback(async (fileName: string): Promise<string | null> => {
    try {
      const result = await window.rpgraph?.loadFile?.(fileName, '', 'lorebooks');
      const value = result?.value;
      return value && typeof value === 'object' ? JSON.stringify(value) : null;
    } catch {
      return null;
    }
  }, []);

  const setLorebookFileNamesForNode = useCallback((nodeId: string, fileNames: string[]) => {
    updateRuntimeNode(nodeId, { lorebookFileNames: fileNames });
    setNodes((currentNodes) => currentNodes.map((node) =>
      node.id === nodeId ? { ...node, data: { ...node.data, lorebookFileNames: fileNames } } : node));
  }, [updateRuntimeNode, setNodes]);

  const setLorebookGlobalFileNamesForNode = useCallback((nodeId: string, fileNames: string[]) => {
    updateRuntimeNode(nodeId, { lorebookGlobalFileNames: fileNames });
    setNodes((currentNodes) => currentNodes.map((node) =>
      node.id === nodeId ? { ...node, data: { ...node.data, lorebookGlobalFileNames: fileNames } } : node));
  }, [updateRuntimeNode, setNodes]);

  const setLorebookInjectionSettingsForNode = useCallback((nodeId: string, settings: {
    sectionLabel?: string;
    includeBeforeContext?: boolean;
    includeAfterContext?: boolean;
  }) => {
    const node = nodesRef.current.find((entry) => entry.id === nodeId);
    const merged = { ...lorebookInjectionSettings(node?.data.lorebookInjectionSettings), ...settings };
    updateRuntimeNode(nodeId, { lorebookInjectionSettings: merged });
    setNodes((currentNodes) => currentNodes.map((entry) =>
    entry.id === nodeId ? { ...entry, data: { ...entry.data, lorebookInjectionSettings: merged } } : entry));
    }, [updateRuntimeNode, setNodes]);

  const importLorebookFileForNode = useCallback(async (): Promise<string | null> => {
    try {
      const file = await window.rpgraph?.loadJsonFile?.({ title: 'Import Lorebook JSON' });
      if (!file || file.canceled || !file.contents) {
        return null;
      }
      const parsed = JSON.parse(file.contents) as unknown;
      const { lorebook, warnings } = importLorebook(parsed, file.fileName ?? 'imported-lorebook');
      if (warnings.length > 0) {
        notifySystem('info', `Lorebook imported with ${warnings.length} compatibility note(s): ${warnings[0].message}`);
      }
      const save = await window.rpgraph?.saveLorebook?.(lorebook.name || (file.fileName ?? 'imported-lorebook'), lorebook, 'plain', '', false);
      if (!save || save.conflict) {
        notifySystem('warning', save?.conflict
          ? `A lorebook named "${save.fileName}" already exists.`
          : 'The lorebook could not be saved.');
        return save?.fileName ?? null;
      }
      notifySystem('info', `Lorebook saved as ${save.fileName}`);
      return save.fileName;
    } catch (error) {
      notifySystem('error', `Lorebook import failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }, [notifySystem]);

  const importLorebookFileGlobalForNode = useCallback(async (nodeId: string): Promise<string | null> => {
    const fileName = await importLorebookFileForNode();
    if (fileName) {
      const node = nodesRef.current.find((entry) => entry.id === nodeId);
      if (node && node.data.nodeType === 'lorebook') {
        const current = Array.isArray(node.data.lorebookGlobalFileNames) ? node.data.lorebookGlobalFileNames : [];
        if (!current.includes(fileName)) {
          setLorebookGlobalFileNamesForNode(node.id, [...current, fileName]);
          notifySystem('info', `Lorebook "${fileName}" connected as global (workflow scope).`);
        }
      }
    }
    return fileName;
  }, [importLorebookFileForNode, notifySystem, setLorebookGlobalFileNamesForNode]);

  const exportLorebookFileFromNode = useCallback(async (fileName: string): Promise<string | null> => {
    try {
      const text = await lorebookFileLoader(fileName);
      if (text === null) {
        return 'The lorebook file could not be loaded.';
      }
      const lorebook = normalizeLorebook(JSON.parse(text));
      const exported = exportStWorldInfo(lorebook);
      const result = await window.rpgraph?.saveRpgraphFileToPath?.({
        kind: 'lorebook',
        name: `${lorebook.name || fileName.replace(/\.json$/i, '')} (ST World Info)`,
        lorebook: exported,
        protection: 'plain',
        password: '',
      });
      if (result?.canceled) {
        return null;
      }
      notifySystem('info', 'Lorebook exported as SillyTavern World Info JSON.');
      return null;
    } catch (error) {
      return `Lorebook export failed: ${error instanceof Error ? error.message : String(error)}`;
    }
  }, [lorebookFileLoader, notifySystem]);

  const saveLorebookTextForNode = useCallback(async (fileName: string, text: string): Promise<string | null> => {
    try {
      const lorebook = normalizeLorebook(JSON.parse(text));
      const save = await window.rpgraph?.saveLorebook?.(fileName, lorebook, 'plain', '', true);
      if (!save || save.conflict) {
        return save?.conflict ? 'A file with this name already exists.' : 'The lorebook could not be saved.';
      }
      return null;
    } catch (error) {
      return `Save failed: ${error instanceof Error ? error.message : String(error)}`;
    }
  }, []);

  const listLorebookFilesForEditor = useCallback(async () => {
    const files = await window.rpgraph?.listFiles?.() ?? [];
    return files
      .filter((file) => file.type === 'lorebook')
      .map((file) => ({
        fileName: file.fileName,
        name: file.name,
      }));
  }, []);

  const deleteLorebookFileForEditor = useCallback(async (fileName: string): Promise<string | null> => {
    try {
      if (!window.rpgraph?.deleteFile) {
        return 'Deleting lorebook files is unavailable in this session.';
      }
      await window.rpgraph.deleteFile(fileName, 'lorebooks');
      notifySystem('info', `Deleted lorebook file "${fileName}".`);
      return null;
    } catch (error) {
      return `Delete failed: ${error instanceof Error ? error.message : String(error)}`;
    }
  }, [notifySystem]);

  const lorebookEditorActions = useMemo(() => ({
    loadLorebookText: lorebookFileLoader,
    saveLorebookText: saveLorebookTextForNode,
    listLorebookFiles: listLorebookFilesForEditor,
    deleteLorebookFile: deleteLorebookFileForEditor,
    setLorebookFileNames: setLorebookFileNamesForNode,
    setLorebookGlobalFileNames: setLorebookGlobalFileNamesForNode,
    setLorebookInjectionSettings: setLorebookInjectionSettingsForNode,
    importLorebookFile: importLorebookFileForNode,
    importLorebookFileGlobal: (nodeId: string) => importLorebookFileGlobalForNode(nodeId),
    exportLorebookFile: exportLorebookFileFromNode,
  }), [
    lorebookFileLoader,
    saveLorebookTextForNode,
    listLorebookFilesForEditor,
    deleteLorebookFileForEditor,
    setLorebookFileNamesForNode,
    setLorebookGlobalFileNamesForNode,
    setLorebookInjectionSettingsForNode,
    importLorebookFileForNode,
    importLorebookFileGlobalForNode,
    exportLorebookFileFromNode,
  ]);

  const openLorebookPickerForNode = useCallback(async (nodeId: string) => {
    setTextDialogView('lorebook-editor');
    setTextDialogNodeId(nodeId);
  }, []);

  // Devices & inventory: validated per-character transitions, persisted in the RP save.
  // The turn extractor awaits a model call; it reads this afterwards so manual edits made meanwhile survive.
  const devicesByCharacterRef = useRef(devicesByCharacter);
  useEffect(() => {
    devicesByCharacterRef.current = devicesByCharacter;
  }, [devicesByCharacter]);
  const viewedCharacterDevices = useMemo(() => {
    const current = viewedPhoneCharacter ? devicesByCharacter[viewedPhoneCharacter.id] : undefined;
    return current ? normalizeCharacterDevices(current) : emptyCharacterDevices();
  }, [devicesByCharacter, viewedPhoneCharacter]);
  const viewedHasLaptop = viewedCharacterDevices.devices.laptop.ownership !== 'none';

  function transitionDevices(characterId: string, action: DeviceTransition): string | null {
    if (!characterId) {
      notifySystem('warning', 'Select a character first.');
      return 'Select a character first.';
    }
    // Latest state, not this render's: laptop replies land later, and quick saves follow each other.
    const current = devicesByCharacterRef.current[characterId];
    const dev = current ? normalizeCharacterDevices(current) : emptyCharacterDevices();
    const result = applyDeviceTransition(dev, action);
    if (result.error) {
      notifySystem('warning', result.error);
      return result.error;
    }
    devicesByCharacterRef.current = { ...devicesByCharacterRef.current, [characterId]: result.state };
    setDevicesByCharacter((prev) => ({ ...prev, [characterId]: result.state }));
    if (turnsRef.current.length > 0) bumpSessionDirty();
    return null;
  }

  /**
   * Money moved from a phone app: the bank message and the inventory change are committed
   * as one turn, so Undo takes both back.
   */
  function commitMoneyAction(
    owner: StorybookCharacter,
    action: (devices: CharacterDevices, bankBalance: number, turnId?: string) =>
      | { ok: true; devices: CharacterDevices; bankTransfer?: MessageRecord['bankTransfer']; historyText?: string; infoTitle?: string; infoText?: string }
      | { ok: false; error: string },
  ): boolean {
    if (isRunning || activeTurnCollectorRef.current) {
      notifySystem('warning', 'Wait for the current run to finish first.');
      return false;
    }
    // The last turn's own cash and item changes must land first, or undo would roll back the wrong one.
    if (inventoryRequestsRef.current.size > 0) {
      notifySystem('warning', 'The last turn is still being checked for item and money changes. Try again in a moment.');
      return false;
    }
    const before = devicesByCharacterRef.current;
    const current = before[owner.id] ? normalizeCharacterDevices(before[owner.id]) : emptyCharacterDevices();
    const bankBalance = bankingBalanceForCharacter(owner, messagesRef.current);
    const preview = action(current, bankBalance);
    if (!preview.ok) {
      notifySystem('warning', preview.error);
      return false;
    }
    const saved = commitLocalAppTurn([{
      role: 'output',
      originalText: preview.bankTransfer ? bankTransferHistoryText(preview.bankTransfer) : preview.historyText ?? '',
      includeInHistory: true,
      ...(preview.bankTransfer
        ? { bankTransfer: preview.bankTransfer }
        : { outputActionInfoBoxes: [{ title: preview.infoTitle ?? '', text: preview.infoText ?? '' }] }),
      rpDateTime: rpTimeTrackingEnabled ? latestHistoryRpDateTime(messagesRef.current) : undefined,
    }], (turnId) => {
      const applied = action(current, bankBalance, turnId);
      if (!applied.ok) return false;
      devicesByCharacterRef.current = { ...before, [owner.id]: applied.devices };
      return true;
    });
    if (!saved) devicesByCharacterRef.current = before;
    setDevicesByCharacter(devicesByCharacterRef.current);
    if (saved) bumpSessionDirty();
    return saved;
  }

  function submitBankCashTransfer({ owner, ...request }: {
    owner: StorybookCharacter;
    direction: 'withdraw' | 'deposit';
    amount: number;
    note?: string;
  }) {
    return commitMoneyAction(owner, (devices, bankBalance, turnId) =>
      applyBankCashOperation({ ...request, characterName: owner.name, bankBalance, devices, turnId }));
  }

  function submitMarketplaceBuy({ owner, ...request }: {
    owner: StorybookCharacter;
    listingId: string;
    paymentMethod: MarketplacePaymentMethod;
  }) {
    return commitMoneyAction(owner, (devices, bankBalance, turnId) =>
      applyMarketplaceBuy({ ...request, characterName: owner.name, bankBalance, devices, turnId }));
  }

  function submitMarketplaceSell({ owner, ...request }: {
    owner: StorybookCharacter;
    itemId: string;
    price: number;
    paymentMethod: MarketplacePaymentMethod;
  }) {
    return commitMoneyAction(owner, (devices, _bankBalance, turnId) =>
      applyMarketplaceSell({ ...request, characterName: owner.name, devices, turnId }));
  }

  const cryptoMarket = useMemo(() => cryptoMarketForTurns(turns), [turns]);

  function submitCryptoBuy({ owner, ...request }: { owner: StorybookCharacter; symbol: CryptoSymbol; usdAmount: number }) {
    return commitMoneyAction(owner, (devices, bankBalance, turnId) => applyCryptoBuy({
      ...request, price: cryptoMarket[request.symbol].price, characterName: owner.name, bankBalance, devices, turnId }));
  }

  function submitCryptoSell({ owner, ...request }: { owner: StorybookCharacter; symbol: CryptoSymbol; units: number }) {
    return commitMoneyAction(owner, (devices, _bankBalance, turnId) => applyCryptoSell({
      ...request, price: cryptoMarket[request.symbol].price, characterName: owner.name, devices, turnId }));
  }

  async function refreshMarketplaceListings(query: string): Promise<void> {
    const owner = viewedPhoneCharacter;
    if (!owner) throw new Error('Select a character first.');
    if (!helperConnectionId) {
      throw new Error('Connect a text model in Providers to generate custom Marketplace listings.');
    }
    const currentDev = devicesByCharacterRef.current[owner.id]
      ? normalizeCharacterDevices(devicesByCharacterRef.current[owner.id])
      : emptyCharacterDevices();
    const characterInfo = [
      owner.profile.description,
      owner.profile.personality,
      owner.profile.speechStyle,
    ]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join('\n');
    const storySnippet = messagesRef.current
      .filter((m) => m.includeInHistory && m.originalText.trim())
      .slice(-4)
      .map((m) => m.originalText.trim())
      .join('\n');
    const prompt = buildMarketplaceListingsPrompt({
      characterName: owner.name,
      characterInfo,
      storySnippet,
      query,
      ownsLaptop: currentDev.devices.laptop.ownership !== 'none',
    });
    const epoch = sessionEpochRef.current;
    const reply = await nodeLlm.complete({
      connectionId: helperConnectionId,
      nodeId: 'marketplace-listings',
      label: 'Marketplace Listings',
      prompt,
      fastTask: true,
    });
    if (sessionEpochRef.current !== epoch) return;
    const parsed = parseMarketplaceListingsResponse(reply.text);
    if (parsed.length === 0) {
      throw new Error('Could not parse AI Marketplace listings. Try again.');
    }
    const latestDev = devicesByCharacterRef.current[owner.id]
      ? normalizeCharacterDevices(devicesByCharacterRef.current[owner.id])
      : emptyCharacterDevices();
    const existingMarket = latestDev.marketplace ?? emptyMarketplaceState();
    transitionDevices(owner.id, {
      type: 'set-marketplace-state',
      marketplace: {
        ...existingMarket,
        listings: parsed,
        ...(query.trim() ? { lastQuery: query.trim() } : { lastQuery: undefined }),
      },
    });
  }

  function openInventoryForViewedCharacter(tab: 'inventory' | 'wallet' = 'inventory') {
    const id = viewedPhoneCharacter?.id ?? playerCharacters[0]?.id ?? '';
    if (!id) {
      notifySystem('warning', 'No character available for inventory.');
      return;
    }
    setInventoryCharacterId(id);
    setInventoryInitialTab(tab);
    setShowInventoryDialog(true);
  }

  const inventoryCharacter =
    playerCharacters.find((character) => character.id === inventoryCharacterId) ??
    viewedPhoneCharacter ??
    playerCharacters[0];

  function currentSessionState(name: string): SessionV2CurrentStateInput {
    const openingMessages = messages.filter((message) => message.isOpening);
    return {
      name,
      settings: {
        englishProcessingEnabled,
        inputTranslationOnlyEnabled,
        displayLanguage,
      },
      workflowVariables: workflowSettingsValuesRef.current,
      npcParticipants: npcParticipants.current(),
      characterColorSlots,
      turns: turnsRef.current,
      turnCheckpoints: turnCheckpointsRef.current,
      openingMessages,
      phoneSeenByConversation,
      bankingSeenByCharacter,
      phoneAppSeenByCharacter,
      bankingContactsByCharacter,
      socialLikesByAccount,
      dynamicSocialUsers,
      socialConnectionsByCharacter: savedSocialConnectionsByCharacter,
      onlyFriendsPurchasesByCharacter,
      phoneDividerAfterByConversation,
      recentlyUsedEmojis,
      phoneNotesByCharacter,
      chatGpdChatsByCharacter,
      devicesByCharacter: devicesByCharacterRef.current,
    };
  }

  async function currentSession(name: string): Promise<RpgraphSessionV2> {
    if (activeRunRef.current) throw new Error('Wait for the current run to finish before replacing or saving the RP.');
    if (nodesRef.current.length === 0) throw new Error('No workflow is loaded. Open a workflow before saving an RP.');
    const savedAt = new Date().toISOString();
    const session = sessionV2FromCurrentState(
      currentSessionState(name),
      currentWorkflow(),
      nodesRef.current,
      savedAt,
    );
    session.metadata.workflowFileName = activeWorkflowFileName ?? undefined;
    session.metadata.workflowDisplayName = fileDisplayName(activeWorkflowFileName);
    session.metadata.storybookDisplayNames = Object.fromEntries(
      nodesRef.current.filter(isStorybookSourceNode).flatMap(node => {
        const name = fileDisplayName(node.data.storybookFileName);
        return name ? [[node.id, name]] : [];
      }),
    );
    session.metadata.storybookFileNames = Object.fromEntries(nodesRef.current
      .filter((node) => isStorybookSourceNode(node) && node.data.storybookFileName)
      .map((node) => [node.id, node.data.storybookFileName as string]));
    session.metadata.lorebookFileNames = Object.fromEntries(nodesRef.current
      .filter((node) => node.data.kind === undefined && node.data.nodeType === 'lorebook'
        && Array.isArray(node.data.lorebookFileNames) && node.data.lorebookFileNames.length > 0)
      .map((node) => [node.id, [...node.data.lorebookFileNames!] as string[]]));
    session.metadata.lorebookGlobalFileNames = Object.fromEntries(nodesRef.current
      .filter((node) => node.data.kind === undefined && node.data.nodeType === 'lorebook'
        && Array.isArray(node.data.lorebookGlobalFileNames) && node.data.lorebookGlobalFileNames.length > 0)
      .map((node) => [node.id, [...node.data.lorebookGlobalFileNames!] as string[]]));
    return session;
  }

  function latestSessionTurnNumber(session: RpgraphSessionV2) {
    return latestSessionV2TurnNumber(session);
  }

  function suggestedSessionName() {
    return suggestedSessionNameFromCharacters(storyCharactersFromNodes(nodesRef.current));
  }

  function suggestedWorkflowName() {
    return suggestedWorkflowNameFromPath(activeWorkflowPath);
  }

  /** Finds the Storybook node a file action targets, or explains what is missing. */
  function storybookNodeForFileAction(action: string) {
    const storybookNode =
      nodesRef.current.find((node) => node.id === storybookCreatorNodeId && node.data.nodeType === 'rp-storybook') ??
      nodesRef.current.find((node) => node.data.nodeType === 'rp-storybook');
    if (!storybookNode) {
      throw new Error(nodesRef.current.length === 0
        ? `No workflow is loaded. Open a workflow before ${action}.`
        : `Add an RP Storybook V3 node before ${action}.`);
    }
    return storybookNode;
  }

  function currentStorybookForSave() {
    const storybookNode = storybookNodeForFileAction('saving a storybook file');
    const storybook = storybookNode.data.storybookJson
      ? parseRpStorybookJson(storybookNode.data.storybookJson)
      : emptyRpStorybook;
    return {
      storybook,
      name: fileDisplayName(storybookNode.data.storybookFileName)
        ?? (storybook.title || 'storybook'),
      nodeId: storybookNode.id,
    };
  }

  function clearCurrentSession() {
    if (activeRunRef.current) throw new Error('Wait for the current run to finish before replacing or saving the RP.');
    resetPanelSession();
    stopDialogueVoice();
    setDraftCommands([]);
    setDraftImages([]);
    setEditingMessageId(null);
    setEditingDraft('');
    setPreviewImage(null);
    npcParticipants.reset();
    clearTemporaryReferenceImages();
    clearTurnTraces();
    lastRunDebugRef.current = null;
    messagesRef.current = [];
    setMessages([]);
    turnsRef.current = [];
    setTurns([]);
    turnCheckpointsRef.current = [];
    setTurnCheckpoints([]);
    setPhoneSeenByConversation({});
    setBankingSeenByCharacter({});
    setPhoneAppSeenByCharacter({});
    setBankingContactsByCharacter({});
    setSocialLikesByAccount({});
    setDynamicSocialUsers({});
    setSocialConnectionsByCharacter({});
    setOnlyFriendsPurchasesByCharacter({});
    setPhoneDividerAfterByConversation({});
    setOpenedPhoneConversationKey('');
    setRecentlyUsedEmojis([]);
    setRecentChatCharacterIds([]);
    sessionEpochRef.current += 1;
    markSessionClean();
    detachRecoverySession();
    setNpcCandidates([]);
    setNpcCaptureError(null);
    devicesByCharacterRef.current = {};
    setPhoneNotesByCharacter({});
    setDevicesByCharacter({});
    setChatGpdChatsByCharacter({});
    resetSystemLog();
    setActiveSessionFileName(null);
    setActiveSessionSavedTurn(null);
    activeSessionPathRef.current = null;
    setActiveSessionProtection('plain');
    activeSessionPasswordRef.current = '';
    setActiveStorybookProtection('plain');
    // Clearing chat history alone must not remove protection from the loaded cast.
    setSessionName('');
    setDraft('');
    nextMessageIdRef.current = 1;
  }

  function clearWorkspace() {
    clearCurrentSession();
    commitNodes([]);
    commitEdges([]);
    pendingViewport.current = undefined;
    pendingFitView.current = false;
    setNodeMenu(null);
    resetNodeContextMenuState();
    clearDeletedNodeRestoreStack();
    setTextDialogNodeId(null);
    setJsonDialogNodeId(null);
    activeWorkflowResetSnapshotRef.current = null;
    activateWorkflowPath(null);
  }

  function applyLoadedRpgraphFile(
    result: {
      fileName: string;
      name: string;
      filePath: string;
      type: SavedFileSummary['type'];
      protection: SavedFileSummary['protection'];
      value: unknown;
    },
    password = '',
  ) {
    if (activeRunRef.current) throw new Error('Wait for the current run to finish before loading a file.');
    if (result.type === 'workflow') {
      const hydratedWorkflow = prepareLoadedWorkflow(result.value);
      clearCurrentSession();
      setActiveWorkflowProtection(result.protection === 'encrypted' ? 'encrypted' : 'plain');
      commitHydratedWorkflow(
        hydratedWorkflow,
        result.protection === 'plain' ? result.filePath : null,
        'Loaded workflow',
        result.fileName,
        result.protection === 'encrypted' ? result.fileName : undefined,
        true,
        result.name,
      );
      setWorkspacePassword(result.protection === 'encrypted' ? password : '');
      setWorkflowNameDraft(result.name);
      setSelectedFile(result.fileName);
      setWorkflowOverwritePending(false);
      setFileStorageStatus(`Started new session from workflow: ${result.name}`);
      setSessionPasswordAction(null);
      setShowFiles(false);
      return;
    }
    if (result.type === 'storybook') {
      if (result.protection === 'encrypted') checkImportedPassword(password);
      const storybookNode = storybookNodeForFileAction('opening a storybook file');
      const applied = applyStorybookToNode(
        storybookNode.id,
        result.value,
        result.fileName,
        result.filePath,
        result.protection === 'encrypted' ? 'Loaded encrypted storybook' : 'Loaded storybook',
        result.protection === 'encrypted' ? 'encrypted' : 'plain',
      );
      if (!applied) {
        setFileStorageStatus('Cannot load storybook: it conflicts with the running chat history.');
        return false;
      }
      setActiveStorybookProtection(result.protection === 'encrypted' ? 'encrypted' : 'plain');
      if (result.protection === 'encrypted') setWorkspacePassword(password);
      setSelectedFile(result.fileName);
      setFileStorageStatus(`Loaded storybook: ${result.name}`);
      setSessionPasswordAction(null);
      setShowFiles(false);
      return;
    }
    if (result.type === 'character-card') {
      if (!getAccountPassword() && result.protection === 'encrypted' && (!workspacePasswordRef.current || workspacePasswordRef.current !== password)) {
        throw new Error('Open a protected Storybook or RP Save with the matching character password first.');
      }
      const storybookNode = storybookNodeForFileAction('importing a character card');
      applyCharacterCardToNode(storybookNode.id, result.value, result.fileName);
      setSelectedFile(result.fileName);
      setFileStorageStatus(`Imported character card: ${result.name}`);
      setSessionPasswordAction(null);
      setShowFiles(false);
      return;
    }
    const session = migrateStoredSession(result.value);
    if (!isRpgraphSessionV2(session)) {
      throw new Error('The selected file does not contain a valid RPGraph file.');
    }
    applySessionFile(
      result.fileName,
      result.name,
      result.filePath,
      result.protection,
      session,
      result.protection === 'encrypted' ? password : '',
    );
  }

  function applySessionFile(
    fileName: string,
    name: string,
    filePath: string,
    protection: SavedFileSummary['protection'],
    session: RpgraphSessionV2,
    password: string,
  ) {
    if (activeRunRef.current) throw new Error('Wait for the current run to finish before loading an RP.');
    // Prepare everything that can fail before touching any state, so a
    // corrupted session cannot leave a half-loaded mix of old and new data.
    const hydratedWorkflow = prepareLoadedWorkflow(workflowV2ToWorkflowFile(session.workflow), false);
    hydratedWorkflow.nodes = hydratedWorkflow.nodes.map((node) => {
      const storybookFileName = session.metadata.storybookFileNames?.[node.id];
      const lorebookFileNames = session.metadata.lorebookFileNames?.[node.id];
      const globalLorebookFileNames = session.metadata.lorebookGlobalFileNames?.[node.id];
      if (isStorybookSourceNode(node) && storybookFileName) {
        return { ...node, data: { ...node.data, storybookFileName } };
      }
      if (node.data.kind === undefined && node.data.nodeType === 'lorebook'
        && (lorebookFileNames || globalLorebookFileNames)) {
        return {
          ...node,
          data: {
            ...node.data,
            ...(lorebookFileNames ? { lorebookFileNames: [...lorebookFileNames] } : {}),
            ...(globalLorebookFileNames ? { lorebookGlobalFileNames: [...globalLorebookFileNames] } : {}),
          },
        };
      }
      return node;
    });
    const sessionState = appStateFromSessionV2(session);
    const canonicalAppointments = normalizedEventAppointments(
      appointmentsFromEventEntities(session.entities.events),
    );
    const resetNodes = hydratedWorkflow.nodes.map((node) =>
        node.data.nodeType === 'character-stats'
          ? {
              ...node,
              data: { ...node.data, ...resetCharacterStatsRuntimeData() } as WorkflowNodeData,
            }
          : node,
    );
    const loadedRuntimeNodes = restoreTurnRuntime(resetNodes, sessionState.currentRuntime).map((node) =>
      node.data.kind === undefined && node.data.nodeType === 'event-manager'
        ? {
            ...node,
            data: {
              ...node.data,
              eventAppointments: canonicalAppointments,
              eventStatus: canonicalAppointments.length
                ? `Loaded ${canonicalAppointments.length} RP save events`
                : node.data.eventStatus,
            } as WorkflowNodeData,
          }
        : node,
    );
    clearTurnTraces();
    lastRunDebugRef.current = null;
    setActiveWorkflowProtection(protection === 'encrypted' ? 'encrypted' : 'plain');
    setActiveStorybookProtection('plain');
    commitHydratedWorkflow(
      hydratedWorkflow,
      null,
      'Loaded session workflow',
      session.metadata.workflowFileName || 'Workflow from RP Save',
      session.metadata.workflowFileName || 'Workflow from RP Save',
      false,
      session.metadata.workflowDisplayName,
    );
    npcParticipants.restore(sessionState.npcParticipants);
    setCharacterColorSlots(sessionState.characterColorSlots);
    workflowFromRpSaveRef.current = true;
    const openingMessages = sessionState.openingMessages;
    const loadedTurns = sessionState.turns;
    const loadedMessages = [
      ...openingMessages,
      ...flattenTurnMessages(loadedTurns),
    ];
    messagesRef.current = loadedMessages;
    setMessages(loadedMessages);
    turnsRef.current = loadedTurns;
    setTurns(loadedTurns);
    setTurnCheckpoints(sessionState.turnCheckpoints);
    const loadedReadState = clampPhoneReadState({
      phoneSeenByConversation: sessionState.phoneSeenByConversation,
      bankingSeenByCharacter: sessionState.bankingSeenByCharacter,
      phoneAppSeenByCharacter: sessionState.phoneAppSeenByCharacter,
      phoneDividerAfterByConversation: sessionState.phoneDividerAfterByConversation,
    }, loadedMessages.reduce((highest, message) => Math.max(highest, message.id), 0));
    setPhoneSeenByConversation(loadedReadState.phoneSeenByConversation);
    setBankingSeenByCharacter(loadedReadState.bankingSeenByCharacter);
    setPhoneAppSeenByCharacter(loadedReadState.phoneAppSeenByCharacter);
    setBankingContactsByCharacter(sessionState.bankingContactsByCharacter);
    setSocialLikesByAccount(sessionState.socialLikesByAccount);
    setDynamicSocialUsers(sessionState.dynamicSocialUsers);
    setSocialConnectionsByCharacter(sessionState.socialConnectionsByCharacter);
    setOnlyFriendsPurchasesByCharacter(sessionState.onlyFriendsPurchasesByCharacter);
    setPhoneDividerAfterByConversation(loadedReadState.phoneDividerAfterByConversation);
    setRecentlyUsedEmojis(sessionState.recentlyUsedEmojis ?? []);
    sessionEpochRef.current += 1;
    markSessionClean();
    detachRecoverySession();
    setNpcCandidates([]);
    setNpcCaptureError(null);
    devicesByCharacterRef.current = sessionState.devicesByCharacter;
    setPhoneNotesByCharacter(sessionState.phoneNotesByCharacter);
    setDevicesByCharacter(sessionState.devicesByCharacter);
    setChatGpdChatsByCharacter(sessionState.chatGpdChatsByCharacter);
    setRecentChatCharacterIds([]);
    setOpenedPhoneConversationKey('');
    resetSystemLog();
    setEnglishProcessingEnabled(sessionState.settings.englishProcessingEnabled);
    setInputTranslationOnlyEnabled(sessionState.settings.inputTranslationOnlyEnabled ?? false);
    setDisplayLanguage(sessionState.settings.displayLanguage);
    replaceWorkflowSettingsValues(sessionState.workflowVariables);
    commitNodes(loadedRuntimeNodes);
    npcParticipants.restoreImports(sessionState.importedNpcs, loadedMessages);
    setTurnCheckpoints(npcParticipants.captureHistory(loadedMessages, loadedTurns, sessionState.turnCheckpoints));
    setActiveSessionFileName(fileName);
    setActiveSessionSavedTurn(latestSessionTurnNumber(session));
    activeSessionPathRef.current = filePath;
    setActiveSessionProtection(protection === 'encrypted' ? 'encrypted' : 'plain');
    activeSessionPasswordRef.current = protection === 'encrypted' ? password : '';
    setWorkspacePassword(protection === 'encrypted' ? password : '');
    setSessionName(name);
    rememberFileDisplayName(fileName, name);
    if (session.metadata.workflowFileName && session.metadata.workflowDisplayName) {
      rememberFileDisplayName(session.metadata.workflowFileName, session.metadata.workflowDisplayName);
    }
    for (const [nodeId, displayName] of Object.entries(session.metadata.storybookDisplayNames ?? {})) {
      const storybookFileName = session.metadata.storybookFileNames?.[nodeId];
      if (storybookFileName) rememberFileDisplayName(storybookFileName, displayName);
    }
    setDraft('');
    nextMessageIdRef.current =
      loadedMessages.reduce(
        (highest, message) => Math.max(highest, message.id),
        0,
      ) + 1;
    setSessionPassword('');
    setSessionOverwritePending(false);
    setPendingSessionFilePath(null);
    setFileStorageStatus(`Loaded session: ${name}`);
    setSessionPasswordAction(null);
    setShowFiles(false);
  }

  function currentWorkflow(includeStorybook = true): WorkflowFile {
    return workflowSnapshotFromGraph({
      nodes: nodesRef.current,
      edges: edgesRef.current,
      viewport: flowInstanceRef.current?.getViewport(),
      includeStorybook,
    });
  }

  async function currentWorkflowForSave(includeStorybook = true) {
    if (nodesRef.current.length === 0) throw new Error('No workflow is loaded. Open a workflow or add nodes before saving.');
    return currentWorkflow(includeStorybook);
  }

  function prepareLoadedWorkflow(workflow: unknown, hydrateOpeningHistory = true) {
    return hydrateLoadedWorkflow({
      workflow,
      defaultConnectionId: modelFallbackConnectionId,
      modelAssignments,
      connectionIds: new Set(connections.filter(isLlmConnection).map((connection) => connection.id)),
      hydrateOpeningHistory,
    });
  }

  function applyLoadedWorkflow(
    workflow: unknown,
    filePath: string | null,
    status: string,
    fileName?: string | null,
    resetSnapshotFileName?: string,
    hydrateOpeningHistory = true,
  ) {
    // Validate and hydrate before any state is cleared, so a corrupted file
    // cannot wipe the running session.
    const hydratedWorkflow = prepareLoadedWorkflow(workflow, hydrateOpeningHistory);
    clearCurrentSession();
    commitHydratedWorkflow(
      hydratedWorkflow,
      filePath,
      status,
      fileName,
      resetSnapshotFileName,
      hydrateOpeningHistory,
    );
    if (!resetSnapshotFileName) {
      setActiveWorkflowProtection('plain');
      setWorkspacePassword('');
    }
  }

  function commitHydratedWorkflow(
    hydratedWorkflow: HydratedWorkflow,
    filePath: string | null,
    status: string,
    fileName?: string | null,
    resetSnapshotFileName?: string,
    hydrateOpeningHistory = true,
    displayName?: string,
  ) {
    if (activeRunRef.current) throw new Error('Wait for the current run to finish before loading a workflow.');
    resetPanelSession();
    customNodeAssistant.clearState();
    clearTemporaryReferenceImages();
    if (hydrateOpeningHistory) {
      clearTurnTraces();
    }
    const loadedNodes = hydratedWorkflow.nodes;
    workflowFromRpSaveRef.current = false;
    const loadedEdges = hydratedWorkflow.edges;
    commitNodes(loadedNodes);
    commitEdges(loadedEdges);
    if (hydrateOpeningHistory) {
      npcParticipants.restore(hydratedWorkflow.openingNpcParticipants);
      // A new RP uses the latest available external sources.
      const openingTurns = hydratedWorkflow.openingTurns;
      const openingMessages = hydratedWorkflow.openingMessages;
      const openingCheckpoints = hydratedWorkflow.openingCheckpoints;
      messagesRef.current = openingMessages;
      turnsRef.current = openingTurns;
      turnCheckpointsRef.current = openingCheckpoints;
      setTurnCheckpoints(openingCheckpoints);
      setTurns(openingTurns);
      setMessages(openingMessages);
      setTurnCheckpoints(npcParticipants.captureHistory(openingMessages, openingTurns, openingCheckpoints));
      const openingReadState = clampPhoneReadState(
        openingHistoryReadStateFromNodes(loadedNodes, npcParticipants.characters()),
        openingMessages.reduce((highest, message) => Math.max(highest, message.id), 0),
      );
      setPhoneSeenByConversation(openingReadState.phoneSeenByConversation);
      setBankingSeenByCharacter(openingReadState.bankingSeenByCharacter);
      setPhoneAppSeenByCharacter(openingReadState.phoneAppSeenByCharacter);
      setPhoneDividerAfterByConversation(openingReadState.phoneDividerAfterByConversation);
      setBankingContactsByCharacter({});
      setSocialLikesByAccount({});
      setOnlyFriendsPurchasesByCharacter({});
      setPhoneNotesByCharacter(openingHistoryNotesFromNodes(loadedNodes));
      setChatGpdChatsByCharacter(openingHistoryChatGpdChatsFromNodes(loadedNodes));
      setOpenedPhoneConversationKey('');
      nextMessageIdRef.current =
        openingMessages.reduce(
          (highest, message) => Math.max(highest, message.id),
          0,
        ) + 1;
    }
    setNodeMenu(null);
    resetNodeContextMenuState();
    clearDeletedNodeRestoreStack();
    setTextDialogNodeId(null);
    setTextDialogView('text');
    setJsonDialogNodeId(null);
    activeWorkflowResetSnapshotRef.current = resetSnapshotFileName
      ? {
        workflow: structuredClone(hydratedWorkflow.workflow),
        fileName: resetSnapshotFileName,
      }
      : null;
    activateWorkflowPath(filePath, fileName);
    const loadedName = displayName ?? fileDisplayName(fileName ?? (filePath ? workflowName(filePath) : null)) ?? 'Workflow from RP Save';
    notifySystem('info', `${status}: ${loadedName.replace(/\.json$/i, '')}`);
    pendingViewport.current = hydratedWorkflow.workflow.viewport;
    pendingFitView.current = !hydratedWorkflow.workflow.viewport;
    const initializedFlow = flowInstanceRef.current;
    if (initializedFlow) {
      if (hydratedWorkflow.workflow.viewport) {
        void initializedFlow.setViewport(hydratedWorkflow.workflow.viewport);
      } else {
        void initializedFlow.fitView({ padding: fitViewPadding });
      }
      pendingViewport.current = undefined;
      pendingFitView.current = false;
    }
  }

  function initializeFlow(instance: ReactFlowInstance<WorkflowNode>) {
    flowInstanceRef.current = instance;
    setFlowInstance(instance);
    if (pendingViewport.current) {
      void instance.setViewport(pendingViewport.current);
      pendingViewport.current = undefined;
    } else if (pendingFitView.current) {
      void instance.fitView({ padding: fitViewPadding });
      pendingFitView.current = false;
    }
  }

  function handleUpgradeNode(nodeId: string) {
    const node = nodesRef.current.find((candidate) => candidate.id === nodeId);
    if (!node || node.data.kind !== 'incompatible-core-node') {
      return;
    }
    if (storybookOrSingletonUpgradeConflict(node, nodesRef.current)) {
      notifySystem(
        'warning',
        `Cannot upgrade: a ${node.data.nodeType} node already exists in this workflow. Remove it first.`,
      );
      return;
    }
    const result = buildUpgradedNode(node, {
      createContext: {
        defaultConnectionId,
        position: node.position,
        createId: (prefix) => `${prefix}-${uniqueId()}`,
        readNodes: () => nodesRef.current,
        originalHistory: formatChatHistory(messages, false, rpDateTimeFormat, rpWeekdayLanguage, undefined, npcParticipants.characters()),
        translatedHistory: formatChatHistory(messages, true, rpDateTimeFormat, rpWeekdayLanguage, undefined, npcParticipants.characters()),
      },
      hydrateContext: {
        defaultConnectionId,
        connectionIds: new Set(connections.map((connection) => connection.id)),
      },
    });
    if (result.status === 'not-upgradable') {
      return;
    }
    if (result.status === 'invalid-stored-data') {
      // Keep the placeholder: it still holds the saved data, and node edits have no undo.
      notifySystem(
        'error',
        `Cannot upgrade ${node.data.nodeType}: its saved data could not be read (${result.message}). The node was left unchanged, so nothing was lost.`,
      );
      return;
    }
    const upgraded = result.node;
    const nextNodes = nodesRef.current.map((candidate) => candidate.id === nodeId ? upgraded : candidate);
    const nextEdges = edgesAfterNodeUpgrade(nextNodes, edgesRef.current, nodeId);
    const removedCount = edgesRef.current.length - nextEdges.length;
    commitNodes(nextNodes);
    commitEdges(nextEdges);
    notifySystem(
      'info',
      `Upgraded ${node.data.nodeType} to v${upgraded.data.nodeDataVersion}. Compatible connections were retained.${removedCount ? ` Removed ${removedCount} connection(s) whose ports no longer match.` : ''}`,
    );
  }

  const { nodeActions } = useNodeActionsController({
    nodesRef,
    edges,
    setNodes,
    setEdges,
    assignNodeModel,
    settingsValueDefinitions,
    settingsValueDefinitionsRef,
    createId: uniqueId,
    updateRuntimeNode,
    messages,
    messagesRef,
    setMessages,
    turnsRef,
    setTurns,
    turnCheckpointsRef,
    setTurnCheckpoints,
    draft,
    nodeLlm,
    activeTokenEstimateBytesPerToken,
    promptActionSettings,
    activePromptPreset,
    workflowSettingsValuesForGraph,
    setWorkflowVariablesFromCommands,
    rpDateTimeFormat,
    rpWeekdayLanguage,
    nextTurnReferenceImageOptions,
    setTextDialogView,
    setTextDialogNodeId,
    setJsonDialogNodeId,
    setOutputFormatHelpKind,
    showStoryMemory: (nodeId: string) => {
      setTextDialogView('story-memory');
      setTextDialogNodeId(nodeId);
    },
    refreshStoryMemory,
    resetStoryMemory,
    setStoryMemoryText,
    showCharacterMemory: (nodeId: string) => {
      setTextDialogView('character-memory');
      setTextDialogNodeId(nodeId);
    },
    resetCharacterMemory: (nodeId: string) => resetCharacterMemory(nodeId, null),
    openStorybookCreator,
    openStorybookEditor: (nodeId) => {
      if (ensureCurrentStorybook(nodeId)) setStorybookEditorNodeId(nodeId);
    },
    upgradeNode: handleUpgradeNode,
    openCustomNodeAssistant: customNodeAssistant.open,
    runCustomNodeButton: customNodeAssistant.runButton,
    loadStorybookFile: async () => {
      await openStorybookPicker();
      return true;
    },
    importSillyTavernCharacter,
    openLorebookPicker: openLorebookPickerForNode,
    openLorebookEditor: (nodeId) => {
      setTextDialogView('lorebook-editor');
      setTextDialogNodeId(nodeId);
    },
    showLorebookInspector: (nodeId) => {
      setTextDialogView('lorebook-inspector');
      setTextDialogNodeId(nodeId);
    },
  });

  function stringValue(value: unknown) {
    return typeof value === 'string' ? value.trim() : '';
  }

  async function analyzeDisplayedOutput(
    text: string,
    outputNode: WorkflowNode,
    cast: StorybookCharacter[],
    highlightingContext: string,
    signal?: AbortSignal,
    onFormatResult?: (result: ExecuteTraceFormatResult) => void,
    sourceText = text,
    speakerContext?: HighlightingSpeakerContext,
  ): Promise<OutputAttribution> {
    if (!outputNode.data.speakerAnalysisEnabled) {
      return { speakerNames: [], dialogue: [] };
    }

    const highlightDialogue = outputNode.data.dialogueHighlightEnabled ?? false;
    const extractedQuotes = highlightDialogue ? extractDialogueQuotes(text) : [];
    const selection = measureUiWork('highlighting.selectSpeakers', () =>
      highlightingSpeakerReferences(cast, interactedCharacterIds, `${sourceText}\n${text}`, speakerContext));
    cast = selection.map((entry) => entry.character);
    const speakerReferences = selection.map(({ speakerId, name, details }) => ({ speakerId, name, details }));
    const speakerFormat = outputSpeakerResponseFormat(outputNode.data.outputSpeakerResponseFormat);
    const numberedQuotedPassages = extractedQuotes.map((quote) => ({
      quoteId: quote.index + 1,
      text: quote.text,
    }));
    const analysisShapeObject = highlightDialogue
      ? { dialogue: [{ quoteId: 1, speakerId: 1 }] }
      : { speakers: [1] };
    const analysisShape = speakerFormat === 'json'
      ? JSON.stringify(analysisShapeObject, null, 2)
      : encode(analysisShapeObject);
    const highlightingInputToon = encode({
      speakerReferences,
      ...(highlightingContext.trim() ? { highlightingContext: highlightingContext.trim() } : {}),
      ...(highlightDialogue
        ? {
            numberedQuotedPassages: extractedQuotes.map((quote) => ({
              quoteId: quote.index + 1,
              text: quote.text,
            })),
          }
        : {}),
      dialogueHighlightEnabled: highlightDialogue,
    });
    if (highlightDialogue && extractedQuotes.length === 0) {
      const attribution = { speakerNames: [], dialogue: [] };
      updateRuntimeNode(outputNode.id, {
        outputHighlightingPrompt: '',
        outputHighlightingPromptParts: [],
        outputHighlightingInputToon: highlightingInputToon,
        outputHighlightingResponseToon: '',
        outputHighlightingResultToon: encode({
          speakerMap: speakerReferences.map(({ speakerId, name }) => ({ speakerId, name })),
          speakers: [],
          markedQuotes: [],
          highlightedDialogue: [],
          skipped: 'No quoted passages found in response text.',
        }),
      });
      return attribution;
    }
    const { prompt, parts } = buildOutputSpeakerPromptPreview(outputNode.data.outputSpeakerPrompt, {
      OutputFormatInstructions: outputSpeakerFormatInstructions(
        speakerFormat,
        highlightDialogue,
        analysisShape,
      ),
      KnownSpeakers: speakerDataForFormat(speakerFormat, speakerReferences),
      HighlightingContext: highlightingContext.trim()
        ? `HIGHLIGHTING CONTEXT:\n${highlightingContext.trim()}\n`
        : '',
      NumberedQuotedPassages: highlightDialogue
        ? `NUMBERED QUOTED PASSAGES:\n${speakerDataForFormat(speakerFormat, numberedQuotedPassages)}\n`
        : '',
      ResponseText: text,
      ExpectedShape: analysisShape,
    });
    updateRuntimeNode(outputNode.id, {
      outputHighlightingPrompt: prompt,
      outputHighlightingPromptParts: parts,
      outputHighlightingResponseToon: '',
      outputHighlightingResultToon: '',
    });
    let lastResponseText = '';
    const attemptSpeakerAnalysis = async () => {
      updateLlmNodeActive(outputNode.id, true, 'Speaker highlighting');
      let completion: Awaited<ReturnType<NodeLlmApi['complete']>>;
      try {
        completion = await nodeLlm.withAbortSignal(signal).complete({
          connectionId: outputNode.data.connectionId,
          purpose: 'RP Output speaker analysis',
          nodeId: outputNode.id,
          label: 'Speaker highlighting',
          prompt,
          fastTask: true,
        });
      } finally {
        updateLlmNodeActive(outputNode.id, false);
      }
      lastResponseText = completion.text;
      updateRuntimeNode(outputNode.id, {
        outputHighlightingInputToon: highlightingInputToon,
        outputHighlightingResponseToon: completion.text.trim(),
        outputHighlightingResultToon: '',
      });
      return parseOutputSpeakerResponse(completion.text, speakerFormat);
    };
    const maxAttempts = retryFormatErrorsEnabled ? 2 : 1;
    let result!: ReturnType<typeof parseOutputSpeakerResponse>;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        result = await attemptSpeakerAnalysis();
        onFormatResult?.({
          name: `Speaker ${speakerFormat.toUpperCase()}`,
          status: 'ok',
          detail: attempt > 1
            ? 'Speaker analysis response parsed after retry.'
            : 'Speaker analysis response parsed.',
        });
        break;
      } catch (error) {
        if (attempt < maxAttempts && !signal?.aborted) {
          continue;
        }
        onFormatResult?.({
          name: `Speaker ${speakerFormat.toUpperCase()}`,
          status: 'error',
          detail: error instanceof Error ? error.message : String(error),
          preview: lastResponseText,
        });
        throw error;
      }
    }
    const speakerNameById = new Map(
      speakerReferences.map((speaker) => [speaker.speakerId, speaker.name]),
    );
    const canonicalNameById = (value: unknown) => {
      const speakerId = typeof value === 'number' ? Math.floor(value) : Number(value);
      return speakerId > 0 ? speakerNameById.get(speakerId) : undefined;
    };
    const canonicalName = (name: string) => {
      const normalizedName = name.toLocaleLowerCase();
      const exactMatch = cast.find((character) => character.name.toLocaleLowerCase() === normalizedName);
      if (exactMatch) {
        return exactMatch.name;
      }

      const firstNameMatches = cast.filter(
        (character) => character.name.trim().split(/\s+/)[0]?.toLocaleLowerCase() === normalizedName,
      );
      return firstNameMatches.length === 1 ? firstNameMatches[0].name : undefined;
    };
    const explicitSpeakers = Array.isArray(result.speakers)
      ? result.speakers
          .map((value) => canonicalNameById(value) ?? canonicalName(stringValue(value)))
          .filter((value): value is string => !!value)
      : [];
    const dialogueEntries = outputNode.data.dialogueHighlightEnabled && Array.isArray(result.dialogue)
      ? result.dialogue.flatMap((entry) => {
          if (!entry || typeof entry !== 'object') {
            return [];
          }
          const values = entry as Record<string, unknown>;
          const quoteId =
            values.quoteId !== undefined
              ? (typeof values.quoteId === 'number' ? Math.floor(values.quoteId) : Number(values.quoteId))
              : (typeof values.quoteIndex === 'number'
                  ? Math.floor(values.quoteIndex) + 1
                  : Number(values.quoteIndex) + 1);
          const speakerId =
            values.speakerId !== undefined
              ? (typeof values.speakerId === 'number'
                  ? Math.floor(values.speakerId)
                  : Number(values.speakerId))
              : Number.NaN;
          return [{ quoteId, speakerId, speakerName: stringValue(values.speakerName) }];
        })
      : [];
    const looksSwapped =
      dialogueEntries.length > 0 &&
      dialogueEntries.some((entry) => !speakerNameById.has(entry.speakerId)) &&
      dialogueEntries.every(
        (entry) =>
          entry.speakerId >= 1 &&
          entry.speakerId <= extractedQuotes.length &&
          entry.quoteId >= 0 &&
          entry.quoteId <= speakerReferences.length,
      );
    const usedQuoteIds = new Set<number>();
    const dialogue = dialogueEntries.flatMap((entry) => {
      const quoteId = looksSwapped ? entry.speakerId : entry.quoteId;
      const speakerId = looksSwapped ? entry.quoteId : entry.speakerId;
      const speakerName = canonicalNameById(speakerId) ?? canonicalName(entry.speakerName);
      const quote = extractedQuotes.find((entryQuote) => entryQuote.index + 1 === quoteId);
      if (!speakerName || !quote || usedQuoteIds.has(quoteId)) {
        return [];
      }
      usedQuoteIds.add(quoteId);
      return [{ speakerName, text: quote.text }];
    });
    const attribution = {
      speakerNames: Array.from(
        new Set([...explicitSpeakers, ...dialogue.map((quote) => quote.speakerName)]),
      ),
      dialogue,
    };
    updateRuntimeNode(outputNode.id, {
      outputHighlightingResultToon: encode({
        speakerMap: speakerReferences.map(({ speakerId, name }) => ({ speakerId, name })),
        speakers: attribution.speakerNames.flatMap((speakerName) => {
          const speaker = speakerReferences.find((entry) => entry.name === speakerName);
          return speaker ? [speaker.speakerId] : [];
        }),
        markedQuotes: attribution.dialogue.flatMap((quote) => {
          const speaker = speakerReferences.find((entry) => entry.name === quote.speakerName);
          const extractedQuote = extractedQuotes.find((entry) => entry.text === quote.text);
          return speaker && extractedQuote
            ? [{ speakerId: speaker.speakerId, quoteId: extractedQuote.index + 1 }]
            : [];
        }),
        highlightedDialogue: attribution.dialogue.map((quote) => ({
          speakerName: quote.speakerName,
          text: quote.text,
        })),
      }),
    });
    return attribution;
  }

  async function translateText(
    text: string,
    direction: 'to-english' | 'to-display',
    connectionId: string,
    nodeId: string,
    onChunk?: (text: string) => void,
    displayLanguageOverride = displayLanguage,
    signal?: AbortSignal,
    recentHistoryContext = '',
    label = 'Translate',
  ) {
    // Nothing to translate — skip the LLM call. Passing an empty string to the
    // translator otherwise yields a spurious "I don't see the text to translate"
    // style reply that surfaces as the translated output.
    if (!text.trim()) {
      return '';
    }
    const language = displayLanguageOverride.trim() || 'German';
    // W11: shield emoji so a weak translation model (e.g. Haiku) cannot mangle
    // them into U+FFFD replacement characters. Translate ASCII placeholders and
    // restore the original emoji afterwards (streamed output restored on the fly).
    const accountLinks = shieldTranslationAccountLinks(text, npcParticipants.characters());
    const { shielded, tokens } = shieldTranslationEmoji(accountLinks.shielded);
    const prompt = translationPrompt({
      text: shielded,
      direction,
      displayLanguage: language,
      recentHistoryContext,
    });
    updateLlmNodeActive(nodeId, true, label);
    try {
      const completion = await nodeLlm.withAbortSignal(signal).complete({
        connectionId,
        purpose: 'translation',
        nodeId,
        label,
        prompt,
        fastTask: true,
        onChunk: onChunk
          ? (streamed) => onChunk(restoreTranslationAccountLinks(restoreTranslationEmoji(streamed, tokens), accountLinks.tokens))
          : undefined,
      });
      const translated = restoreTranslationAccountLinks(restoreTranslationEmoji(completion.text, tokens), accountLinks.tokens).trim();
      if (!translated) {
        if (direction === 'to-english') {
          return '';
        }
        throw new Error('The translator returned empty text.');
      }
      return translated;
    } finally {
      updateLlmNodeActive(nodeId, false);
    }
  }

  async function directInputText(
    text: string,
    connectionId: string,
    nodeId: string,
    recentHistoryContext: string,
    channel: 'rp' | 'phone',
    displayLanguageOverride = displayLanguage,
    signal?: AbortSignal,
  ) {
    const language = displayLanguageOverride.trim() || 'German';
    const prompt = directInputPrompt({
      text,
      displayLanguage: language,
      channel,
      recentHistoryContext,
    });
    updateLlmNodeActive(nodeId, true, channel === 'phone' ? 'Act Phone' : 'Act RP');
    try {
      const completion = await nodeLlm.withAbortSignal(signal).complete({
        connectionId,
        purpose: 'input direction',
        nodeId,
        label: channel === 'phone' ? 'Act Phone' : 'Act RP',
        prompt,
        fastTask: true,
      });
      const directed = completion.text.trim();
      if (!directed) {
        throw new Error('The input director returned empty text.');
      }
      return directed;
    } finally {
      updateLlmNodeActive(nodeId, false);
    }
  }

  const rpTimeTrackingEnabled = !!nodeViewNodes.find(
    (node) => node.data.kind === undefined && node.data.nodeType === 'history',
  )?.data.historyTimeTrackingEnabled;
  function createDebugSnapshot() {
    const currentNodes = nodesRef.current;
    const currentEdges = edgesRef.current;
    const currentTurns = turnsRef.current;
    const currentEventManagerNode = currentNodes.find(
      (node) => node.data.kind === undefined && node.data.nodeType === 'event-manager',
    );
    const currentEventEntities = eventEntitiesFromNodes(currentNodes);
    const promptDebugNodes = currentNodes.filter(
      (node) =>
        node.data.kind === undefined &&
        (node.data.nodeType === 'llm-prompt-switch' || node.data.nodeType === 'llm-prompt'),
    );
    const promptSwitchDebug = promptDebugNodes.map((node) => ({
      id: node.id,
      nodeType: node.data.nodeType,
      label: node.data.label,
      selectedOutputChannel: node.data.llmPromptSwitchDebug?.selectedOutputChannel,
      selectedPromptSlot: node.data.llmPromptSwitchDebug?.selectedPromptSlot,
      runtimeDebug:
        node.data.nodeType === 'llm-prompt' ? node.data.llmPromptDebug : node.data.llmPromptSwitchDebug,
      preview: node.data.preview,
      fullText: node.data.fullText,
      generatedText: node.data.generatedText,
      runtimePortValues: node.data.runtimePortValues,
      runPrepared: node.data.runPrepared,
      runCompleted: node.data.runCompleted,
      runActive: node.data.runActive,
      runError: node.data.runError,
    }));
    const eventManagerDebug = currentEventManagerNode
      ? {
          id: currentEventManagerNode.id,
          label: currentEventManagerNode.data.label,
          eventEntities: currentEventEntities,
          preview: currentEventManagerNode.data.preview,
          fullText: currentEventManagerNode.data.fullText,
          status: currentEventManagerNode.data.eventStatus,
          runtimePortValues: currentEventManagerNode.data.runtimePortValues,
          runPrepared: currentEventManagerNode.data.runPrepared,
          runCompleted: currentEventManagerNode.data.runCompleted,
          runActive: currentEventManagerNode.data.runActive,
          runError: currentEventManagerNode.data.runError,
          eventLastPrompt: currentEventManagerNode.data.eventLastPrompt,
          eventLastResponse: currentEventManagerNode.data.eventLastResponse,
        }
      : {};

    return sanitizeDebugSnapshotValue({
      schema: 'rpgraph-debug-snapshot',
      version: 2,
      createdAt: new Date().toISOString(),
      selectedSections: [],
      appState: {
        currentTab: chatPanelView,
        selectedCharacter: selectedCharacter
          ? { id: selectedCharacter.id, name: selectedCharacter.name }
          : undefined,
        narratorSelected,
        narratorSelectedName: narratorSelected ? narratorSpeakerName : undefined,
        selectedEvent,
        selectedEventId,
        selectedPhone: {
          viewedCharacter: viewedPhoneCharacter
            ? { id: viewedPhoneCharacter.id, name: viewedPhoneCharacter.name }
            : undefined,
          selectedContact: selectedPhoneContact
            ? {
                character: {
                  id: selectedPhoneContact.character.id,
                  name: selectedPhoneContact.character.name,
                },
                conversationKey: selectedPhoneContact.conversationKey,
                latestPhoneId: selectedPhoneContact.latestPhoneId,
                unreadCount: selectedPhoneContact.unreadCount,
              }
            : undefined,
          openedPhoneConversationKey,
          selectedPhoneConversation,
          selectedPhoneDividerAfterId,
          phoneDraft,
          phoneImages,
          phoneSeenByConversation,
          phoneDividerAfterByConversation,
        },
        isRunning,
        turnNumber: currentTurns[currentTurns.length - 1]?.number ?? 0,
        activeRunId: activeRunRef.current?.id,
        rpTimeTrackingEnabled,
        englishProcessingEnabled,
        inputTranslationOnlyEnabled,
        displayLanguage,
        workflowVariables: workflowSettingsValuesRef.current,
      },
      lastRun: lastRunDebugRef.current ?? {},
      recentTurns: recentTurnDebugSummaries(
        turnsRef.current,
        turnCheckpointsRef.current,
        2,
      ),
      promptSwitch: {
        nodes: promptSwitchDebug,
      },
      eventManager: eventManagerDebug,
      nodes: currentNodes.map(debugSnapshotNode),
      edges: currentEdges,
      systemLog,
    }) as DebugSnapshot;
  }

  function createAssistantDebugSnapshotSections(): DebugSnapshotAssistantSection[] {
    const snapshot = createDebugSnapshot();
    const debugSessionState = currentSessionState(sessionName || suggestedSessionName());
    const dataManagementSession = sessionV2FromCurrentState(
      debugSessionState,
      currentWorkflow(false),
      nodesRef.current,
      snapshot.createdAt,
    );
    const sectionDefinitions: Array<{
      id: string;
      label: string;
      description: string;
      value: unknown;
      json?: string;
    }> = [
      {
        id: 'v2-timeline',
        label: 'V2 Timeline',
        description: 'Canonical data-management timeline view for recent RP, phone, opening, and event-input messages.',
        value: null,
        json: formatTimelineContext(dataManagementSession, {
          encoding: 'json-compact',
          maxEntries: 24,
        }),
      },
      {
        id: 'v2-events',
        label: 'V2 Events',
        description: 'Canonical data-management event entities, separated from Event Manager node runtime.',
        value: null,
        json: formatEventsContext(dataManagementSession, {
          encoding: 'json-compact',
          maxEntries: 40,
        }),
      },
      {
        id: 'v2-phone',
        label: 'V2 Phone',
        description: 'Canonical data-management phone timeline entries with normalized participants and linked RP metadata.',
        value: null,
        json: formatPhoneContext(dataManagementSession, {
          encoding: 'json-compact',
          maxEntries: 40,
        }),
      },
      {
        id: 'v2-debug-overview',
        label: 'V2 Debug Overview',
        description: 'Compact data-management session overview with bounded timeline, events, runtime ids, and checkpoint count.',
        value: null,
        json: formatDataManagementDebugSnapshot(dataManagementSession, {
          encoding: 'json-compact',
          maxEntries: 12,
          includeDebug: false,
        }),
      },
      {
        id: 'app-state',
        label: 'App State',
        description: 'Current tab, selected character/event/phone state, running state, settings, workflow variables, and turn number.',
        value: snapshot.appState,
      },
      {
        id: 'workflow-nodes',
        label: 'Workflow Nodes (Compact Runtime)',
        description: 'Current workflow nodes with compact status, preview, runtime, and debug fields, including Chat History RP Time prompt/response when present.',
        value: snapshot.nodes,
      },
      {
        id: 'workflow-edges',
        label: 'Workflow Connections',
        description: 'Current workflow graph connections between node handles.',
        value: snapshot.edges,
      },
      {
        id: 'last-run-debug',
        label: 'Last Run Debug',
        description: 'Last run mode, prompt slot, original input, compact history summaries, and phone/event flags.',
        value: snapshot.lastRun,
      },
      {
        id: 'recent-turns',
        label: 'Recent Turns (last two turns)',
        description: 'Last two complete RP turns with input/output graph text, message ids/counts, and V2 checkpoint summary.',
        value: snapshot.recentTurns,
      },
      {
        id: 'prompt-switch-debug',
        label: 'Prompt Debug (Switch + Multistep)',
        description: 'LLM Prompt Switch and multistep LLM Prompt node input values, selected output/prompt slot, prompt pieces, combined prompt, and generated text.',
        value: snapshot.promptSwitch,
      },
      {
        id: 'event-manager-debug',
        label: 'Event Manager Debug',
        description: 'Event list, Event Manager status, compact context, prompt, and response data; the selected event lives in App State.',
        value: snapshot.eventManager,
      },
      {
        id: 'system-log',
        label: 'System Log',
        description: 'Current System Log entries, including info, warning, and error entries.',
        value: snapshot.systemLog,
      },
    ];
    const textMetrics = new TextMetricsApi(activeTokenEstimateBytesPerToken);
    return sectionDefinitions.map((section) => {
      const json = section.json ?? JSON.stringify(compactDebugValue({ [section.id === 'system-log' ? 'systemLog' : 'data']: section.value }, textMetrics, true), null, 2);
      return {
        id: section.id,
        label: section.label,
        description: section.description,
        tokenEstimate: textMetrics.measure(json).tokens,
        json,
      };
    });
  }

  const currentSessionTurn = lastSessionTurn(turns);
  const undoLimitReached = !!currentSessionTurn && !turnUndoAvailable(currentSessionTurn, turnCheckpoints);
  const undoTurnTitle = isRunning
    ? 'Cancel the running turn'
    : !currentSessionTurn
      ? 'No turn to undo'
      : undoLimitReached
        ? `Undo limit reached: only the last ${DATA_MANAGEMENT_BUDGETS.maxCheckpoints} turns can be undone`
        : 'Undo the complete last turn';
  const undoTurnDisabled = !isRunning && (!currentSessionTurn || undoLimitReached);

  function openImagePreview(image: ChatImageAttachment) {
    setPreviewImage({ image });
  }

  function openImageCaptionChangePreview(change: ImageCaptionChange) {
    const source = currentStorybookImageSourceById(change.imageId);
    if (!source) {
      notifySystem('warning', `Phone image ${change.imageId} was not found in the Storybook image libraries.`);
      return;
    }
    setPreviewImage({
      image: chatAttachmentFromStorybookImage(source.image),
    });
  }

  function phoneImageAttachment(
    message: Pick<ParsedPhoneMessage, 'imageId'>,
    ownerId: string,
  ) {
    const imageId = message.imageId?.trim();
    if (!imageId) {
      return undefined;
    }
    const source = phoneImageSource(npcParticipants.characters(), imageId, ownerId);
    if (!source) {
      notifySystem('warning', `Phone image ${imageId} was not found or is ambiguous in the available image libraries.`);
      return undefined;
    }
    return {
      attachment: chatAttachmentFromStorybookImage(source.image),
      description: source.image.description.trim() || undefined,
      ownerName: source.ownerName,
    };
  }

  // A run keeps the appendPhoneMessage closure from its start, so the view the
  // player is on when a reply arrives has to be read through a ref.
  const phoneViewRef = useRef({ chatPanelView, phoneScreen, openedPhoneConversationKey, selectedConversationKey: selectedPhoneContact?.conversationKey, owner: viewedPhoneCharacter });
  useLayoutEffect(() => {
    phoneViewRef.current = { chatPanelView, phoneScreen, openedPhoneConversationKey, selectedConversationKey: selectedPhoneContact?.conversationKey, owner: viewedPhoneCharacter };
  });

  function appendPhoneMessage(
    message: ParsedPhoneMessage,
    sound?: PhoneMessageSound,
    role: Extract<MessageRecord['role'], 'user' | 'output'> = 'user',
    phoneAutoTurnSource?: MessageRecord['phoneAutoTurnSource'],
    workflowVariableSetCommands?: WorkflowVariableSetCommand[],
    inputMetadata: Pick<MessageRecord, 'inputMessageFormat' | 'inputPromptSlot' | 'replyToMessageId'> = {},
  ) {
    const participants = resolveWhatsUpMessageParticipants(npcParticipants.characters(), messagesRef.current, {
      from: message.fromAccountId ?? message.from,
      to: message.toAccountId ?? message.to,
    });
    const canonicalMessage = {
      ...message,
      from: participants.from.name,
      to: participants.to.name,
    };
    const storedImage = canonicalMessage.imageAttachments?.length
      ? undefined
      : phoneImageAttachment(canonicalMessage, participants.from.accountId);
    const sourceImageAttachments = canonicalMessage.imageAttachments?.length
      ? canonicalMessage.imageAttachments
      : storedImage
        ? [storedImage.attachment]
        : undefined;
    const imageDescription =
      canonicalMessage.imageDescription ??
      storedImage?.description ??
      imageDescriptionFromAttachments(sourceImageAttachments);
    const imageAttachments = ensurePhoneImagesInStorybooks(
      participants.from.accountId,
      participants.to.accountId,
      sourceImageAttachments,
      imageDescription,
      storedImage?.ownerName,
    ) ?? sourceImageAttachments;
    const phoneImageIds = imageIdsFromAttachments(imageAttachments);
    const id = appendMessage({
      role,
      originalText: canonicalMessage.message,
      translatedText: canonicalMessage.translatedMessage,
      imageAttachments,
      includeInHistory: true,
      channel: 'phone',
      phoneMessage: true,
      phoneFromAccountId: participants.from.accountId,
      phoneToAccountId: participants.to.accountId,
      phoneFrom: canonicalMessage.from,
      phoneTo: canonicalMessage.to,
      phoneVoiceMessage: canonicalMessage.isVoiceMessage || undefined,
      phoneAutoTurnSource,
      phoneImageIds,
      phoneImageDescription: imageDescription,
      phoneImageCaptionChange: canonicalMessage.phoneImageCaptionChange,
      replyToMessageId: inputMetadata.replyToMessageId,
      inputMessageFormat: inputMetadata.inputMessageFormat,
      inputPromptSlot: inputMetadata.inputPromptSlot,
      speakerName: canonicalMessage.from,
      speakerNames: [canonicalMessage.from],
      turnContext: canonicalMessage.turnContext,
      workflowVariableSetCommands,
    });
    if (sound) {
      markUiEvent('phone.messageSound', { sound });
      playPhoneMessageSound(sound);
    }
    const conversationKey = phoneConversationKey(canonicalMessage.from, canonicalMessage.to);
    const phoneView = phoneViewRef.current;
    // Outside the messenger screen the conversation is not visible, so the
    // reply stays unread and raises a badge.
    // A second WhatsUp name shares its owner's inbox, so either key counts as the open conversation.
    const messageShouldBeMarkedSeen = [conversationKey, ...phoneConversationKeyTwins(conversationKey, phoneView.owner)]
      .some((key) => phoneMessageShouldBeMarkedSeen(
        role,
        phoneView.phoneScreen === 'whatsup' && phoneView.chatPanelView !== 'laptop' ? phoneView.chatPanelView : 'chat',
        key,
        phoneView.openedPhoneConversationKey,
        phoneView.selectedConversationKey,
      ));
    if (messageShouldBeMarkedSeen) {
      setPhoneSeenByConversation((current) =>
        id > (current[conversationKey] ?? 0)
          ? { ...current, [conversationKey]: id }
          : current
      );
    } else {
      setPhoneSeenByConversation((current) => ({
        ...current,
        [conversationKey]: Math.min(current[conversationKey] ?? 0, id - 1),
      }));
    }
    return id;
  }

  function setOutputActionChoicesHiddenByTurn(turnId: string, hidden: boolean) {
    const shouldPatch = (message: MessageRecord) =>
      ((message.outputActionChoices?.length ?? 0) > 0 ||
        (message.outputActionInfoBoxes?.length ?? 0) > 0 ||
        (message.outputActionProgressBars?.length ?? 0) > 0 ||
        (message.outputActionContextCapacityBars?.length ?? 0) > 0) &&
      (hidden
        ? !message.outputActionsHidden
        : message.outputActionsHidden && message.outputActionsHiddenByTurnId === turnId);
    const patchMessage = (message: MessageRecord): MessageRecord => {
      if (!shouldPatch(message)) {
        return message;
      }
      return hidden
        ? { ...message, outputActionsHidden: true, outputActionsHiddenByTurnId: turnId }
        : { ...message, outputActionsHidden: false, outputActionsHiddenByTurnId: undefined };
    };
    if (!messagesRef.current.some(shouldPatch)) {
      return;
    }

    messagesRef.current = messagesRef.current.map(patchMessage);
    turnsRef.current = turnsRef.current.map((turn) => ({
      ...turn,
      input: { ...turn.input, messages: turn.input.messages.map(patchMessage) },
      output: { ...turn.output, messages: turn.output.messages.map(patchMessage) },
    }));
    setMessages(messagesRef.current);
    setTurns(turnsRef.current);
  }

  function resolveOutputActionContextCapacityBars(
    requests: OutputActionContextCapacityRequest[],
  ): OutputActionContextCapacityBar[] {
    return requests.flatMap((request) => {
      const compressionNodes = nodesRef.current.filter(
        (node) => node.data.nodeType === 'context-compression',
      );
      const compressionNode = compressionNodes[request.source.index - 1];
      if (!compressionNode) {
        notifySystem(
          'warning',
          `Output Actions contextCapacity could not find Context Compression node #${request.source.index}.`,
        );
        return [];
      }
      const segments = contextCompressionCapacitySegments(
        compressionNode,
        activeTokenEstimateBytesPerToken,
      );
      return [{
        id: request.id,
        title: request.title ?? 'Context Capacity',
        label: request.label,
        nodeLabel: compressionNode.data.label,
        showLegend: request.showLegend ?? true,
        ...segments,
      }];
    });
  }
  markUiEvent('app.render', { phase: 'graphRunStart' });
  const { pendingQuestion, askUser, answerUserQuestion } = useUserQuestion();
  const { runGraph } = useGraphRun({
    askUser,
    appCharacters: npcParticipants.characters,
    messages,
    setMessages,
    messagesRef,
    turnsRef,
    activeTurnCollectorRef,
    appendMessage,
    updateMessage,
    updateHistoryMessageTimes,
    removeMessage,
    applyTurnRuntime,
    applyTurnCheckpointRuntime,
    commitCollectedTurn,
    recordTurnTrace,
    referenceImageOptionsForRun,
    clearTemporaryReferenceImages,
    selectPhoneReply,
    nodesRef,
    setNodes,
    edges,
    defaultConnectionId,
    nodeHasVision,
    notifySystem,
    onRpOutputReady:
      dialogueVoiceMode === 'narrator-only' && !englishProcessingEnabled
        ? (text) => { void readTextAsApiNarratorEarly(text); }
        : undefined,
    updateRuntimeNode,
    clearAllRunActiveTimers,
    setOutputActionChoicesHiddenByTurn,
    setWorkflowVariablesFromCommands,
    commitSimulatedAiChats: (turnId, chats) => {
      setChatGpdChatsByCharacter((current) =>
        replaceSimulatedAiChatsForTurn(current, turnId, chats)
      );
    },
    commitCreatedPhoneNotes: (turnId, notes) => {
      setPhoneNotesByCharacter((current) =>
        replaceCreatedPhoneNotesForTurn(current, turnId, notes)
      );
    },
    commitDeletedPhoneNotes: (notes) => {
      setPhoneNotesByCharacter((current) => deletePhoneNotesForTurn(current, notes));
    },
    devicesByCharacter,
    commitTurnInventory: (turnId, outputText, inputText, characterId) => {
      bumpSessionDirty();
      inventoryRequestsRef.current.delete(turnId);
      // A regenerated turn may no longer mention everyone the old reply changed.
      const revertedDevices = revertTurnInventoryForAll(devicesByCharacterRef.current, turnId);
      if (revertedDevices !== devicesByCharacterRef.current) {
        devicesByCharacterRef.current = revertedDevices;
        setDevicesByCharacter(revertedDevices);
      }
      if (!autoInventoryEnabled) return;
      const targetId = characterId || viewedPhoneCharacter?.id || playerCharacters[0]?.id;
      if (!targetId || !outputText) return;
      const combinedLower = `${inputText ?? ''}\n${outputText}`.toLowerCase();
      const participantChars = playerCharacters.filter((c) => {
        if (c.id === targetId) return true;
        const full = c.name.trim().toLowerCase();
        if (!full) return false;
        if (combinedLower.includes(full)) return true;
        const tokens = full
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 3);
        return tokens.some((token) => combinedLower.includes(token));
      });
      if (participantChars.length === 0 && viewedPhoneCharacter?.id === targetId) {
        participantChars.push(viewedPhoneCharacter);
      }
      if (participantChars.length === 0) return;

      const request = Symbol(turnId);
      inventoryRequestsRef.current.set(turnId, request);
      const epoch = sessionEpochRef.current;
      const participants = participantChars.map((c) => ({
        id: c.id,
        name: c.name || 'Character',
        currentDev: devicesByCharacterRef.current[c.id]
          ? normalizeCharacterDevices(devicesByCharacterRef.current[c.id])
          : emptyCharacterDevices(),
        bankBalance: bankingBalanceForCharacter(c, messagesRef.current),
      }));

      void (async () => {
        try {
          const { updates, bankCashMovements } = await processTurnForCharactersInventoryDetailed({
            turnId,
            outputText,
            inputText,
            primaryCharacterId: targetId,
            participants,
            getCurrentDevices: () => {
              const out: Record<string, ReturnType<typeof emptyCharacterDevices>> = {};
              for (const p of participants) {
                const latest = devicesByCharacterRef.current[p.id];
                out[p.id] = latest ? normalizeCharacterDevices(latest) : emptyCharacterDevices();
              }
              return out;
            },
            getCurrentBankBalances: () => {
              const out: Record<string, number | undefined> = {};
              for (const c of participantChars) {
                out[c.id] = bankingBalanceForCharacter(c, messagesRef.current);
              }
              return out;
            },
            nodeLlm,
            connectionId: helperConnectionId,
            notifySystem,
          });

          if (
            sessionEpochRef.current !== epoch ||
            inventoryRequestsRef.current.get(turnId) !== request ||
            !turnsRef.current.some((t) => t.id === turnId)
          ) {
            return;
          }
          if (Object.keys(updates).length === 0) return;
          devicesByCharacterRef.current = { ...devicesByCharacterRef.current, ...updates };
          setDevicesByCharacter((prev) => ({ ...prev, ...updates }));
          if (bankCashMovements.length > 0) {
            const currentTurn = turnsRef.current.find((t) => t.id === turnId);
            const existingTransfers = (currentTurn?.output.messages ?? []).flatMap((m) =>
              m.bankTransfer ? [m.bankTransfer] : [],
            );
            for (const movement of bankCashMovements) {
              const alreadyBooked = existingTransfers.some(
                (tr) =>
                  Math.abs(tr.amount - movement.amount) < 0.005 &&
                  // The reply may have booked the same cash itself, to "ATM", "Cash" or the bank.
                  (movement.direction === 'withdraw'
                    ? phoneNamesMatch(tr.from, movement.characterName) && cashCounterpartyPattern.test(tr.to)
                    : phoneNamesMatch(tr.to, movement.characterName) && cashCounterpartyPattern.test(tr.from)),
              );
              if (!alreadyBooked) {
                appendMessageToCommittedTurn(turnId, {
                  role: 'output',
                  originalText: bankTransferHistoryText(movement.bankTransfer),
                  includeInHistory: true,
                  bankTransfer: movement.bankTransfer,
                });
              }
            }
          }
          bumpSessionDirty();
        } catch {
          // Auto-inventory extraction fails safely
        } finally {
          if (inventoryRequestsRef.current.get(turnId) === request) inventoryRequestsRef.current.delete(turnId);
        }
      })();
    },
    commitTurnNpcCapture: (turnText, turnId, inputText) => {
      if ((!autoNpcCaptureEnabled && !autoWhatsUpContactsEnabled) || !turnText.trim()) return;
      const epoch = sessionEpochRef.current;
      const sourceOutputIds = new Set(turnsRef.current.find((turn) => turn.id === turnId)?.output.messages.map((message) => message.id) ?? []);
      // Offer any newly introduced, named, speaking/messaging person for the
      // NPC Library — runs for RP turns, embedded phone/DM turns, and direct
      // phone/DM turns alike without delaying the turn.
      void (async () => {
        try {
          const characters = npcParticipants.characters();
          const known = [
            ...npcParticipants.registry().characters.map((entry) => entry.character.name),
            ...refusedNpcCandidates,
          ];
          const analysis = await detectTurnNpcAndContacts({
            outputText: turnText,
            inputText,
            knownNames: known,
            storyCharacters: characters.map((character) => character.name),
            nodeLlm,
            connectionId: helperConnectionId,
            notifySystem,
          });
          const currentTurn = turnsRef.current.find((turn) => turn.id === turnId);
          if (sessionEpochRef.current !== epoch || !currentTurn ||
              !currentTurn.output.messages.some((message) => sourceOutputIds.has(message.id))) return;

          if (autoWhatsUpContactsEnabled) {
            const proposals = [
              ...analysis.numberIntroductions.map((entry) => ({
                ownerName: entry.ownerName, contactName: entry.characterName, phoneNumber: entry.phoneNumber, introduced: true,
              })),
              ...analysis.contacts,
            ];
            const acquisitions = resolveStoryContactProposals(proposals, npcParticipants.characters(), messagesRef.current);
            const target = [...currentTurn.output.messages].reverse().find((message) => message.role === 'output');
            if (acquisitions.length > 0 && target) {
              captureStoryContacts(replaceMessages([{ ...target,
                storyContactAcquisitions: [...target.storyContactAcquisitions ?? [], ...acquisitions] }]));
              bumpSessionDirty();
              const names = new Map(characters.map((character) => [character.sourceId, character.name]));
              notifySystem('info', `WhatsUp contacts updated: ${acquisitions.map((entry) =>
                `${names.get(entry.ownerCharacterId) ?? 'Someone'} now has ${entry.contactName}`).join('; ')}.`);
            }
            const follows = resolveStorySocialFollowProposals(analysis.socialFollows, npcParticipants.characters(),
              socialConnectionsRef.current, socialDirectoryUsers);
            // Re-read: the contacts above may just have replaced this message.
            const followTarget = target && messagesRef.current.find((message) => message.id === target.id);
            if (follows.length > 0 && followTarget) {
              replaceMessages([{ ...followTarget, storySocialFollows: [...followTarget.storySocialFollows ?? [], ...follows] }]);
              bumpSessionDirty();
              const names = new Map(characters.map((character) => [character.sourceId, character.name]));
              notifySystem('info', `Story follows updated: ${follows.map((entry) =>
                `${names.get(entry.followerCharacterId)} ${entry.action}ed ${names.get(entry.targetCharacterId)} on ${entry.app === 'fotogram' ? 'Fotogram' : 'OnlyFriends'}`).join('; ')}.`);
            }
          }
          const found = autoNpcCaptureEnabled
            ? analysis.candidates
            : [];
          if (found.length > 0) {
            setNpcCaptureError(null);
            setNpcCandidates(found);
          }
        } catch {
          // NPC detection fails safely; the turn is already committed.
        }
      })();
    },
    workflowSettingsValuesForGraph,
    settingsValueDefinitionsRef,
    promptActionSettings,
    activePromptPreset,
    workflowSettingsValuesRef,
    characterStorybookNodes,
    storyCharacters,
    phoneCharacters,
    selectedCharacter,
    selectedPhoneContact,
    phoneSenderAccountId,
    storybooksByNodeId,
    characterColors,
    englishProcessingEnabled,
    inputTranslationOnlyEnabled,
    displayLanguage,
    rpDateTimeFormat,
    rpWeekdayLanguage,
    retryFormatErrorsEnabled,
    nodeLlm,
    activeTokenEstimateBytesPerToken,
    autoCalibrateTokenEstimate,
    setCalibratedTokenBytesPerToken,
    lastRunDebugRef,
    translateText,
    directInputText,
    analyzeDisplayedOutput,
    appendPhoneMessage,
    ensurePhoneImagesInStorybooks,
    imageDescriptionFromAttachments,
    applyPhoneImageActionFromLlm,
    resolveOutputActionContextCapacityBars,
    pruneStorybookExternalImagesForMessages,
    selectChatPanelView,
    selectChatCharacter,
    setSelectedCharacterId,
    setDraft,
    setDraftCommands,
    setDraftImages,
    setPhoneDraft,
    setPhoneDraftCommands,
    setPhoneImages,
    activeRun: activeRunRef,
    setActiveRunId,
    setIsRunning,
    setIsPaused,
    setRunDurationMs,
    setRunStartTimeMs,
    runStartTimeRef,
    runEndTimeRef,
    pendingRunRestart: pendingRunRestartRef,
    runLlmReport,
    runDurationMs,
    setRunHistory,
    activeRunLlmReport: activeRunLlmReportRef,
    setRunLlmReport,
    activeRunCancelReason: activeRunCancelReasonRef,
  });

  useEffect(() => {
    autoplayGraphRunRef.current = (request) => runGraph(
      `[AUTOPLAY]\nPlayer-controlled character: ${request.playerCharacterName}`,
      [],
      undefined,
      messagesRef.current,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      'user',
      undefined,
      undefined,
      undefined,
      false,
      autoplayMessageFormat,
      request.promptSlot,
    );
    return () => {
      autoplayGraphRunRef.current = null;
    };
  }, [messagesRef, runGraph]);

  function regenerateLastOutput() {
    if (isRunning) {
      const retry = activeRunRef.current?.retry;
      if (retry) {
        pendingRunRestartRef.current = retry;
        cancelCurrentRun('restart');
      }
      return;
    }
    const turn = lastSessionTurn(turnsRef.current);
    const inputMessage = turn?.input.messages[0];
    if (!turn) {
      return;
    }
    const allTurnMessageIds = turnMessageIds(turn);
    const replacedMessageIds = new Set(turn.output.messages.map((message) => message.id));
    const isAutoTurn =
      turn.mode === 'auto-turn' ||
      turn.input.graphText.includes('[AUTO TURN]') ||
      turn.input.graphText.includes('[AUTO PHONE TURN]');
    if (turn.input.messages.some((message) => message.matchMeMatch)) {
      notifySystem('info', 'MatchMe matches are application events and cannot be regenerated by the workflow.');
      return;
    }
    if (turn.id.startsWith('app-') && turn.input.messages.length === 0) {
      notifySystem('info', 'Purchases and cash movements cannot be regenerated. Use Undo to take them back.');
      return;
    }
    if (turn.directAction) {
      void runGraph(
        turn.input.graphText,
        inputMessage?.imageAttachments ?? [],
        undefined,
        messagesRef.current.filter((message) => !allTurnMessageIds.has(message.id)),
        replacedMessageIds,
        turn.mode === 'narrator' ? undefined : selectedCharacter,
        false,
        undefined,
        { turn, replaceInput: false },
        turn.mode ?? 'user',
        inputMessage?.eventDisplayText,
        undefined,
        undefined,
        false,
        turn.messageFormat,
        turn.promptSlot,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
      );
      return;
    }
    if (turn.messageFormat === socialMediaMessageFormat && turn.promptSlot !== 7) {
      const turnMessages = [...turn.input.messages, ...turn.output.messages];
      const socialPost = turnMessages.find((message) => message.socialPost)?.socialPost;
      const socialThreadAction = turnMessages.find(
        (message) => message.socialThreadAction,
      )?.socialThreadAction;
      const socialDirectInputMessage = turn.input.messages.find(
        (message) => message.socialDirectMessage,
      );
      const socialDirectRegenerateInputMessage = socialDirectInputMessage
        ? {
            ...socialDirectInputMessage,
            turnContext: socialDirectInputMessage.turnContext ?? {
              englishProcessingEnabled,
              inputTranslationOnlyEnabled,
              displayLanguage,
            },
          }
        : undefined;
      const socialDirectMessage = socialDirectInputMessage?.socialDirectMessage;
      const actorName = socialPost?.author ?? socialThreadAction?.actor ?? socialDirectMessage?.from;
      const actorHandle = socialPost?.authorHandle ??
        socialThreadAction?.actorHandle ??
        socialDirectMessage?.fromHandle;
      const actor = socialDirectMessage
        ? socialDirectMessageActor(storyCharacters, undefined, socialDirectMessage)
        : storyCharacters.find((character) =>
            socialIdentityMatches(character.name, actorName ?? '') ||
            socialIdentityMatches(character.id, actorName ?? '') ||
            socialIdentityMatches(character.social.fotogramUsername, actorHandle ?? '') ||
            socialIdentityMatches(character.social.onlyfriendsUsername, actorHandle ?? ''),
          ) ?? selectedCharacter;
      if (socialDirectMessage && !actor) {
        notifySystem('warning', 'Could not identify a unique account owner for this social conversation.');
        return;
      }
      const historyMessages = messagesRef.current.filter(
        (message) => !allTurnMessageIds.has(message.id),
      );
      const socialDirectRunMessage = socialDirectMessage
        ? {
            ...socialDirectMessage,
            text: socialDirectMessage.internalText ?? socialDirectMessage.text,
          }
        : undefined;
      const threadContext = socialThreadAction
        ? socialThreadRunContextFromInput(turn.input.graphText)
        : undefined;
      const displayText = socialPost
        ? socialPostInputText(socialPost, npcParticipants.characters())
        : socialThreadAction
          ? socialThreadActionInputText(
              socialThreadAction,
              threadContext?.existingComments ?? [],
              threadContext?.likeCount ?? 0,
              npcParticipants.characters(),
            )
          : socialDirectRunMessage
            ? socialDirectMessageInputText(socialDirectRunMessage, historyMessages, npcParticipants.characters())
            : turn.input.graphText;
      const imageId = socialPost?.imageId ?? socialDirectMessage?.origin?.postImageId;
      const inputImages = imageId
        ? [socialImageById(imageId, socialPost?.authorAccountId ?? socialPost?.authorCharacterId ?? (socialDirectMessage?.origin ? npcSeedPostAccountId(socialDirectMessage.origin.postId) : undefined))].filter(
            (image): image is ChatImageAttachment => !!image,
          )
        : [];
      let promptSlot = turn.promptSlot ?? (
        socialPost
          ? socialPost.app === 'fotogram' ? 0 : 1
          : socialThreadAction
            ? socialThreadAction.app === 'fotogram' ? 2 : 3
            : { fotogram: 4, onlyfriends: 5, matchme: 6 }[socialDirectRunMessage?.app ?? 'fotogram']
      );
      if (socialDirectRunMessage?.app === 'matchme') {
        try {
          const prepared = prepareMatchMePromptSlots(nodesRef.current);
          prepared.updates.forEach((update) => updateRuntimeNode(update.id, update.data));
          promptSlot = prepared.slot;
        } catch (error) {
          notifySystem('warning', error instanceof Error ? error.message : String(error));
          return;
        }
      }
      void runGraph(
        displayText,
        inputImages,
        socialDirectRegenerateInputMessage,
        historyMessages,
        replacedMessageIds,
        actor,
        false,
        undefined,
        { turn, replaceInput: false },
        turn.mode ?? 'user',
        socialDirectRegenerateInputMessage?.eventDisplayText,
        undefined,
        undefined,
        false,
        socialMediaMessageFormat,
        promptSlot,
        undefined,
        undefined,
        socialPost,
        socialThreadAction,
        threadContext,
        false,
        socialDirectRunMessage,
      );
      return;
    }
    if ((turn.messageFormat === 0 && turn.promptSlot === 6) ||
      (turn.messageFormat === socialMediaMessageFormat && turn.promptSlot === 7)) {
      const player = phoneCharacters.find((character) => character.id === turn.playerCharacterId);
      if (!player) {
        notifySystem('warning', 'The original player character is no longer available for this initiative turn.');
        return;
      }
      void runGraph('', [], undefined,
        messagesRef.current.filter((message) => !allTurnMessageIds.has(message.id)),
        replacedMessageIds, player, false, undefined, { turn, replaceInput: true },
        'user', undefined, undefined, undefined, false, turn.messageFormat, turn.promptSlot);
      return;
    }
    if (turn.messageFormat === autoplayMessageFormat) {
      void runGraph(
        turn.input.graphText,
        [],
        undefined,
        messagesRef.current.filter((message) => !allTurnMessageIds.has(message.id)),
        replacedMessageIds,
        undefined,
        false,
        undefined,
        { turn, replaceInput: false },
        'user',
        undefined,
        undefined,
        undefined,
        false,
        autoplayMessageFormat,
        turn.promptSlot ?? localActivityPromptSlot,
      );
      return;
    }
    if (isAutoTurn) {
      const phoneInput = parsePhoneGraphInput(turn.input.graphText);
      const phoneAutoTurn = !!phoneInput;
      const inputCharacter = phoneInput
        ? matchingPhoneName(phoneCharacters, phoneInput.from) ?? selectedCharacter
        : selectedCharacter;
      const phoneRecipient = phoneInput
        ? matchingPhoneName(phoneCharacters, phoneInput.to)
        : undefined;
      void runGraph(
        storedAutoTurnInputText(turn.input.graphText),
        [],
        undefined,
        messagesRef.current.filter((message) => !allTurnMessageIds.has(message.id)),
        replacedMessageIds,
        inputCharacter,
        phoneAutoTurn,
        phoneRecipient,
        { turn, replaceInput: false },
        'auto-turn',
        inputMessage?.eventDisplayText,
      );
      return;
    }
    if (turn.mode === 'narrator') {
      void runGraph(
        storedNarratorInputText(turn.input.graphText),
        inputMessage?.imageAttachments ?? [],
        inputMessage,
        messagesRef.current.filter((message) => !allTurnMessageIds.has(message.id)),
        replacedMessageIds,
        undefined,
        false,
        undefined,
        { turn, replaceInput: false },
        'narrator',
      );
      return;
    }
    if (!inputMessage) {
      return;
    }
    const inputCharacter = inputMessage.speakerName
      ? matchingPhoneName(phoneCharacters, inputMessage.speakerName ?? '')
      : selectedCharacter;
    void runGraph(
      inputMessage.translatedText ?? inputMessage.originalText,
      inputMessage.imageAttachments ?? [],
      inputMessage,
      messagesRef.current.filter((message) => !allTurnMessageIds.has(message.id)),
      replacedMessageIds,
      inputCharacter,
      inputMessage.phoneMessage,
      inputMessage.phoneTo
        ? matchingPhoneName(phoneCharacters, inputMessage.phoneTo ?? '')
        : undefined,
      { turn, replaceInput: false },
    );
  }

  function cancelEditMessage() {
    setEditingMessageId(null);
    setEditingDraft('');
  }

  /** These contacts arrive after their turn was committed, so its undo point has to learn about them. */
  function captureStoryContacts(changedTurns: TurnRecord[]) {
    const checkpoints = turnCheckpointsRef.current;
    setTurnCheckpoints(npcParticipants.captureHistory(messagesRef.current,
      changedTurns.filter((turn) => checkpoints.some((entry) => entry.turnId === turn.id)), checkpoints));
  }

  function unlinkWhatsUpNumber(accountId: string) {
    if (isRunning) return;
    const { messages: unlinked, removed } = unlinkIntroducedNumber(messagesRef.current, accountId, npcParticipants.characters());
    if (removed.length === 0) return;
    replaceMessages(unlinked);
    commitNodes(retractStoryContacts(nodesRef.current, removed));
    bumpSessionDirty();
  }

  function undoLastTurn() {
    if (activeRunRef.current) return;
    const turnIndex = lastSessionTurnIndex(turnsRef.current);
    const turn = turnIndex >= 0 ? turnsRef.current[turnIndex] : undefined;
    if (isRunning) {
      return;
    }
    if (!turn || !turnUndoAvailable(turn, turnCheckpointsRef.current)) {
      return;
    }
    removeTurnAt(turnIndex);
  }

  function removeTurnAt(turnIndex: number) {
    const turn = turnsRef.current[turnIndex];
    if (!turn) return;
    const removedIds = turnMessageIds(turn);
    const nextTurns = turnsRef.current.filter((_, index) => index !== turnIndex);
    turnsRef.current = nextTurns;
    setTurns(nextTurns);
    messagesRef.current = messagesRef.current.filter((message) => !removedIds.has(message.id));
    setMessages(messagesRef.current);
    applyTurnCheckpointRuntime(turn, 'before');
    pruneStorybookExternalImagesForMessages(messagesRef.current, flattenTurnMessages([turn]));
    setOutputActionChoicesHiddenByTurn(turn.id, false);
    removeTurnCheckpoint(turn.id);
    removeTurnTracesForTurn(turn.id);
    const removedTurnMessages = flattenTurnMessages([turn]);
    setChatGpdChatsByCharacter((current) =>
      revertSimulatedAiChatsForMessages(current, removedTurnMessages, messagesRef.current)
    );
    setPhoneNotesByCharacter((current) =>
      revertCreatedPhoneNotesForMessages(current, removedTurnMessages, messagesRef.current)
    );
    const revertedDevices = revertTurnInventoryForAll(devicesByCharacterRef.current, turn.id);
    devicesByCharacterRef.current = revertedDevices;
    setDevicesByCharacter(revertedDevices);
    if (nextTurns.length === 0 && !activeSessionFileName) {
      markSessionClean();
    } else {
      bumpSessionDirty();
    }
    cancelEditMessage();
  }

  function cancelRunOrUndoLastTurn() {
    if (isRunning) {
      cancelCurrentRun('cancel');
      return;
    }
    undoLastTurn();
  }

  function beginEditMessage(message: MessageRecord, visibleText: string) {
    if (isRunning) {
      return;
    }
    setEditingMessageId(message.id);
    setEditingDraft(visibleText);
  }

  function applyInputTimeCommands(commands: StructuredInputCommand[]) {
    const timeCommandResult = applyTimeCommandsToWorkflowNodes(nodesRef.current, commands);
    if (timeCommandResult.error) {
      notifySystem('warning', timeCommandResult.error);
      return false;
    }
    if (timeCommandResult.appliedDateTime) {
      commitNodes(timeCommandResult.nodes);
      notifySystem('info', `RP Time set to ${timeCommandResult.appliedDateTime}.`);
    }
    return true;
  }

  function regenerateEditedMessage() {
    if (editingMessageId === null) {
      return;
    }
    if (isRunning) {
      const retry = activeRunRef.current?.retry;
      if (retry) {
        pendingRunRestartRef.current = retry;
        cancelCurrentRun('restart');
      }
      return;
    }
    const editedText = editingDraft.trim();
    if (!editedText) {
      return;
    }
    const inputIndex = messagesRef.current.findIndex((message) => message.id === editingMessageId);
    const inputMessage = messagesRef.current[inputIndex];
    if (inputIndex < 0 || inputMessage?.role !== 'user') {
      cancelEditMessage();
      return;
    }
    const inputCharacter = inputMessage.speakerName
      ? matchingPhoneName(phoneCharacters, inputMessage.speakerName ?? '')
      : selectedCharacter;
    const turn =
      turnsRef.current.find((entry) => entry.id === inputMessage.turnId) ??
      turnsRef.current[turnsRef.current.length - 1];
    if (!turn || turn.id !== turnsRef.current[turnsRef.current.length - 1]?.id) {
      cancelEditMessage();
      return;
    }
    const replacedMessageIds = turnMessageIds(turn);
    cancelEditMessage();
    void runGraph(
      editedText,
      inputMessage.imageAttachments ?? [],
      undefined,
      messagesRef.current.filter((message) => !replacedMessageIds.has(message.id)),
      replacedMessageIds,
      inputCharacter,
      inputMessage.phoneMessage,
      inputMessage.phoneTo
        ? matchingPhoneName(phoneCharacters, inputMessage.phoneTo ?? '')
        : undefined,
      { turn, replaceInput: true },
      inputMessage.speakerName === narratorSpeakerName ? 'narrator' : 'user',
    );
  }

  function startPhoneInitiativeTurn() {
    if (isRunning || narratorSelected || !selectedCharacter) return;
    const switches = nodesRef.current.filter((node) => node.data.nodeType === 'llm-prompt-switch');
    if (!switches.some((node) => node.data.llmPromptSwitchPromptAftersByOutput?.[socialMediaMessageFormat]?.[7]?.trim())) {
      notifySystem('warning', 'This workflow needs Social Media slot 7 (Phone Initiative). Load an updated default workflow or add the prompt slot.');
      return;
    }
    rememberChatCharacter(selectedCharacter.id);
    void runGraph('', [], undefined, messagesRef.current, undefined, selectedCharacter,
      false, undefined, undefined, 'user', undefined, undefined, undefined, false, socialMediaMessageFormat, 7);
  }

  function startInitiativeTurn() {
    if (isRunning || narratorSelected || !selectedCharacter || draft.trim() || draftImages.length || draftCommands.length) return;
    const switches = nodesRef.current.filter((node) => node.data.nodeType === 'llm-prompt-switch');
    if (!switches.some((node) => node.data.llmPromptSwitchPromptAftersByOutput?.[0]?.[6]?.trim())) {
      notifySystem('warning', 'This workflow needs Normal RP slot 6 (AI Action / User Reaction). Load an updated default workflow or add the prompt slot.');
      return;
    }
    setAiInitiativeUsed(true);
    rememberChatCharacter(selectedCharacter.id);
    void runGraph('', [], undefined, messagesRef.current, undefined, selectedCharacter,
      false, undefined, undefined, 'user', undefined, undefined, undefined, false, 0, 6);
  }

  function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRunning) {
      cancelCurrentRun('cancel');
      return;
    }
    const message = draft.trim();
    const inputPayload = structuredInputPayload(draftCommands, message);
    if (!message && draftImages.length === 0) {
      if (inputPayload.commands.some((command) => command.type === 'time')) {
        if (applyInputTimeCommands(inputPayload.commands)) {
          setDraft('');
          setDraftCommands([]);
        }
      }
      return;
    }
    const commandCheck = applyTimeCommandsToWorkflowNodes(nodesRef.current, inputPayload.commands);
    if (commandCheck.error) {
      notifySystem('warning', commandCheck.error);
      return;
    }
    setDraft('');
    setDraftCommands([]);
    setDraftImages([]);
    if (!narratorSelected && selectedCharacter) {
      rememberChatCharacter(selectedCharacter.id);
    }
    void runGraph(
      message,
      draftImages,
      undefined,
      messagesRef.current,
      undefined,
      narratorSelected ? undefined : selectedCharacter,
      false,
      undefined,
      undefined,
      narratorSelected ? 'narrator' : 'user',
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      inputPayload,
    );
  }

  function submitOutputActionChoice(selection: InputActionSelection) {
    if (isRunning) {
      return;
    }
    if (selection.mode === 'state') {
      notifySystem('info', 'State Output Actions are not implemented yet.');
      return;
    }
    const actionText = selection.text ?? selection.value ?? selection.label;
    const requestedPlayer = selection.player?.trim();
    const requestedPlayerKey = requestedPlayer?.toLocaleLowerCase();
    let runNarratorSelected = narratorSelected;
    let runSelectedCharacter = selectedCharacter;

    if (requestedPlayer && requestedPlayerKey !== 'current') {
      if (phoneNamesMatch(requestedPlayer, narratorSpeakerName)) {
        runNarratorSelected = true;
        runSelectedCharacter = undefined;
      } else {
        const targetCharacter = findOutputActionPlayer(playerCharacters, requestedPlayer);
        if (targetCharacter) {
          runNarratorSelected = false;
          runSelectedCharacter = targetCharacter;
        } else {
          runNarratorSelected = true;
          runSelectedCharacter = undefined;
          notifySystem('warning', `Output Actions could not find player "${requestedPlayer}". Falling back to Narrator.`);
        }
      }
    }

    if (!runNarratorSelected && runSelectedCharacter) {
      rememberChatCharacter(runSelectedCharacter.id);
    }
    void runGraph(
      actionText,
      [],
      undefined,
      messagesRef.current,
      undefined,
      runNarratorSelected ? undefined : runSelectedCharacter,
      false,
      undefined,
      undefined,
      runNarratorSelected ? 'narrator' : 'user',
      undefined,
      undefined,
      undefined,
      false,
      selection.messageFormat,
      selection.turnMode,
    );
  }

  const {
    submitBankTransfer,
    submitMatchMeAction,
    submitOnlyFriendsWalletTransfer,
    commitCreatedPhoneNote,
    updatePhoneNoteColor,
    deletePhoneNote,
    commitChatGpdChat,
  } = useDirectAppActions({
    runGraph,
    isRunning,
    messagesRef,
    turnsRef,
    undoLastTurn,
    replaceLastTurnCreatedPhoneNote,
    removeLastTurnCreatedPhoneNote,
    viewedPhoneCharacter,
    phoneNotesByCharacter,
    setPhoneNotesByCharacter,
    notifySystem,
  });

  async function submitSocialPost(request: {
    author: StorybookCharacter;
    post: SocialPostRecord;
    image?: ChatImageAttachment;
  }) {
    if (isRunning) {
      return false;
    }
    return runGraph(
      socialPostInputText(request.post, npcParticipants.characters()),
      request.image ? [request.image] : [],
      undefined,
      messagesRef.current,
      undefined,
      request.author,
      false,
      undefined,
      undefined,
      'user',
      undefined,
      undefined,
      undefined,
      false,
      socialMediaMessageFormat,
      // Each social app has its own prompt slot: 0 = Fotogram, 1 = OnlyFriends.
      request.post.app === 'fotogram' ? 0 : 1,
      undefined,
      undefined,
      request.post,
    );
  }

  // Social posts link images by Storybook/Gallery id instead of storing their
  // own copy. Uploaded files are imported into the acting character's Gallery
  // first (deduplicated by image data), then the post references the saved id.
  async function importSocialPostImage(request: {
    owner: StorybookCharacter;
    image: ChatImageAttachment;
  }) {
    const normalized = await normalizeImageAttachment(
      {
        name: request.image.name,
        mimeType: request.image.mimeType,
        size: request.image.size,
        dataUrl: request.image.dataUrl,
      },
      () => `image-${uniqueId()}`,
    );
    const savedImages = ensureImagesForStorybookCharacter(
      request.owner,
      [normalized],
      '',
      (addedCount) =>
        addedCount > 0
          ? `Saved uploaded image for ${request.owner.name}.`
          : `Uploaded image already saved for ${request.owner.name}.`,
      { turnUpload: true },
    );
    if (!savedImages?.length) {
      notifySystem('error', `Could not save the uploaded image for ${request.owner.name}.`);
      return undefined;
    }
    return savedImages[0];
  }

  async function submitSocialThreadAction(request: {
    actor: StorybookCharacter;
    action: SocialThreadActionRecord;
    existingComments: SocialReactionComment[];
    likeCount: number;
  }) {
    if (isRunning) {
      return false;
    }
    return runGraph(
      socialThreadActionInputText(
        request.action,
        request.existingComments,
        request.likeCount,
        npcParticipants.characters(),
      ),
      [],
      undefined,
      messagesRef.current,
      undefined,
      request.actor,
      false,
      undefined,
      undefined,
      'user',
      undefined,
      undefined,
      undefined,
      false,
      socialMediaMessageFormat,
      // Both thread actions share the app's prompt slot.
      request.action.app === 'fotogram' ? 2 : 3,
      undefined,
      undefined,
      undefined,
      request.action,
      {
        existingComments: request.existingComments,
        likeCount: request.likeCount,
      },
    );
  }

  function saveMatchMeProfile(owner: StorybookCharacter, profile: DatingProfile, avatar?: AppAvatarChoice) {
    if (isRunning || activeTurnCollectorRef.current) return false;
    const characters = npcParticipants.characters();
    const currentOwner = characters.find((entry) => entry.id === owner.id);
    if (!currentOwner) return false;
    const state = matchMeState(characters, messagesRef.current);
    const entries = migrateDatingHistory(currentOwner, state, messagesRef.current, new Date().toISOString());
    return commitLocalAppTurn(entries, () => saveDatingProfile(currentOwner, { ...profile, messages: undefined, historyVersion: 1 }, avatar));
  }

  function initializeMatchMe(owner: StorybookCharacter) {
    const current = storyCharactersFromNodes(nodesRef.current).find((entry) => entry.id === owner.id);
    if (current?.social.plotTwist && current.social.plotTwist.historyVersion !== 1) saveMatchMeProfile(current, current.social.plotTwist);
  }

  useMatchMeMigration(storyCharacters, isRunning, initializeMatchMe);

  async function submitSocialDirectMessage(message: SocialDirectMessageRecord, characterId: string) {
    if (isRunning) {
      return false;
    }
    const actor = socialDirectMessageActor(storyCharacters, characterId, message);
    if (!actor) {
      notifySystem('warning', 'The selected character no longer owns this social account. Reopen the app before sending a message.');
      return false;
    }
    if (message.app === 'onlyfriends' && message.tip !== undefined && (
      !Number.isFinite(message.tip) || message.tip <= 0 ||
      message.tip > onlyFriendsWalletBalance(actor, messagesRef.current, onlyFriendsPurchasesByCharacter, storyCharacters)
    )) {
      notifySystem('warning', 'Cannot send tip. Check the amount and top up your OnlyFriends balance first.');
      return false;
    }
    let slot = { fotogram: 4, onlyfriends: 5, matchme: 6 }[message.app];
    if (message.app === 'matchme') {
      if (!matchMeMessageAllowed(message, matchMeState(npcParticipants.characters(), messagesRef.current))) {
        notifySystem('warning', 'MatchMe message blocked: this conversation needs an active match.');
        return false;
      }
      try {
        const prepared = prepareMatchMePromptSlots(nodesRef.current);
        prepared.updates.forEach((update) => updateRuntimeNode(update.id, update.data));
        slot = prepared.slot;
      } catch (error) {
        notifySystem('warning', error instanceof Error ? error.message : String(error));
        return false;
      }
    } else message = { ...message, from: actor.name };
    let existing = messagesRef.current.find((entry) => entry.socialDirectMessage?.messageId === message.messageId);
    if (message.app === 'matchme' && !existing) {
      const saved = commitLocalAppTurn([{ role: 'user', originalText: socialDirectMessageHistoryText(message),
        includeInHistory: true, socialDirectMessage: message,
        turnContext: { englishProcessingEnabled, inputTranslationOnlyEnabled, displayLanguage } }], () => true,
        { messageFormat: socialMediaMessageFormat, promptSlot: slot });
      if (!saved) return false;
      existing = messagesRef.current.find((entry) => entry.socialDirectMessage?.messageId === message.messageId);
    }
    const outgoingTurn = message.app === 'matchme'
      ? turnsRef.current.find((turn) => turn.input.messages.some((entry) => entry.socialDirectMessage?.messageId === message.messageId))
      : undefined;
    if (message.app === 'matchme' && messagesRef.current.some((entry) => entry.socialDirectMessage?.replyToMessageId === message.messageId)) return true;
    return runGraph(
      socialDirectMessageInputText(message, messagesRef.current, npcParticipants.characters()),
      message.origin?.postImageId
        ? [socialImageById(message.origin.postImageId, npcSeedPostAccountId(message.origin.postId))].filter(
            (image): image is ChatImageAttachment => !!image,
          )
        : [],
      existing,
      messagesRef.current,
      outgoingTurn ? new Set(outgoingTurn.output.messages.map((entry) => entry.id)) : undefined,
      actor,
      false,
      undefined,
      outgoingTurn ? { turn: outgoingTurn, replaceInput: false } : undefined,
      'user',
      undefined,
      undefined,
      undefined,
      false,
      socialMediaMessageFormat,
      slot,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      message,
    );
  }

  async function submitMatchMeMessage(message: SocialDirectMessageRecord, characterId: string) {
    runCancelRequestedRef.current = false;
    const delivered = await submitSocialDirectMessage(message, characterId);
    if (delivered || !runCancelRequestedRef.current) return delivered;
    // A cancelled send is taken back like an undone turn, so the screen can
    // return the text to the composer instead of offering a retry.
    const turnIndex = turnsRef.current.findIndex((turn) =>
      turn.input.messages.some((entry) => entry.socialDirectMessage?.messageId === message.messageId));
    if (turnIndex >= 0) {
      if (turnIndex !== lastSessionTurnIndex(turnsRef.current)) return false;
      removeTurnAt(turnIndex);
    }
    return 'cancelled' as const;
  }

  function selectPhoneImagesFromComposer() {
    void selectPhoneImages();
  }

  function addPhoneImagesFromComposer(files: FileList | null) {
    void addPhoneImages(files);
  }

  function submitPhoneMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRunning) {
      cancelCurrentRun('cancel');
      return;
    }
    const message = phoneDraft.trim();
    const inputPayload = structuredInputPayload(phoneDraftCommands, message);
    if (!message && phoneImages.length === 0) {
      if (inputPayload.commands.some((command) => command.type === 'time')) {
        if (applyInputTimeCommands(inputPayload.commands)) {
          setPhoneDraft('');
          setPhoneDraftCommands([]);
        }
      }
      return;
    }
    const commandCheck = applyTimeCommandsToWorkflowNodes(nodesRef.current, inputPayload.commands);
    if (commandCheck.error) {
      notifySystem('warning', commandCheck.error);
      return;
    }
    if (narratorSelected) {
      notifySystem('warning', 'Narrator cannot send phone messages from the Phone tab. Use the Chat tab.');
      return;
    }
    if (!selectedPhoneContact) {
      notifySystem('warning', 'Select a phone contact first.');
      return;
    }
    if (selectedCharacter) {
      openPhoneConversation(selectedPhoneContact.conversationKey, selectedPhoneContact.latestPhoneId, {
        speakerId: selectedCharacter.id,
        contactId: selectedPhoneContact.character.id,
      });
    }
    const images = phoneImages;
    const replyTo = phoneReplyToMessage;
    retainReplyReferenceImages(replyTo);
    setPhoneDraft('');
    setPhoneDraftCommands([]);
    setPhoneImages([]);
    clearPhoneReply();
    setShowPhoneEmojiPicker(false);
    void runGraph(
      message,
      images,
      undefined,
      messagesRef.current,
      undefined,
      selectedCharacter,
      true,
      selectedPhoneContact.character,
      undefined,
      'user',
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      replyTo,
      inputPayload,
    );
  }

  async function runSelectedEvent() {
    if (isRunning || !eventManagerAvailable || !selectedEvent) {
      return;
    }
    const eventToRun = selectedEvent;
    const completeEvent = () => closeEvent(eventToRun.id, 'completed');
    if (eventToRun.channel === 'phone') {
      const senderName = eventToRun.phoneFrom ?? eventToRun.assignedTo;
      const recipientName = eventToRun.phoneTo ?? eventToRun.requestedBy;
      const sender =
        senderName
          ? matchingPhoneName(phoneCharacters, senderName)
          : selectedCharacter;
      const recipient =
        recipientName
          ? matchingPhoneName(phoneCharacters, recipientName)
          : undefined;
      if (!sender || !recipient) {
        notifySystem('warning', 'Phone event needs a sender and recipient character.');
        return;
      }
      const eventGraphText = eventGraphInputText(eventToRun);
      const eventNarratorText = eventChatDisplayText(
        eventToRun,
        rpDateTimeFormat,
        rpWeekdayLanguage,
      );
      await runGraph(
        eventGraphText,
        [],
        undefined,
        messagesRef.current,
        undefined,
        sender,
        true,
        recipient,
        undefined,
        'auto-turn',
        eventNarratorText,
        completeEvent,
        'received',
      );
      return;
    }
    const eventSpeaker = eventStoryCharacter(eventToRun, storyCharacters);
    if (!eventSpeaker) {
      notifySystem('warning', 'Event needs at least one Storybook participant.');
      return;
    }
    const eventGraphText = eventGraphInputText(eventToRun);
    const eventNarratorText = eventChatDisplayText(
      eventToRun,
      rpDateTimeFormat,
      rpWeekdayLanguage,
    );
    await runGraph(
      eventGraphText,
      [],
      undefined,
      messagesRef.current,
      undefined,
      eventSpeaker,
      undefined,
      undefined,
      undefined,
      'auto-turn',
      eventNarratorText,
      completeEvent,
    );
  }

  function triggerAutoTurn() {
    if (autoTurnDisabled) {
      return;
    }
    const inputNode = nodesRef.current.find((node) => node.data.nodeType === 'input');
    const autoTurnInstructions = autoTurnInstructionSettings(inputNode?.data.autoTurnInstructions);
    if (chatPanelView === 'events') {
      runSelectedEvent();
      return;
    }
    if (phoneInitiativeAutoTurn) {
      startPhoneInitiativeTurn();
      return;
    }
    if (chatPanelView === 'phone') {
      if (narratorSelected) {
        void runGraph(
          autoTurnNarratorPhoneInstruction(autoTurnInstructions),
          [],
          undefined,
          messagesRef.current,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          'narrator',
          undefined,
          undefined,
          undefined,
          true,
        );
        return;
      }
      if (!selectedCharacter || !selectedPhoneContact) {
        notifySystem('warning', 'Select a phone contact first.');
        return;
      }
      void runGraph(
        autoTurnPhoneInstruction(
          selectedCharacter.name,
          selectedPhoneContact.character.name,
          autoTurnInstructions,
        ),
        [],
        undefined,
        messagesRef.current,
        undefined,
        selectedCharacter,
        true,
        selectedPhoneContact.character,
        undefined,
        'auto-turn',
      );
      return;
    }
    if (!selectedCharacter && !narratorSelected) {
      notifySystem('warning', 'Select a Storybook character first.');
      return;
    }
    void runGraph(
      narratorSelected
        ? autoTurnNarratorInstruction(autoTurnInstructions)
        : autoTurnRpInstruction(selectedCharacter!.name, autoTurnInstructions),
      [],
      undefined,
      messagesRef.current,
      undefined,
      narratorSelected ? undefined : selectedCharacter,
      false,
      undefined,
      undefined,
      narratorSelected ? 'narrator' : 'auto-turn',
      undefined,
      undefined,
      undefined,
      narratorSelected,
    );
  }

  markUiEvent('app.render', { phase: 'headerStart' });
  const displayedWorkflowName = nodeViewNodes.length === 0
    ? 'none loaded'
    : activeWorkflowFileName
    ? activeWorkflowFileName === 'embedded workflow'
      ? 'Workflow from RP Save'
      : fileDisplayName(activeWorkflowFileName) ?? 'Workflow from RP Save'
    : 'not saved';
  const displayedSessionSavedTurn =
    activeSessionFileName && activeSessionSavedTurn !== null
      ? isSessionDirty
        ? `Turn ${activeSessionSavedTurn} Saved · ${recoveryFailed ? 'Autosave failed' : 'Unsaved'}`
        : `Turn ${activeSessionSavedTurn} Saved`
      : isSessionDirty
        ? recoveryFailed ? 'Unsaved · Autosave failed' : 'Unsaved · Autosave on'
        : null;
  const headerStorybookNode = nodeViewNodes.find(
    isStorybookSourceNode,
  );
  const headerStorybookFileName = headerStorybookNode?.data.storybookFileName;
  const headerStorybookJson = headerStorybookNode?.data.storybookJson;
  const headerHasStorybook = !!headerStorybookJson && !isEmptyRpStorybook(headerStorybookJson);
  const displayedStorybookName = displayStorybookName(
    fileDisplayName(headerStorybookFileName),
    headerStorybookJson,
  );

  const isSessionEncrypted = activeSessionProtection === 'encrypted';
  const displayedSessionFileName = fileDisplayName(activeSessionFileName)
    ?? (activeSessionFileName ? 'RP Save' : 'New game · Not saved');

  const isWorkflowEncrypted = activeWorkflowProtection === 'encrypted' && !!activeWorkflowFileName;
  const isStorybookEncrypted =
    (activeStorybookProtection === 'encrypted' && !!headerStorybookNode?.data.storybookFileName && headerHasStorybook) ||
    (isSessionEncrypted && !headerStorybookNode?.data.storybookFileName && headerHasStorybook) ||
    (activeWorkflowProtection === 'encrypted' && !headerStorybookNode?.data.storybookFileName && headerHasStorybook);
  const headerLockIcon = (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ marginLeft: '4px', verticalAlign: 'middle', opacity: 0.9, color: 'var(--success)' }}
      aria-hidden="true"
    >
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );

  const textDialogSourceNode = nodes.find((node) => node.id === textDialogNodeId);
  const textDialogNode = textDialogSourceNode;
  const jsonDialogNode = nodes.find((node) => node.id === jsonDialogNodeId);
  const storybookCreatorNode = nodeViewNodes.find((node) => node.id === storybookCreatorNodeId);
  const storybookEditorNode = nodeViewNodes.find((node) => node.id === storybookEditorNodeId);
  const customNodeAssistantNode = customNodeAssistant.activeNode;
  const nodeAssistantNode = nodeViewNodes.find((node) => node.id === nodeAssistantNodeId);
  const nodeAssistantMessages = nodeAssistantNodeId ? (nodeAssistantHistories[nodeAssistantNodeId] || []) : [];
  const workflowAssistantSnapshotJson = useMemo(
    () => workflowAssistantOpen ? createWorkflowAssistantSnapshotJson(nodeViewNodes, edges) : '',
    [edges, nodeViewNodes, workflowAssistantOpen],
  );
  const [assistantDebugSnapshotSections, setAssistantDebugSnapshotSections] =
    useState<DebugSnapshotAssistantSection[]>([]);
  useEffect(
    () => {
      // Building the debug snapshot reads refs and serializes large parts of the app
      // state, so it must not run during render; recompute only when the serialized
      // inputs change instead of on every render.
      if (!nodeAssistantNode && !workflowAssistantOpen) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAssistantDebugSnapshotSections(
        nodeAssistantNode || workflowAssistantOpen ? createAssistantDebugSnapshotSections() : [],
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeTokenEstimateBytesPerToken,
      edges,
      messages,
      nodeAssistantNode,
      nodeViewNodes,
      sessionName,
      systemLog,
      workflowAssistantOpen,
    ],
  );
  const setNodeAssistantMessages = (
    newMessages: React.SetStateAction<AssistantChatMessage[]>
  ) => {
    if (!nodeAssistantNodeId) return;
    setNodeAssistantHistories((prev) => {
      const current = prev[nodeAssistantNodeId] || [];
      const next = typeof newMessages === 'function'
        ? (newMessages as (prev: AssistantChatMessage[]) => AssistantChatMessage[])(current)
        : newMessages;
      return {
        ...prev,
        [nodeAssistantNodeId]: next,
      };
    });
  };
  const outputNode = nodeViewNodes.find(
    (node) => node.data.kind === undefined && node.data.nodeType === 'output',
  );
  const dialogueColorsEnabled = outputNode?.data.dialogueHighlightEnabled ?? false;
  useEffect(() => {
    setUiPerformanceContext({
      messageCount: messages.length, nodeCount: nodes.length, chatPanelView, isRunning,
      smoothChatAutoScrollEnabled, smoothChatAutoScrollMinSpeed,
      dialogueColorsEnabled, isChatPanelOpen,
    });
  }, [messages.length, nodes.length, chatPanelView, isRunning, smoothChatAutoScrollEnabled,
    smoothChatAutoScrollMinSpeed, dialogueColorsEnabled, isChatPanelOpen]);
  let editableUserMessageId: number | undefined;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === 'user' && message.includeInHistory !== false) {
      editableUserMessageId = message.id;
      break;
    }
  }
  const nodeViewContent = useNodeViewContent(nodeViewNodes);
  const nodeViewValues = useMemo<NodeViewValues>(() => ({
    connections,
    providerHealthById,
    onCheckProviderConnection: (connectionId) => {
      void checkProviderConnectionById(connectionId);
    },
    estimatedTokenBytesPerToken: activeTokenEstimateBytesPerToken,
    settingsValueDefinitions,
    settingsValues: resolvedWorkflowSettingsValues,
    promptActionCustomPresets,
    setPromptActionCustomPresets,
    promptActionSettings,
    setPromptActionSettings,
    promptTextCustomPresets,
    setPromptTextCustomPresets,
    contentNodes: nodeViewContent,
    edges,
  }), [
    activeTokenEstimateBytesPerToken,
    checkProviderConnectionById,
    connections,
    edges,
    nodeViewContent,
    providerHealthById,
    promptActionCustomPresets,
    promptActionSettings,
    promptTextCustomPresets,
    resolvedWorkflowSettingsValues,
    setPromptActionCustomPresets,
    setPromptActionSettings,
    setPromptTextCustomPresets,
    settingsValueDefinitions,
  ]);
  // Edge coloring/compatibility only ever reads id/kind/runPrepared/runCompleted
  // (see edgeRelevantNode in graph/edges.ts); keying this off that narrower,
  // stable projection instead of nodeViewNodes means an unrelated node-data
  // edit (a keystroke, a streamed status update elsewhere) no longer forces
  // every edge in the graph to be rebuilt and re-diffed by React Flow.
  const edgeRelevantNodes = useEdgeRelevantNodes(nodeViewNodes);
  const renderedEdges = useMemo(
    () => withSourceNodeStatusConnectionColors(removeEdgesConnectedToIncompatibleNodes(edgeRelevantNodes, edges), edgeRelevantNodes),
    [edges, edgeRelevantNodes],
  );
  const workflowCapabilityIndicators = useWorkflowCapabilities({
    nodes: nodeViewNodes,
    connections,
    providerHealthById,
    defaultConnectionId,
    promptActionSettings,
    dialogueVoiceMode,
    storyCharacters,
    resolvedNarratorProviderId,
    imageGenerationActive: comfyProviderActionActive === 'generate',
    audioGenerationActive:
      voiceGenerationActive || apiNarratorGenerationActive || readAloudActive,
  });

  const logMenuButton = (
    <button
      className={`connection-button log-button ${systemLogBadgeCount ? 'has-log' : ''}`}
      type="button"
      onClick={() => {
        setMobileSidebarOpen(false);
        setShowSystemLog(true);
      }}
      title="Open system log"
    >
      Log
      {systemLogBadgeCount > 0 && <span key={systemLogBadgeCount}>{systemLogBadgeCount}</span>}
    </button>
  );
  const npcLibraryMenuButton = (
    <button
      className="connection-button"
      type="button"
      onClick={() => {
        setMobileSidebarOpen(false);
        npcLibrary.show();
      }}
    >
      NPC Library
    </button>
  );
  const storybookSourceNodeId = nodes.find(isStorybookSourceNode)?.id;
  const lorebookNode = nodes.find((node) => node.data.kind === undefined && node.data.nodeType === 'lorebook');
  const promptSwitchNode = nodes.find((node) => node.data.kind === undefined && node.data.nodeType === 'llm-prompt-switch');
  const workflowNormalSlot = useMemo(() => {
    if (!promptSwitchNode) return undefined;
    const titles = llmPromptSwitchPromptTitles(promptSwitchNode.data, 0);
    const slotIndex = titles.length > 1 ? 1 : 0;
    return {
      title: titles[slotIndex] ?? 'RP Prompt Normal',
      before: llmPromptSwitchPromptBefores(promptSwitchNode.data, 0)[slotIndex] ?? '',
      after: llmPromptSwitchPromptAfters(promptSwitchNode.data, 0)[slotIndex] ?? '',
    };
  }, [promptSwitchNode]);
  const activePromptConnection = useMemo(() => {
    const connectionId = promptSwitchNode?.data.connectionId || defaultConnectionId;
    return connections.find((entry) => entry.id === connectionId) ?? connections[0];
  }, [connections, defaultConnectionId, promptSwitchNode]);
  const storyMemoryNode = nodes.find((node) => node.data.kind === undefined && node.data.nodeType === 'story-memory');
  const characterMemoryNode = nodes.find((node) => node.data.kind === undefined && node.data.nodeType === 'character-memory');

  const displayedLorebookSummary = useMemo(() => {
    if (!lorebookNode) return '';
    const storyBooks = Array.isArray(lorebookNode.data.lorebookFileNames) ? lorebookNode.data.lorebookFileNames : [];
    const globalBooks = Array.isArray(lorebookNode.data.lorebookGlobalFileNames) ? lorebookNode.data.lorebookGlobalFileNames : [];
    const total = storyBooks.length + globalBooks.length;
    if (total === 0) return 'No books loaded';
    const first = storyBooks[0] || globalBooks[0];
    const cleanFirst = first.replace(/(\.rpgraph-lorebook)?\.json$/i, '').replace(/_/g, ' ');
    return total === 1 ? cleanFirst : `${cleanFirst} (+${total - 1})`;
  }, [lorebookNode]);
  const runLlmTotals = bigScreenMode && runLlmReport ? runLlmReportTotals(runLlmReport) : null;
  const appMenuButtons = (
    <>
      {bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          onClick={() => {
            setMobileSidebarOpen(false);
            void openStartDialog();
          }}
          title="Choose a workflow and Storybook, or continue an RP Save"
        >
          Start
        </button>
      )}
      <button
        className="connection-button"
        type="button"
        onClick={() => {
          setMobileSidebarOpen(false);
          setShowOptions(true);
        }}
      >
        Options
      </button>
      <button
        className="connection-button"
        type="button"
        onClick={() => {
          setMobileSidebarOpen(false);
          openConnectionManager();
        }}
      >
        Providers
      </button>
      {!bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          onClick={() => {
            setMobileSidebarOpen(false);
            setNodeAssistantNodeId(null);
            setWorkflowAssistantOpen(true);
          }}
          title="Open workflow assistant. You can also press F1, or select a node and press F1 for node-specific help."
        >
          Assistant
        </button>
      )}
      {bigScreenMode ? npcLibraryMenuButton : logMenuButton}
      {bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          disabled={!storybookSourceNodeId}
          onClick={() => {
            setMobileSidebarOpen(false);
            if (storybookSourceNodeId) openStorybookCreator(storybookSourceNodeId);
          }}
          title={storybookSourceNodeId
            ? 'Create or edit the Storybook of the loaded workflow'
            : 'Load a workflow to edit its Storybook'}
        >
          Edit Storybook
        </button>
      )}
      {bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          disabled={!lorebookNode}
          onClick={() => {
            setMobileSidebarOpen(false);
            if (lorebookNode) {
              setTextDialogView('lorebook-editor');
              setTextDialogNodeId(lorebookNode.id);
            }
          }}
          title={lorebookNode
            ? 'Manage active story and global Lorebooks'
            : 'Load a workflow with a Lorebook node to manage Lorebooks'}
        >
          Lorebook
        </button>
      )}
      {bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          onClick={() => {
            setMobileSidebarOpen(false);
            if (promptPresets.length === 0 && workflowNormalSlot && (workflowNormalSlot.before.trim() || workflowNormalSlot.after.trim())) {
              const seeded = seedPresetFromWorkflowSlot({
                name: 'Workflow Normal RP',
                slotTitle: workflowNormalSlot.title,
                promptBefore: workflowNormalSlot.before,
                promptAfter: workflowNormalSlot.after,
              });
              setPromptPresets([seeded]);
              setActivePromptPresetId(seeded.id);
            }
            setShowPromptPresetsDialog(true);
          }}
          title={activePromptPreset
            ? `Manage prompt presets (Active: ${activePromptPreset.name})`
            : 'Manage toggleable prompt presets for Normal RP'}
        >
          Prompts
        </button>
      )}
      {bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          disabled={!storyMemoryNode && !characterMemoryNode}
          onClick={() => {
            setMobileSidebarOpen(false);
            if (storyMemoryNode) {
              setTextDialogView('story-memory');
              setTextDialogNodeId(storyMemoryNode.id);
            } else if (characterMemoryNode) {
              setTextDialogView('character-memory');
              setTextDialogNodeId(characterMemoryNode.id);
            }
          }}
          title={storyMemoryNode || characterMemoryNode
            ? 'Inspect story and character memory'
            : 'Load a workflow with memory nodes to inspect memory'}
        >
          Memory
        </button>
      )}
      {bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          onClick={() => {
            setMobileSidebarOpen(false);
            openInventoryForViewedCharacter('inventory');
          }}
          title="Inspect per-character devices, inventory, and Nightshift access"
        >
          Inventory
        </button>
      )}
      {bigScreenMode ? logMenuButton : npcLibraryMenuButton}
      <button
        className="connection-button"
        type="button"
        onClick={() => {
          setMobileSidebarOpen(false);
          void openFiles();
        }}
      >
        Files
      </button>
      {bigScreenMode && (
        <button
          className="connection-button"
          type="button"
          onClick={() => {
            setMobileSidebarOpen(false);
            setShowWebServerDialog(true);
          }}
          title={
            webServerStatus.running
              ? `Web Server ONLINE on port ${webServerStatus.port} (Click to manage)`
              : `Web Server OFFLINE on port ${webServerStatus.port} (Click to turn online)`
          }
          style={webServerStatus.running ? { color: '#38bdf8' } : undefined}
        >
          Web: {webServerStatus.running ? `Online (:${webServerStatus.port})` : `Offline (:${webServerStatus.port})`}
        </button>
      )}
    </>
  );
  const activeFileStatus = (
    <div className="topbar-file-status" aria-label="Active RP files">
      <div className="status-badge">
        <span className="session-label">RP save:</span>
        <span className="session-file">
          {displayedSessionFileName}
          {isSessionEncrypted && headerLockIcon}
        </span>
        {displayedSessionSavedTurn && (
          <span className="session-turn">{displayedSessionSavedTurn}</span>
        )}
      </div>
      <div className="status-badge">
        <span className="session-label">workflow:</span>
        <span className="session-file">
          {displayedWorkflowName}
          {isWorkflowEncrypted && headerLockIcon}
        </span>
      </div>
      <div className="status-badge">
        <span className="session-label">storybook:</span>
        <span className="session-file">
          {displayedStorybookName}
          {isStorybookEncrypted && headerLockIcon}
        </span>
      </div>
      {lorebookNode && (
        <div
          className="status-badge"
          style={{ cursor: 'pointer' }}
          onClick={() => {
            setTextDialogView('lorebook-editor');
            setTextDialogNodeId(lorebookNode.id);
          }}
          title="Click to manage Lorebooks"
        >
          <span className="session-label">lorebook:</span>
          <span className="session-file">{displayedLorebookSummary}</span>
        </div>
      )}
      {(storyMemoryNode || characterMemoryNode) && (
        <div
          className="status-badge"
          style={{ cursor: 'pointer' }}
          onClick={() => {
            if (storyMemoryNode) {
              setTextDialogView('story-memory');
              setTextDialogNodeId(storyMemoryNode.id);
            } else if (characterMemoryNode) {
              setTextDialogView('character-memory');
              setTextDialogNodeId(characterMemoryNode.id);
            }
          }}
          title="Click to check Memory"
        >
          <span className="session-label">memory:</span>
          <span className="session-file">
            {storyMemoryNode && characterMemoryNode
              ? 'Story + Characters'
              : storyMemoryNode
                ? 'Story Memory'
                : 'Character Memory'}
          </span>
        </div>
      )}
      <div
        className="status-badge"
        style={{ cursor: 'pointer' }}
        onClick={() => {
          setMobileSidebarOpen(false);
          setShowWebServerDialog(true);
        }}
        title="Click to manage Web Server & Mobile Access"
      >
        <span className="session-label">mobile web:</span>
        <span
          className="session-file"
          style={{ color: webServerStatus.running ? '#38bdf8' : undefined }}
        >
          {webServerStatus.running
            ? `${(webServerStatus.tailscaleIps && webServerStatus.tailscaleIps[0]) || (webServerStatus.ips && webServerStatus.ips[0]) || '127.0.0.1'}:${webServerStatus.port}`
            : 'Offline'}
        </span>
      </div>
    </div>
  );
  const isDesktopApp = typeof window !== 'undefined' && Boolean(window.rpgraph?.isDesktopApp && !window.__RPGRAPH_WEB_MODE__);
  // Shared by the phone's image picker and the Character Assistant, so both
  // get the same assistant behaviour from one definition.
  const submitImageAssistantMessage: ImageGenerationAssistantDialogProps['onSubmitAssistantMessage'] = async ({
                connectionId,
                imageProviderId,
                currentPrompt,
                currentSettings,
                currentImage,
                referenceImages = [],
                availableCharacterLoras,
                characterContext,
                chatHistoryContext,
                messages,
                userMessage,
                describeImage,
                describeFromPromptOnly,
                characterLoraOverride,
              }) => {
                await prepareImageAssistantLlmProvider({
                  llmProviderId: connectionId,
                  comfyProviderId: imageProviderId,
                });
                const attachImage = !!currentImage && !describeFromPromptOnly;
                if (attachImage || referenceImages.length > 0) {
                  const visionEnabled = await nodeLlm.supportsVision(
                    connectionId,
                    'Image Generation Assistant',
                  );
                  if (!visionEnabled) {
                    throw new Error('The selected assistant provider needs vision enabled to inspect generated or reference images.');
                  }
                }
                const completion = await nodeLlm.complete({
                  connectionId,
                  label: 'Image Generation Assistant',
                  prompt: imageGenerationAssistantPrompt(
                    currentPrompt,
                    currentSettings,
                    currentImage?.description ?? '',
                    availableCharacterLoras,
                    characterContext,
                    chatHistoryContext,
                    messages,
                    userMessage,
                    describeImage,
                    describeFromPromptOnly,
                    connections.some((connection) => connection.id === imageProviderId && isComfyImageConnection(connection)),
                    referenceImages,
                    supportsImageGenerationReferences(connections.find((connection) => connection.id === imageProviderId), providerHealthById[imageProviderId]),
                    imageModelContext(connections.find((connection) => connection.id === imageProviderId), currentSettings.characterLora, characterLoraOverride),
                  ),
                  images: [...imageReferenceAttachments(referenceImages), ...(attachImage && currentImage ? [{
                    id: 'image-generation-assistant-current',
                    name: 'Currently selected generated image',
                    mimeType: /^data:([^;,]+)/.exec(currentImage.dataUrl)?.[1] ?? 'image/png',
                    size: encodedDataUrlBytes(currentImage.dataUrl),
                    dataUrl: currentImage.dataUrl,
                    description: currentImage.description,
                  }] : [])],
                  temperature: 0.2,
                });
                return parseImageGenerationAssistantResult(completion.text, describeImage);
              };

  const windowControls = isDesktopApp && !isMobile ? (
    <div className="window-controls" aria-label="Window controls">
      <button
        className="window-control"
        type="button"
        onClick={() => void window.rpgraph.minimizeWindow()}
        aria-label="Minimize window"
        title="Minimize"
      >
        <span className="window-control-icon minimize" aria-hidden="true" />
      </button>
      <button
        className="window-control"
        type="button"
        onClick={() => void window.rpgraph.toggleFullScreenWindow()}
        aria-label="Toggle full screen"
        title="Full screen (F11)"
      >
        <span className="window-control-icon full-screen" aria-hidden="true" />
      </button>
      <button
        className="window-control"
        type="button"
        onClick={() => void window.rpgraph.toggleMaximizeWindow()}
        aria-label="Maximize or restore window"
        title="Maximize / Restore"
      >
        <span className="window-control-icon maximize" aria-hidden="true" />
      </button>
      <button
        className="window-control close"
        type="button"
        onClick={() => void window.rpgraph.closeWindow()}
        aria-label="Close window"
        title="Close"
      >
        <span className="window-control-icon close" aria-hidden="true" />
      </button>
    </div>
  ) : null;
  const brandHeading = (
    <h1>
      <button
        className="brand-name"
        type="button"
        onClick={() => {
          setWelcomeRequested(true);
          setShowWelcome(true);
        }}
        aria-label="RPgraph Studio: open welcome guide"
      >
        <span className="brand-name-rp">RP</span>graph Studio
      </button>
      <span className="app-version">v{packageMetadata.version} Beta</span>
    </h1>
  );
  const graphSystemToast = visibleLogEntry && (
    <div
      key={visibleLogEntry.id}
      className={`graph-system-toast ${visibleLogEntry.level}`}
      role="status"
      aria-live="polite"
    >
      <div className="graph-system-toast-content">
        <strong>{visibleLogEntry.level}</strong>
        <span>{visibleLogEntry.text}</span>
      </div>
    </div>
  );

  markUiEvent('app.render', { phase: 'bodyEnd' });
  return (
    <AccountLinkContext.Provider value={accountLinkContext}>
    <ModelAssignmentContext.Provider value={modelAssignmentContext}>
    <div
      className={`studio node-text-${nodeTextSize}${glassDesignEnabled ? ' glass-design-active' : ''}${bigScreenMode ? ' big-screen-active' : ''}${isMobile ? ' is-mobile' : ''}`}
      style={{
        ...textEffectsStyle(textEffects),
        ...characterColorStyle,
        '--character-name-animation-state': smoothChatAutoScrollActive ? 'paused' : 'running',
        '--glass-opacity': glassDesignOpacity,
        '--glass-blur': glassDesignEnabled ? '1px' : '0px',
        '--big-screen-panel-width': isMobile ? '100vw' : `${bigScreenColumnWidth}px`,
        '--big-screen-edge-width': isMobile ? '0px' : `${bigScreenEdgeWidth}px`,
        '--big-screen-rail-offset': isMobile ? '0px' : `${bigScreenRailOffset}px`,
      } as React.CSSProperties}
    >
      {showRunLlmReport && runLlmReport && (
        <RunLlmReportDialog
          currentReport={runLlmReport}
          currentDurationMs={runDurationMs}
          history={runHistory}
          isRunning={isRunning && activeRunId === runLlmReport.runId}
          isPaused={isPaused}
          runStartTimeMs={runStartTimeMs}
          onClose={() => setShowRunLlmReport(false)}
        />
      )}
      {bigScreenMode ? (
        <>
          <button
            type="button"
            className="mobile-menu-toggle"
            onClick={() => { setMobileDockMoreOpen(false); setMobileSidebarOpen((prev) => !prev); }}
            aria-label="Toggle navigation menu"
            title="Menu"
          >
            <span aria-hidden="true">{mobileSidebarOpen ? '✕' : '☰'}</span>
          </button>
          {mobileSidebarOpen && (
            <div
              className="mobile-sidebar-backdrop"
              onClick={() => setMobileSidebarOpen(false)}
            />
          )}
          <aside
            className={`big-screen-sidebar${mobileSidebarOpen ? ' mobile-open' : ''}`}
            aria-label="Application menu"
            onTouchStart={handleSidebarTouchStart}
            onTouchMove={handleSidebarTouchMove}
            onTouchEnd={handleSidebarTouchEnd}
          >
            <div className="big-screen-brand brand">{brandHeading}</div>
            <nav className="big-screen-menu" aria-label="Main menu">
              {appMenuButtons}
              <button className="connection-button" type="button" onClick={() => {
                setMobileSidebarOpen(false);
                void saveCurrentSession();
              }}>
                Save RP
              </button>
              <button
                className="connection-button"
                type="button"
                title="Save as a new RP save file, keeping the current one"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  void saveSessionAsNewSlot();
                }}
              >
                New Save
              </button>
            </nav>
            <div className="big-screen-files">
              {activeFileStatus}
              {settingsStatus && <span className="workflow-status">{settingsStatus}</span>}
            </div>
            <div className="big-screen-runtime">
              <button
                className="big-screen-runtime-button"
                type="button"
                onClick={() => setShowRunLlmReport(true)}
                disabled={!runLlmReport}
                title="Show LLM calls for the current or last run"
              >
                <span>Runtime</span>
                <span className="big-screen-runtime-clock">
                  <LiveRunClock isRunning={isRunning} isPaused={isPaused} startTimeMs={runStartTimeMs} finalMs={runDurationMs} /> s
                </span>
              </button>
              <BigScreenRunSteps
                calls={runLlmReport && (!isRunning || activeRunId === runLlmReport.runId) ? runLlmReport.calls : []}
                nodes={nodes}
                isRunning={isRunning}
              >
                <dl className="big-screen-runtime-stats" aria-label="LLM usage of the current or last run">
                  <div><dt>Input tokens</dt><dd>{runLlmTotals ? tokenCell(runLlmTotals.inputTokens) : '-'}</dd></div>
                  <div><dt>Output tokens</dt><dd>{runLlmTotals ? tokenCell(runLlmTotals.outputTokens) : '-'}</dd></div>
                  <div>
                    <dt>Reasoning</dt>
                    <dd>{runLlmTotals ? tokenCell(runLlmTotals.hasReasoningTokens ? runLlmTotals.reasoningTokens : undefined) : '-'}</dd>
                  </div>
                  <div><dt>LLM calls</dt><dd>{runLlmReport ? runLlmReport.calls.length : '-'}</dd></div>
                </dl>
              </BigScreenRunSteps>
            </div>
            {graphSystemToast}
            <button className="big-screen-exit" type="button" onClick={() => setBigScreenMode(false)}>
              <ExitBigScreenIcon />
              Exit Big Screen
            </button>
          </aside>
          <div className="big-screen-window-bar">{windowControls}</div>
        </>
      ) : (
      <header className="topbar">
        <div className="brand">
          {brandHeading}
          <div className="header-brand-actions">
            {appMenuButtons}
          </div>
        </div>
        <div className="header-actions">
          {settingsStatus && <span className="workflow-status">{settingsStatus}</span>}
          {activeFileStatus}
          {windowControls}
        </div>
      </header>
      )}

      <main
        className={`workspace ${isResizing ? 'resizing' : ''}`}
      >
        <ErrorBoundary label="Graph Panel">
        {/* Big Screen covers the graph; inert keeps its nodes out of clicks and focus. */}
        <section className="graph-panel" aria-label="Workflow Graph" inert={bigScreenMode}>
          <div className="graph-toolbar">
            <div className="panel-label">
              <span>GRAPH</span>
              <PromptPresetOverview
                nodes={nodeViewNodes}
                connections={connections}
                promptActionCustomPresets={promptActionCustomPresets}
                setPromptActionCustomPresets={setPromptActionCustomPresets}
                promptActionSettings={promptActionSettings}
                setPromptActionSettings={setPromptActionSettings}
                promptTextCustomPresets={promptTextCustomPresets}
                setPromptTextCustomPresets={setPromptTextCustomPresets}
                updateNodeData={updateRuntimeNode}
              />
              <button
                className="graph-reset"
                type="button"
                onClick={() => void resetWorkflow()}
                disabled={!!activeSessionFileName}
                title={activeSessionFileName
                  ? 'Workflow reset is unavailable while an RP save is active.'
                  : 'Reset workflow'}
              >
                Reset Workflow
              </button>
              <button className="graph-reset" type="button" onClick={() => void saveCurrentWorkflow()}>
                Save Workflow
              </button>
              <button className="graph-reset" type="button" onClick={() => void saveCurrentSession()}>
                Save RP
              </button>
              <button
                className="graph-reset"
                type="button"
                title="Save as a new RP save file, keeping the current one"
                onClick={() => void saveSessionAsNewSlot()}
              >
                New Save
              </button>
              <button
                className="runtime-summary-button"
                type="button"
                onClick={() => setShowRunLlmReport(true)}
                disabled={!runLlmReport}
                title="Show LLM calls for the current or last run"
              >
                Runtime: <LiveRunClock isRunning={isRunning} isPaused={isPaused} startTimeMs={runStartTimeMs} finalMs={runDurationMs} /> s
              </button>
              <WorkflowCapabilityStrip indicators={workflowCapabilityIndicators} />
              {graphSystemToast}
            </div>
            {showDeletedNodeRestoreButton && (
              <button
                className="graph-restore-deleted"
                type="button"
                onClick={restoreLastDeletedNodes}
                title="Restore last deleted node"
                aria-label="Restore last deleted node"
              >
                ↶
              </button>
            )}
          </div>
          <UiRenderMark name="graph.start" />
          <NodeActionsContext.Provider value={nodeActions}>
            <NodeViewContext.Provider value={nodeViewValues}>
              <Profiler id="Graph" onRender={profileUiRender}>
              <ReactFlow
                nodes={nodes}
                edges={renderedEdges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onInit={initializeFlow}
                onDragOver={allowNodeDrop}
                onDrop={dropNode}
                onPaneContextMenu={(event) => {
                  closeNodeContextMenu();
                  openNodeMenu(event);
                }}
                onPaneClick={() => {
                  setNodeMenu(null);
                  closeNodeContextMenu();
                  setIsChatPanelOpen(false);
                }}
                onNodeClick={() => {
                  setIsChatPanelOpen(false);
                  closeNodeContextMenu();
                }}
                onNodeDoubleClick={(_event, node) => splitWireLink(node.id)}
                onNodeContextMenu={(event, node) => {
                  // Let form controls inside a node keep their native context
                  // menu — the Remove action would sit right under the cursor.
                  if (isEditableKeyboardTarget(event.target)) {
                    return;
                  }
                  setNodeMenu(null);
                  openNodeContextMenu(event, node);
                }}
                onSelectionContextMenu={(event, selectedNodes) => {
                  setNodeMenu(null);
                  openSelectionContextMenu(event, selectedNodes);
                }}
                onMoveStart={closeNodeContextMenu}
                onNodeDragStart={closeNodeContextMenu}
                onSelectionDragStart={closeNodeContextMenu}
                onBeforeDelete={handleBeforeNodeDelete}
                onNodesChange={onNodesChange}
                onNodesDelete={rememberDeletedNodes}
                onEdgesChange={onEdgesChange}
                onConnect={connectNodes}
                onReconnect={reconnectNodes}
                onReconnectStart={startReconnect}
                onReconnectEnd={finishReconnect}
                minZoom={0.25}
                maxZoom={1.6}
                nodesConnectable
                edgesReconnectable
                elementsSelectable
                onlyRenderVisibleElements
                deleteKeyCode={bigScreenMode ? null : ['Backspace', 'Delete']}
                multiSelectionKeyCode="Control"
                selectionKeyCode="Control"
                connectionRadius={connectionRadius}
                reconnectRadius={reconnectRadius}
                zoomOnDoubleClick={false}
                colorMode="dark"
                proOptions={{ hideAttribution: true }}
              >
                <Background
                  color="#273043"
                  gap={24}
                  size={1.5}
                  variant={BackgroundVariant.Dots}
                />
                <Controls position="bottom-left" showInteractive={false} />
                <ResourceMonitor />
              </ReactFlow>
              </Profiler>
            </NodeViewContext.Provider>
          </NodeActionsContext.Provider>
          <UiRenderMark name="graph.end" />
          <aside className="node-palette" aria-label="Available nodes">
            <div className="node-palette-handle" aria-hidden="true">
              NODES
            </div>
            <div className="node-palette-drawer">
              <header>
                <strong>Add Node</strong>
                <small>Drag onto graph</small>
              </header>
              <div className="node-palette-items">
                {groupedNodePaletteItems.map((group) => (
                  <section className="node-palette-group" key={group.title}>
                    <div className="node-palette-group-header">
                      <strong>{group.title}</strong>
                    </div>
                    {group.items.map((item) => {
                      const unavailable = nodeTypeUnavailable(item.type);
                      const favorite = favoriteNodeTypeSet.has(item.type);
                      return (
                        <div className={`node-palette-item-row${favorite ? ' favorite' : ''}`} key={item.type}>
                          <button
                            className="node-favorite-button"
                            type="button"
                            aria-pressed={favorite}
                            aria-label={favorite ? `Remove ${item.label} from quick add` : `Add ${item.label} to quick add`}
                            title={favorite ? 'Remove from right-click quick add' : 'Add to right-click quick add'}
                            onClick={() => toggleFavoriteNodeType(item.type)}
                          >
                            ★
                          </button>
                          <button
                            className="node-palette-item"
                            type="button"
                            disabled={unavailable}
                            draggable={!unavailable}
                            onDragStart={(event) => startNodeDrag(event, item.type)}
                          >
                            <span className="node-menu-item-label">
                              <span>{item.label}</span>
                              <small className="node-menu-item-version">v{item.version}</small>
                            </span>
                            <small>{unavailable ? 'Already in graph' : item.description}</small>
                          </button>
                        </div>
                      );
                    })}
                  </section>
                ))}
              </div>
            </div>
          </aside>
          {nodeMenu && (
            <div
              className="node-menu"
              style={{ left: nodeMenu.screen.x, top: nodeMenu.screen.y }}
            >
              <strong>Quick Add</strong>
              {favoriteNodeItems.length ? favoriteNodeItems.map((item) => {
                const unavailable = nodeTypeUnavailable(item.type);
                return (
                  <button
                    type="button"
                    key={item.type}
                    disabled={unavailable}
                    onClick={() => addNode(item.type)}
                  >
                    <span className="node-menu-item-label">
                      <span>{item.label}</span>
                      <small className="node-menu-item-version">v{item.version}</small>
                    </span>
                    <small>{unavailable ? 'Already in graph' : item.description}</small>
                  </button>
                );
              }) : (
                <p className="node-menu-empty">Mark nodes with ★ in the side panel.</p>
              )}
            </div>
          )}
          {nodeContextMenu && (
            <div
              className="node-menu"
              style={{ left: nodeContextMenu.screen.x, top: nodeContextMenu.screen.y }}
            >
              <strong>Node Actions</strong>
              {nodeContextMenu.selectedNodeIds.length >= 2 ? (
                <button
                  type="button"
                  onClick={() => removeNodes(nodeContextMenu.selectedNodeIds)}
                >
                  <span className="node-menu-item-label">
                    <span>Remove All Selected</span>
                  </span>
                  <small>{nodeContextMenu.selectedNodeIds.length} nodes selected</small>
                </button>
              ) : (
                <button type="button" onClick={() => removeNodes(nodeContextMenu.selectedNodeIds)}>
                  <span className="node-menu-item-label">
                    <span>Remove</span>
                  </span>
                  <small>Delete this node</small>
                </button>
              )}
            </div>
          )}
        </section>
        </ErrorBoundary>

        {bigScreenMode && <div className="big-screen-backdrop" aria-hidden="true" />}
        {/* Opening it means bumping the window edge with a pointer, which a touch
            screen never reports, so on a phone its hint could never be cleared. */}
        {(isChatPanelOpen || bigScreenMode) && !isResizing && !isMobile && (
          <EdgeCharacterPicker
            characters={playerCharacters}
            settingsLoadComplete={settingsLoadComplete}
            hintSeen={edgeCharacterPickerHintSeen}
            onHintSeen={setEdgeCharacterPickerHintSeen}
            selectedId={narratorSelected ? narratorCharacterId : selectedCharacter?.id}
            characterColors={characterColors}
            onSelect={selectChatCharacter}
          />
        )}
        <div
          className={`chat-drawer ${isChatPanelOpen || isResizing || bigScreenMode ? 'open' : ''}${bigScreenTablet ? ' big-screen-tablet' : ''}`}
          style={isMobile ? undefined : {
            gridTemplateColumns: bigScreenMode
              ? `${bigScreenEdgeWidth}px ${bigScreenColumnWidth}px ${bigScreenEdgeWidth}px`
              : `7px ${chatWidth}px`,
          }}
          onMouseEnter={() => setIsChatPanelOpen(true)}
        >
          <div
            className="panel-resizer"
            role="separator"
            aria-label="Resize chat panel"
            aria-orientation="vertical"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              setIsChatPanelOpen(true);
              setIsResizing(true);
            }}
          >
            {!bigScreenMode && <span className="chat-drawer-handle" aria-hidden="true">CHAT</span>}
          </div>

          <UiRenderMark name="chatPanel.start" />
          <ErrorBoundary label="Chat Panel">
          <aside className="chat-panel">
          {!bigScreenMode && (
          <div className="chat-header">
            <div className="chat-header-primary">
              <div className="chat-panel-tabs" role="tablist" aria-label="Chat views">
                <button
                  className={chatPanelView === 'chat' ? 'active' : ''}
                  type="button"
                  role="tab"
                  aria-selected={chatPanelView === 'chat'}
                  title={phoneAvailable ? 'Chat (switch with Tab)' : undefined}
                  onClick={() => selectChatPanelView('chat')}
	                >
	                  Chat
	                  {unreadChatCount > 0 && (
	                    <span className="tab-badge">{unreadChatCount}</span>
	                  )}
	                </button>
                {phoneAvailable && (
                  <PhoneTab
                    active={chatPanelView === 'phone'}
                    notificationCount={unreadPhoneNotificationCount}
                    viewedPhoneHasNotifications={viewedPhoneHasNotifications}
                    settingsLoadComplete={settingsLoadComplete}
                    switchHintSeen={phoneNotificationSwitchHintSeen}
                    onSelect={selectPhonePanelView}
                    onCycleNotificationOwner={cyclePhoneNotificationOwner}
                    onSwitchHintSeen={() => setPhoneNotificationSwitchHintSeen(true)}
                  />
                )}
                {laptopAvailable && viewedHasLaptop && (
                  <button
                    className={chatPanelView === 'laptop' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={chatPanelView === 'laptop'}
                    title="Laptop (availability follows the story)"
                    onClick={() => selectLaptopPanelView()}
                  >
                    Laptop
                  </button>
                )}
                {eventManagerAvailable && (
                  <button
                    className={chatPanelView === 'events' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={chatPanelView === 'events'}
                    onClick={() => selectChatPanelView('events')}
                  >
                    Events
                    {unreadEventCount > 0 && (
                      <span className="tab-badge">{unreadEventCount}</span>
                    )}
                  </button>
                )}
              </div>
              <div className="speaker-picker-menu" ref={characterDropdownRef}>
                <span className="speaker-picker-label">Play as</span>
                <button
                  type="button"
                  className="speaker-picker-button nodrag"
                  aria-expanded={characterDropdownOpen}
                  onClick={() => setCharacterDropdownOpen((current) => !current)}
                  style={
                    narratorSelected
                      ? {
                          color: '#cbd5e1',
                          textShadow: '0 0 8px rgba(203, 213, 225, 0.35)',
                        }
                      : selectedCharacter
                      ? {
                          color: characterColors.get(selectedCharacter.name),
                          textShadow: `0 0 8px ${characterColors.get(selectedCharacter.name)}`,
                        }
                      : undefined
                  }
                >
                  <CharacterName color={!narratorSelected && selectedCharacter ? characterColors.get(selectedCharacter.name) : undefined}>{narratorSelected ? narratorSpeakerName : selectedCharacter ? selectedCharacter.name : 'Select Character'}</CharacterName> ▾
                </button>
                {characterDropdownOpen && (
                  <div className="speaker-picker-popover" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        selectChatCharacter(narratorCharacterId);
                        setCharacterDropdownOpen(false);
                      }}
                      className="narrator-option"
                    >
                      {narratorSpeakerName}
                    </button>
                    {playerCharacters.map((character) => {
                      const charColor = characterColors.get(character.name);
                      return (
                        <button
                          type="button"
                          key={character.id}
                          role="menuitem"
                          onClick={() => {
                            selectChatCharacter(character.id);
                            setCharacterDropdownOpen(false);
                          }}
                          style={charColor ? { color: charColor } : undefined}
                        >
                          <CharacterName color={charColor}>{character.name}</CharacterName>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                className="switch-player-button"
                type="button"
                onClick={switchActivePlayer}
                disabled={switchPlayerDisabled}
                title={switchPlayerTitle}
              >
                Switch
              </button>
              <div className="header-turn-actions">
                <button
                  className="auto-turn-button"
                  type="button"
                  onClick={triggerAutoTurn}
                  disabled={autoTurnDisabled}
                  title={autoTurnTitle}
                >
                  {autoTurnLabel}
                </button>
                <div className="turn-controls" aria-label="Turn actions">
                  <button
                    type="button"
                    onClick={cancelRunOrUndoLastTurn}
                    disabled={undoTurnDisabled}
                    title={undoTurnTitle}
                    aria-label={undoTurnTitle}
                  >
                    {isRunning ? 'x' : '←'}
                  </button>
                  <button
                    type="button"
                    onClick={regenerateLastOutput}
                    disabled={!isRunning && !currentSessionTurn}
                    title={isRunning ? 'Cancel and restart the running RP output' : 'Regenerate the last RP output'}
                    aria-label={isRunning ? 'Cancel and restart the running RP output' : 'Regenerate the last RP output'}
                  >
                    ↶
                  </button>
                </div>
                <span className="turn-counter">
                  Turn {currentSessionTurn?.number ?? 0}
                </span>
              </div>
              <button
                className="big-screen-toggle"
                type="button"
                onClick={() => setBigScreenMode(true)}
                title="Big Screen: center the chat and hide the graph"
                aria-label="Enter Big Screen mode"
              >
                <EnterBigScreenIcon />
                Big Screen
              </button>
            </div>
          </div>
          )}
          <div className="chat-lockable">
          {chatPanelView === 'chat' ? (
            <Profiler id="Chat" onRender={profileUiRender}>
            <ChatConversationPanel
              key={panelSessionRevision}
              appCharacters={npcParticipants.characters()}
              activePromptRegexScripts={activePromptPreset?.regexScripts}
              richChatHtmlEnabled={!!activePromptPreset}
              {...runProgress(isRunning ? nodes : [])}
              messageStream={messageStream}
              onStreamContentChange={scrollChatThreadToBottomIfFollowing}
              storyCharacters={storyCharacters}
              characterColors={characterColors}
              selectedCharacter={selectedCharacter}
              isNarratorSelected={narratorSelected}
              draft={draft}
              draftCommands={draftCommands}
              draftImages={draftImages}
              editingMessageId={editingMessageId}
              editingDraft={editingDraft}
              editableUserMessageId={editableUserMessageId}
              isRunning={isRunning}
              isPaused={isPaused}
              runStartTimeMs={runStartTimeMs}
              onCancelRun={cancelRunOrUndoLastTurn}
              englishProcessingEnabled={englishProcessingEnabled}
              dialogueHighlightEnabled={dialogueColorsEnabled}
              dialogueVoiceSpeakerNames={dialogueVoiceSpeakerNames}
              activeDialogueVoiceKey={activeDialogueVoiceKey}
              onSpeakDialogue={(request) => {
                // Voice generation unloads local LLM models first; never do that mid-run.
                if (isRunning) {
                  return;
                }
                void speakDialogue(request);
              }}
              onGenerateVoiceMessageClip={async ({ messageId, speakerName, text }) => {
                // Voice generation unloads local LLM models first; never do that mid-run.
                if (isRunning) {
                  return null;
                }
                try {
                  return await generateVoiceMessageClip(messageId, speakerName, text);
                } catch (error) {
                  notifySystem(
                    'error',
                    `Phone voice message failed: ${error instanceof Error ? error.message : String(error)}`,
                  );
                  return null;
                }
              }}
              dialogueVoiceMode={dialogueVoiceMode}
              onDialogueVoiceModeChange={(mode) => {
                setDialogueVoiceMode(mode);
                if (mode !== 'read-aloud' && mode !== 'narrator-only' && readAloudActive) {
                  stopDialogueVoice();
                }
                if ((mode === 'preload' || mode === 'read-aloud') && !isRunning) {
                  void preloadTurnVoices(latestOutputTurnMessages(messages));
                }
              }}
              dialogueVoicePreloadDisabledReason={dialogueVoicePreloadDisabledReason}
              dialogueVoiceReadAloudDisabledReason={dialogueVoiceReadAloudDisabledReason}
              dialogueNarratorOnlyDisabledReason={dialogueNarratorOnlyDisabledReason}
              narratorProviderOptions={narratorProviderOptions}
              narratorProviderId={resolvedNarratorProviderId}
              narratorProviderWarning={narratorProviderWarning}
              onNarratorProviderChange={setDialogueNarratorProviderId}
              cloneVoiceProviderOptions={cloneVoiceProviderOptions}
              cloneVoiceProviderId={resolvedCloneVoiceProviderId}
              cloneVoiceProviderWarning={cloneVoiceProviderWarning}
              onCloneVoiceProviderChange={setDialogueCloneVoiceProviderId}
              onConfigureOpenRouterTts={openOpenRouterTtsSetup}
              voiceReadAloudActive={readAloudActive}
              onStopVoiceReadAloud={stopDialogueVoice}
              rpTimeTrackingEnabled={rpTimeTrackingEnabled}
              chatTextBrightness={chatTextBrightness}
              chatColorIntensity={chatColorIntensity}
              chatMessageAvatarSize={chatMessageAvatarSize}
              chatMessageAvatarsEnabled={chatMessageAvatarsEnabled}
              chatTextSize={chatTextSize}
              onChatTextSizeChange={setChatTextSize}
              phoneAuthorBadgesEnabled={phoneAuthorBadgesEnabled}
              onPhoneAuthorBadgesEnabledChange={changePhoneAuthorBadgesEnabled}
              chatReadsPhoneAppsEnabled={chatReadsPhoneAppsEnabled}
              onChatReadsPhoneAppsEnabledChange={changeChatReadsPhoneAppsEnabled}
              thoughtTextStyle={thoughtTextStyle}
              rpDateTimeFormat={rpDateTimeFormat}
              rpWeekdayLanguage={rpWeekdayLanguage}
              contextualReferenceImageIds={contextualReferenceImageIds}
              selectedReferenceImageIds={selectedReferenceImageIds}
              imageUploadEnabled={imageUploadVisionEnabled}
              imageUploadDisabledReason="Attach Image requires a provider with Activate vision features enabled."
              referenceImageContextEnabled={imageUploadVisionEnabled}
              referenceImageContextDisabledReason="Not possible without vision capabilities."
              canRunChat={
                isRunning ||
                draftCommands.some((command) => command.type === 'time') ||
                (
                  (!!draft.trim() || draftImages.length > 0) &&
                  characterStorybookNodes.length > 0 &&
                  (narratorSelected || !!selectedCharacter)
                )
              }
              runChatDisabledReason={
                characterStorybookNodes.length === 0
                  ? 'Add or load a Storybook with at least one named character to run the chat.'
                  : !narratorSelected && !selectedCharacter
                    ? 'Choose who you are playing as (or enable Narrator) to run the chat.'
                    : !draft.trim() && draftImages.length === 0
                      ? 'Type a message or attach an image to run the chat.'
                      : undefined
              }
              autoplayReplayDisabled={isRunning || (!narratorSelected && !selectedCharacter)}
              onAutoplayRunModeNow={(mode) => autoplay.runModeNow(
                mode,
                narratorSelected
                  ? narratorSpeakerName
                  : selectedCharacter?.name ?? '',
              )}
              imageInputRef={imageInputRef}
              chatThreadRef={chatThreadRef}
              onBeginEditMessage={beginEditMessage}
              onCancelEditMessage={cancelEditMessage}
              onRegenerateEditedMessage={regenerateEditedMessage}
              onEditingDraftChange={setEditingDraft}
              onPreviewImage={openImagePreview}
              onToggleReferenceImage={toggleReferenceImage}
              onPreviewImageCaptionChange={openImageCaptionChangePreview}
              onRemoveDraftImage={(imageId) =>
                setDraftImages((current) => current.filter((entry) => entry.id !== imageId))
              }
              phoneLinksEnabled={phoneAvailable}
              onOpenEmbeddedPhoneMessage={openEmbeddedPhoneMessage}
              onOpenEmbeddedSocialMessage={openEmbeddedSocialMessage}
              onOpenSocialPost={openSocialPost}
              socialImageById={socialImageById}
              socialLikesByAccount={socialLikesByAccount}
              onOutputActionChoice={submitOutputActionChoice}
              pendingQuestion={pendingQuestion}
              onAnswerUserQuestion={answerUserQuestion}
              aiInitiativeUsed={aiInitiativeUsed}
              onStartInitiativeTurn={startInitiativeTurn}
              onSubmitMessage={submitMessage}
              onDraftChange={setDraft}
              onDraftCommandsChange={setDraftCommands}
              onAddDraftImages={(files) => void addDraftImages(files)}
              onSelectDraftImages={() => void selectDraftImages()}
              onMessageContentLoaded={() => scrollChatThreadToBottomIfFollowing('smooth')}
            />
            </Profiler>
          ) : chatPanelView === 'phone' ? (
            <PhoneTabletFrame
              framed={!bigScreenMode}
              width={Math.min(chatPhoneWidth, maxChatPhoneWidth(chatWidth))}
              resizing={isPhoneResizing}
              onResizeStart={() => setIsPhoneResizing(true)}
            >
            {phoneStatusBarEnabled && <PhoneStatusBar
              rpDateTime={rpTimeTrackingEnabled ? latestHistoryRpDateTime(messages) : undefined}
              rpDateTimeFormat={rpDateTimeFormat}
              rpWeekdayLanguage={rpWeekdayLanguage}
            />}
            <PhoneAppListScaleContext.Provider value={phoneAppListScaleContext}>
            <AppMessageAvatars enabled={appMessageAvatarsEnabled} size={chatMessageAvatarSize} colors={characterColors}>
            <PhoneNotificationBanners
              key={panelSessionRevision}
              banners={phoneBanners}
              ownerId={viewedPhoneCharacter?.id ?? ''}
              latestMessageId={messages.reduce((latestId, message) => Math.max(latestId, message.id), 0)}
              latestRoundBaselineMessageId={latestRoundBaselineMessageId(messages)}
              onOpen={openPhoneBanner}
            />
            <DeviceScreenWrap
              display={viewedCharacterDevices.devices.phone.display}
              overlayLabel={`Phone display: ${viewedCharacterDevices.devices.phone.display}`}
            >
            <PhonePanel
              onStartInitiativeTurn={startPhoneInitiativeTurn}
              onScreenChange={setPhoneScreen}
              key={panelSessionRevision}
              appCharacters={npcParticipants.characters()}
              phoneContacts={phoneContacts}
              storyCharacters={storyCharacters}
              estimatedTokenBytesPerToken={activeTokenEstimateBytesPerToken}
              imageAssistantChatHistoryContext={formatChatHistory(
                lastTurnMessages(messages, 4),
                false,
                rpDateTimeFormat,
                rpWeekdayLanguage,
                messages,
                npcParticipants.characters(),
              )}
              characterColors={characterColors}
              selectedPhoneContact={selectedPhoneContact}
              onUnlinkNumber={isRunning ? undefined : unlinkWhatsUpNumber}
              selectedCharacter={viewedPhoneCharacter}
              selectedCharacterPlayable={
                !!viewedPhoneCharacter &&
                playerCharacters.some((character) => character.id === viewedPhoneCharacter.id)
              }
              selectedPhoneConversation={selectedPhoneConversation}
              selectedPhoneDividerAfterId={selectedPhoneDividerAfterId}
              highlightedPhoneMessageId={highlightedPhoneMessage?.id}
              highlightedPhoneMessagePulseKey={highlightedPhoneMessage?.pulseKey ?? 0}
              unreadPhoneConversations={unreadPhoneConversations}
              unreadBankingCount={unreadBankingCount}
              phoneAppNotificationCounts={phoneAppNotificationCounts}
              phoneHomeRequestId={phoneHomeRequestId}
              phoneAppOpenRequest={phoneAppOpenRequest}
              socialPostOpenRequest={socialPostOpenRequest}
              socialDirectMessageOpenRequest={socialDirectMessageOpenRequest}
              phoneImages={phoneImages}
              phoneGalleryImages={phoneGalleryImages}
              phoneDraft={phoneDraft}
              phoneDraftCommands={phoneDraftCommands}
              replyToMessage={phoneReplyToMessage}
              showPhoneEmojiPicker={showPhoneEmojiPicker}
              phoneEmojiOptions={phoneEmojiOptions}
              isRunning={isRunning}
              canSend={
                isRunning ||
                (
                  phoneDraftCommands.some((command) => command.type === 'time') &&
                  !narratorSelected
                ) ||
                (
                  (!!phoneDraft.trim() || phoneImages.length > 0) &&
                  characterStorybookNodes.length > 0 &&
                  !narratorSelected &&
                  !!selectedCharacter &&
                  !!selectedPhoneContact
                )
              }
              inputLocked={narratorSelected}
              voiceMessageSpeakerNames={dialogueVoiceSpeakerNames}
              onGenerateVoiceMessageClip={async ({ messageId, speakerName, text }) => {
                // Voice generation unloads local LLM models first; never do that mid-run.
                if (isRunning) {
                  return null;
                }
                try {
                  return await generateVoiceMessageClip(messageId, speakerName, text);
                } catch (error) {
                  notifySystem(
                    'error',
                    `Phone voice message failed: ${error instanceof Error ? error.message : String(error)}`,
                  );
                  return null;
                }
              }}
              englishProcessingEnabled={englishProcessingEnabled}
              rpTimeTrackingEnabled={rpTimeTrackingEnabled}
              phoneAuthorBadgesEnabled={phoneAuthorBadgesEnabled}
              phoneChatTextSize={phoneChatTextSize}
              rpDateTimeFormat={rpDateTimeFormat}
              rpWeekdayLanguage={rpWeekdayLanguage}
              contextualReferenceImageIds={contextualReferenceImageIds}
              selectedReferenceImageIds={selectedReferenceImageIds}
              imageUploadEnabled={imageUploadVisionEnabled}
              imageUploadDisabledReason="Upload from Computer requires a provider with Activate vision features enabled. Choose captioned images from the Phone Gallery instead."
              referenceImageContextEnabled={imageUploadVisionEnabled}
              referenceImageContextDisabledReason="Not possible without vision capabilities."
              phoneThreadRef={phoneThreadRef}
              phoneEmojiPickerRef={phoneEmojiPickerRef}
              phoneImageInputRef={phoneImageInputRef}
              onOpenPhoneContact={openPhoneContact}
              onMarkSelectedPhoneConversationSeen={markSelectedPhoneConversationSeen}
              onMarkBankingSeen={markViewedBankingSeen}
              onMarkPhoneAppSeen={markViewedPhoneAppSeen}
              onMarkSocialDirectMessagesSeen={markViewedSocialDmSeen}
              unreadSocialDirectMessages={unreadSocialDirectMessages}
              onOpenUnreadPhoneConversation={openUnreadPhoneConversation}
              unreadPhoneSwitchName={unreadPhoneSwitchName}
              onSwitchToViewedCharacter={() => {
                if (
                  viewedPhoneCharacter &&
                  storyCharacters.some((character) => character.id === viewedPhoneCharacter.id)
                ) {
                  selectChatCharacter(viewedPhoneCharacter.id);
                }
              }}
              onPreviewImage={openImagePreview}
              onToggleReferenceImage={toggleReferenceImage}
              onPreviewImageCaptionChange={openImageCaptionChangePreview}
              onScrollPhoneThreadToBottom={scrollPhoneThreadToBottom}
              onRemovePhoneImage={(imageId) =>
                setPhoneImages((current) => current.filter((entry) => entry.id !== imageId))
              }
              onPhoneDraftChange={setPhoneDraft}
              onPhoneDraftCommandsChange={setPhoneDraftCommands}
              onReplyToMessage={selectPhoneReplyFromComposer}
              onCancelPhoneReply={clearPhoneReply}
              onSubmitPhoneMessage={submitPhoneMessage}
              onTogglePhoneEmojiPicker={() => setShowPhoneEmojiPicker((current) => !current)}
              onSelectPhoneEmoji={selectPhoneEmoji}
              recentlyUsedEmojis={recentlyUsedEmojis}
              onSelectPhoneImages={selectPhoneImagesFromComposer}
              onSelectPhoneGalleryImage={selectPhoneGalleryImageFromComposer}
              onAddPhoneImages={addPhoneImagesFromComposer}
              bankTransferMessages={bankTransferMessages(messages)}
              socialMediaMessages={messages.filter(
                (message) =>
                  !!message.socialPost ||
                  !!message.socialThreadAction ||
                  !!message.socialReactions ||
                  !!message.socialDirectMessage || !!message.matchMeMatch || !!message.matchMeAction,
              )}
              onSubmitSocialPost={submitSocialPost}
              onSubmitSocialThreadAction={submitSocialThreadAction}
              onSubmitSocialDirectMessage={submitSocialDirectMessage}
              onSubmitMatchMeMessage={submitMatchMeMessage}
              onSaveDatingProfile={saveMatchMeProfile}
              onSaveWhatsUpAlias={(owner, alias, portraitId) => isRunning ? 'Wait until the current run has finished.'
                : !alias && whatsUpAliasInUse(owner, messagesRef.current) ? 'This account has chats and can only be renamed.'
                : saveWhatsUpAlias(owner, alias, portraitId)}
              whatsUpAliasInUse={viewedPhoneAliasInUse}
              phoneWritesAsAlias={phoneWritesAsAlias}
              phoneSenderUnknownToContact={phoneSenderUnknownToContact}
              onPhoneWritesAsAliasChange={setPhoneWritesAsAlias}
              onMatchMeAction={submitMatchMeAction}
              onCreateSocialAccount={saveStorybookSocialUsername}
              onImportSocialPostImage={importSocialPostImage}
              socialImageById={socialImageById}
              socialLikesByAccount={socialLikesByAccount}
              socialDirectoryUsers={socialDirectoryUsers}
              socialConnectionsByCharacter={socialConnectionsByCharacter}
              onAddSocialConnection={addSocialConnection}
              onToggleSocialLike={toggleSocialLike}
              onlyFriendsPurchasesByCharacter={onlyFriendsPurchasesByCharacter}
              onUnlockOnlyFriendsPost={unlockOnlyFriendsPost}
              bankingContactNames={viewedPhoneCharacter
                ? bankingContactsByCharacter[viewedPhoneCharacter.id] ?? []
                : []}
              onAddBankingContact={addBankingContact}
              onSendBankTransfer={submitBankTransfer}
              ownerDevices={viewedCharacterDevices}
              onBankCashTransfer={submitBankCashTransfer}
              onBuyMarketplaceListing={submitMarketplaceBuy}
              onSellMarketplaceItem={submitMarketplaceSell}
              onRefreshMarketplaceListings={helperConnectionId ? refreshMarketplaceListings : undefined}
              cryptoMarket={cryptoMarket}
              onBuyCrypto={submitCryptoBuy}
              onSellCrypto={submitCryptoSell}
              onTransferOnlyFriendsWallet={submitOnlyFriendsWalletTransfer}
              connections={connections}
              providerHealthById={providerHealthById}
              onSubmitImageAssistantMessage={submitImageAssistantMessage}
              onGenerateImageAssistantImages={generateImageAssistantImages}
              onSaveImageAssistantImage={async ({ characterId, dataUrl, description }) => {
                const character = storyCharacters.find((entry) => entry.id === characterId);
                if (!character) {
                  throw new Error('The selected Storybook character is no longer available.');
                }
                const mimeType = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? 'image/png';
                const image = await normalizeImageAttachment({
                  name: `generated-${character.name}.png`,
                  mimeType,
                  size: encodedDataUrlBytes(dataUrl),
                  dataUrl,
                }, () => `image-${uniqueId()}`);
                const savedImages = ensureImagesForStorybookCharacter(
                  character,
                  [image],
                  description,
                  (addedCount, updatedCount) =>
                    addedCount > 0
                      ? `Saved generated image for ${character.name}.`
                      : updatedCount > 0
                        ? `Updated generated image for ${character.name}.`
                        : `Generated image already saved for ${character.name}.`,
                );
                if (!savedImages?.length) {
                  throw new Error(`Could not save the image for ${character.name}.`);
                }
                notifySystem('info', `Saved generated image in ${character.name}'s Phone Gallery.`);
              }}
              onPhonePortraitsChange={(owner, portraits) => { if (!isRunning && !activeTurnCollectorRef.current) changePhonePortraits(owner, portraits); }}
              onPhoneWallpaperChange={changeStorybookPhoneWallpaper}
              chatGpd={chatGpd}
              chatGpdSidebarOpen={chatGpdSidebarOpen}
              onChatGpdSidebarOpenChange={setChatGpdSidebarOpen}
              chatGpdSidebarWidth={chatGpdSidebarWidth}
              onChatGpdSidebarWidthChange={setChatGpdSidebarWidth}
              archivedChatGpdChatIds={viewedPhoneCharacter
                ? archivedSimulatedAiChatIds(turns, viewedPhoneCharacter.id)
                : new Set()}
              phoneNotes={viewedPhoneCharacter
                ? phoneNotesByCharacter[viewedPhoneCharacter.id] ?? []
                : []}
              onPhoneNoteDelete={deletePhoneNote}
              onPhoneNoteColorChange={updatePhoneNoteColor}
              onPhoneNoteCommit={commitCreatedPhoneNote}
              onChatGpdChatCommit={commitChatGpdChat}
              phoneDesktopLayout={phoneDesktopLayout}
              onPhoneDesktopLayoutChange={setPhoneDesktopLayout}
              phoneDesktopIconSize={phoneDesktopIconSize}
              onPhoneDesktopIconSizeChange={setPhoneDesktopIconSize}
              phoneStatusBarEnabled={phoneStatusBarEnabled}
              onPhoneStatusBarEnabledChange={setPhoneStatusBarEnabled}
              phoneClockRpDateTime={latestHistoryRpDateTime(messages)}
              imageAssistantModelStateById={imageAssistantModelStateById}
              availableComfyModels={availableComfyModels}
              onLoadComfyModels={(connection) => void loadComfyModelLists(connection, { showStatus: false })}
              onSetImageAssistantLlmModelLoaded={setImageAssistantLlmModelLoaded}
              onUnloadImageAssistantComfyModel={unloadImageAssistantComfyModel}
              onRefreshImageAssistantModelState={(providerId) => void refreshImageAssistantModelState(providerId)}
            />
            </DeviceScreenWrap>
            </AppMessageAvatars>
            </PhoneAppListScaleContext.Provider>
            </PhoneTabletFrame>
          ) : chatPanelView === 'laptop' ? (
            <LaptopPanel
              key={panelSessionRevision}
              ctx={{
                characterId: viewedPhoneCharacter?.id ?? '',
                characterName: viewedPhoneCharacter?.name ?? inventoryCharacter?.name ?? 'Character',
                characterInfo: viewedPhoneCharacter
                  ? [viewedPhoneCharacter.profile.description, viewedPhoneCharacter.profile.personality, viewedPhoneCharacter.profile.speechStyle].map((part) => part?.trim()).filter(Boolean).join('\n')
                  : '',
                dev: viewedCharacterDevices,
                onTransition: (action) => transitionDevices(viewedPhoneCharacter?.id ?? '', action),
                onOpenInventory: openInventoryForViewedCharacter,
                rpDateTime: rpTimeTrackingEnabled ? latestHistoryRpDateTime(messages) : undefined,
                rpDateTimeFormat,
                rpWeekdayLanguage,
                complete: helperConnectionId
                  ? async (label, prompt) => (await nodeLlm.complete({ connectionId: helperConnectionId, nodeId: 'laptop', label, prompt, fastTask: true })).text
                  : undefined,
                writeWebPage: laptopBrowserConnectionId
                  ? async (prompt) => (await nodeLlm.complete({ connectionId: laptopBrowserConnectionId, nodeId: 'laptop-browser', label: 'Laptop browser page', prompt })).text
                  : undefined,
                galleryImages: phoneGalleryImages,
                rpEvents: upcomingEvents,
                onAddRpEvent: eventManagerAvailable ? addEvent : undefined,
                onCancelRpEvent: eventManagerAvailable ? cancelEvent : undefined,
              }}
            />
          ) : (
            <EventsPanel
              key={panelSessionRevision}
              upcomingEvents={upcomingEvents}
              selectedEvent={selectedEvent}
              highlightedEventIds={highlightedEventIds}
              eventManagerAvailable={eventManagerAvailable}
              runDisabled={
                isRunning ||
                !eventManagerAvailable ||
                characterStorybookNodes.length === 0 ||
                !selectedEvent
              }
              isRunning={isRunning}
              rpDateTimeFormat={rpDateTimeFormat}
              rpWeekdayLanguage={rpWeekdayLanguage}
              onSelectEvent={setSelectedEventId}
              onCancelEvent={cancelEvent}
              onRunEvent={runSelectedEvent}
            />
          )}
          </div>
          </aside>
          </ErrorBoundary>
          {bigScreenMode && (
            <div
              className="panel-resizer big-screen-resizer-end"
              role="separator"
              aria-label="Resize chat panel"
              aria-orientation="vertical"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                setIsResizing(true);
              }}
            />
          )}
          <UiRenderMark name="chatPanel.end" />
        </div>
        {bigScreenMode && isMobile && (
          <>
            {mobileDockMoreOpen && (
              <>
                <div
                  className="mobile-dock-more-backdrop"
                  aria-hidden="true"
                  onClick={() => setMobileDockMoreOpen(false)}
                />
                <div className="mobile-dock-more-sheet" role="menu" aria-label="More actions">
                  <div className="mobile-dock-more-header">
                    <button
                      type="button"
                      className="mobile-dock-more-player"
                      aria-expanded={mobileCharacterPickerOpen}
                      aria-label={`Playing as ${bigScreenPlayerName}. Choose another character.`}
                      onClick={() => setMobileCharacterPickerOpen((open) => !open)}
                    >
                      <CharacterAvatar
                        className="mobile-dock-more-avatar"
                        name={bigScreenPlayerName}
                        fallback={bigScreenPlayerName.trim().slice(0, 1).toUpperCase() || '?'}
                        profileImageDataUrl={narratorSelected ? undefined : characterPortraitUrl(selectedCharacter)}
                        ringColor={
                          (!narratorSelected && selectedCharacter && characterColors.get(selectedCharacter.name)) || '#cbd5e1'
                        }
                      />
                      <span className="mobile-dock-more-player-text">
                        <strong>{bigScreenPlayerName}</strong>
                        <small>
                          {mobileCharacterPickerOpen
                            ? 'Choose a character'
                            : `Turn ${currentSessionTurn?.number ?? 0}`}
                        </small>
                      </span>
                      <span className="mobile-dock-more-player-caret" aria-hidden="true">
                        {mobileCharacterPickerOpen ? '▴' : '▾'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="mobile-dock-more-close"
                      aria-label="Close more actions"
                      onClick={() => setMobileDockMoreOpen(false)}
                    >
                      ×
                    </button>
                  </div>
                  {mobileCharacterPickerOpen ? (
                  <div className="mobile-dock-more-characters" role="menu" aria-label="Play as">
                    {[{ id: narratorCharacterId, name: narratorSpeakerName }, ...playerCharacters].map((character) => {
                      const color = character.id === narratorCharacterId
                        ? undefined
                        : characterColors.get(character.name);
                      const active = character.id === narratorCharacterId
                        ? narratorSelected
                        : !narratorSelected && selectedCharacter?.id === character.id;
                      return (
                        <button
                          key={character.id}
                          type="button"
                          role="menuitem"
                          className={`mobile-dock-more-item${active ? ' active' : ''}`}
                          aria-pressed={active}
                          onClick={() => {
                            setMobileDockMoreOpen(false);
                            selectChatCharacter(character.id);
                          }}
                        >
                          <CharacterName color={color}>{character.name}</CharacterName>
                        </button>
                      );
                    })}
                  </div>
                  ) : (
                  <div className="mobile-dock-more-grid">
                    {eventManagerAvailable && (
                      <button
                        type="button"
                        role="menuitem"
                        className={`mobile-dock-more-item${chatPanelView === 'events' ? ' active' : ''}`}
                        aria-label="Events"
                        onClick={() => {
                          setMobileDockMoreOpen(false);
                          selectChatPanelView('events');
                        }}
                      >
                        <EventsIcon />
                        <span>Events</span>
                        {unreadEventCount > 0 && <span className="tab-badge">{unreadEventCount}</span>}
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="mobile-dock-more-item"
                      aria-label="Inventory"
                      onClick={() => {
                        setMobileDockMoreOpen(false);
                        openInventoryForViewedCharacter('inventory');
                      }}
                    >
                      <InventoryIcon />
                      <span>Inventory</span>
                      {viewedCharacterDevices.items.length > 0 && (
                        <span className="tab-badge">{viewedCharacterDevices.items.length}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="mobile-dock-more-item"
                      aria-label="Physical Wallet"
                      onClick={() => {
                        setMobileDockMoreOpen(false);
                        openInventoryForViewedCharacter('wallet');
                      }}
                    >
                      <WalletIcon />
                      <span>Wallet</span>
                      {viewedCharacterDevices.wallet.possession === 'lost' && (
                        <span className="tab-badge" style={{ background: '#ef4444' }}>!</span>
                      )}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`mobile-dock-more-item${isRunning ? ' running' : ''}`}
                      onClick={() => {
                        setMobileDockMoreOpen(false);
                        cancelRunOrUndoLastTurn();
                      }}
                      disabled={undoTurnDisabled}
                      aria-label={undoTurnTitle}
                    >
                      {isRunning ? <CancelRunIcon /> : <UndoTurnIcon />}
                      <span>{isRunning ? 'Cancel' : 'Undo Turn'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="mobile-dock-more-item"
                      onClick={() => {
                        setMobileDockMoreOpen(false);
                        regenerateLastOutput();
                      }}
                      disabled={!isRunning && !currentSessionTurn}
                      aria-label={isRunning ? 'Cancel and restart the running RP output' : 'Regenerate the last RP output'}
                    >
                      <RegenerateIcon />
                      <span>Regenerate</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="mobile-dock-more-item"
                      onClick={() => {
                        setMobileDockMoreOpen(false);
                        switchActivePlayer();
                      }}
                      disabled={switchPlayerDisabled}
                      aria-label="Switch player"
                    >
                      <SwitchPlayerIcon />
                      <span>Switch Player</span>
                    </button>
                  </div>
                  )}
                </div>
              </>
            )}
            <nav className="big-screen-rail mobile-single-row" aria-label="Chat views and turn actions">
              <button
                className={`big-screen-rail-button${chatPanelView === 'chat' ? ' active' : ''}`}
                type="button"
                role="tab"
                aria-selected={chatPanelView === 'chat'}
                aria-label="RP Chat"
                title="RP Chat"
                onClick={() => {
                  setMobileDockMoreOpen(false);
                  selectChatPanelView('chat');
                }}
              >
                <span className="big-screen-rail-label">RP</span>
                {unreadChatCount > 0 && <span className="tab-badge">{unreadChatCount}</span>}
              </button>
              {phoneAvailable && (
                <PhoneTab
                  className="big-screen-rail-button"
                  title="Phone (double-tap to switch notification owner)"
                  active={chatPanelView === 'phone'}
                  notificationCount={unreadPhoneNotificationCount}
                  viewedPhoneHasNotifications={viewedPhoneHasNotifications}
                  settingsLoadComplete={settingsLoadComplete}
                  switchHintSeen={phoneNotificationSwitchHintSeen}
                  onSelect={() => {
                    setMobileDockMoreOpen(false);
                    selectPhonePanelView();
                  }}
                  onCycleNotificationOwner={cyclePhoneNotificationOwner}
                  onSwitchHintSeen={() => setPhoneNotificationSwitchHintSeen(true)}
                >
                  <PhoneIcon />
                </PhoneTab>
              )}
              {laptopAvailable && viewedHasLaptop && (
                <button
                  className={`big-screen-rail-button${chatPanelView === 'laptop' ? ' active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={chatPanelView === 'laptop'}
                  aria-label="Laptop"
                  title="Laptop"
                  onClick={() => {
                    setMobileDockMoreOpen(false);
                    selectLaptopPanelView();
                  }}
                >
                  <LaptopIcon />
                </button>
              )}
              <button
                className="big-screen-rail-button primary"
                type="button"
                onClick={() => {
                  setMobileDockMoreOpen(false);
                  triggerAutoTurn();
                }}
                disabled={autoTurnDisabled}
                title={autoTurnTitle || autoTurnLabel}
                aria-label={autoTurnLabel}
              >
                {chatPanelView === 'events' ? <RunEventIcon /> : <AutoTurnIcon />}
              </button>
              <button
                className={`big-screen-rail-button${mobileDockMoreOpen || chatPanelView === 'events' ? ' active' : ''}`}
                type="button"
                aria-label="More actions"
                aria-haspopup="menu"
                aria-expanded={mobileDockMoreOpen}
                title="More actions (Events, Inventory, Wallet, Undo, Regenerate, Switch Player)"
                onClick={() => {
                  // The sheet always opens on the actions, never on a stale picker.
                  setMobileCharacterPickerOpen(false);
                  setMobileDockMoreOpen((open) => !open);
                }}
              >
                <svg className="big-screen-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="5" cy="12" r="2.2" />
                  <circle cx="12" cy="12" r="2.2" />
                  <circle cx="19" cy="12" r="2.2" />
                </svg>
                {(unreadEventCount > 0 || viewedCharacterDevices.wallet.possession === 'lost') && (
                  <span
                    className="tab-badge"
                    style={viewedCharacterDevices.wallet.possession === 'lost' && unreadEventCount === 0 ? { background: '#ef4444' } : undefined}
                  >
                    {unreadEventCount > 0 ? unreadEventCount : '!'}
                  </span>
                )}
              </button>
            </nav>
          </>
        )}
        {bigScreenMode && !isMobile && (
          <nav className="big-screen-rail" aria-label="Chat views and turn actions">
            <div className="big-screen-rail-group" role="tablist" aria-label="Chat views">
              <button
                className={`big-screen-rail-button${chatPanelView === 'chat' ? ' active' : ''}`}
                type="button"
                role="tab"
                aria-selected={chatPanelView === 'chat'}
                aria-label="RP Chat"
                title={phoneAvailable ? 'RP Chat (switch with Tab)' : 'RP Chat'}
                onClick={() => selectChatPanelView('chat')}
              >
                <span className="big-screen-rail-label">RP</span>
                {unreadChatCount > 0 && <span className="tab-badge">{unreadChatCount}</span>}
              </button>
              {phoneAvailable && (
                <PhoneTab
                  className="big-screen-rail-button"
                  title="Phone (switch with Tab, double-click or hold Tab to switch notification owner)"
                  active={chatPanelView === 'phone'}
                  notificationCount={unreadPhoneNotificationCount}
                  viewedPhoneHasNotifications={viewedPhoneHasNotifications}
                  settingsLoadComplete={settingsLoadComplete}
                  switchHintSeen={phoneNotificationSwitchHintSeen}
                  onSelect={selectPhonePanelView}
                  onCycleNotificationOwner={cyclePhoneNotificationOwner}
                  onSwitchHintSeen={() => setPhoneNotificationSwitchHintSeen(true)}
                >
                  <PhoneIcon />
                </PhoneTab>
              )}
              {laptopAvailable && viewedHasLaptop && (
                <button
                  className={`big-screen-rail-button${chatPanelView === 'laptop' ? ' active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={chatPanelView === 'laptop'}
                  aria-label="Laptop"
                  title="Laptop (availability follows the story)"
                  onClick={() => selectLaptopPanelView()}
                >
                  <LaptopIcon />
                </button>
              )}
              {eventManagerAvailable && (
                <button
                  className={`big-screen-rail-button${chatPanelView === 'events' ? ' active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={chatPanelView === 'events'}
                  aria-label="Events"
                  title="Events"
                  onClick={() => selectChatPanelView('events')}
                >
                  <EventsIcon />
                  {unreadEventCount > 0 && <span className="tab-badge">{unreadEventCount}</span>}
                </button>
              )}
            </div>
            <div className="big-screen-rail-group" aria-label="Inventory and physical wallet">
              <button
                className="big-screen-rail-button"
                type="button"
                role="tab"
                aria-label="Physical Wallet"
                title={`Physical Wallet (${viewedCharacterDevices.wallet.possession === 'lost' ? 'LOST' : 'in possession'})`}
                onClick={() => openInventoryForViewedCharacter('wallet')}
              >
                <WalletIcon />
                {viewedCharacterDevices.wallet.possession === 'lost' && (
                  <span className="tab-badge" style={{ background: '#ef4444' }} title="Wallet is lost!">!</span>
                )}
              </button>
              <button
                className="big-screen-rail-button"
                type="button"
                role="tab"
                aria-label="Inventory"
                title={`Inventory (${viewedCharacterDevices.items.length} item(s) carried/stored)`}
                onClick={() => openInventoryForViewedCharacter('inventory')}
              >
                <InventoryIcon />
                {viewedCharacterDevices.items.length > 0 && (
                  <span className="tab-badge">{viewedCharacterDevices.items.length}</span>
                )}
              </button>
            </div>
            <div className="big-screen-rail-group" aria-label="Turn actions">
              <button
                className={`big-screen-rail-button${isRunning ? ' running' : ''}`}
                type="button"
                onClick={cancelRunOrUndoLastTurn}
                disabled={undoTurnDisabled}
                title={undoTurnTitle}
                aria-label={undoTurnTitle}
              >
                {isRunning ? <CancelRunIcon /> : <UndoTurnIcon />}
              </button>
              <button
                className="big-screen-rail-button"
                type="button"
                onClick={regenerateLastOutput}
                disabled={!isRunning && !currentSessionTurn}
                title={isRunning ? 'Cancel and restart the running RP output' : 'Regenerate the last RP output'}
                aria-label={isRunning ? 'Cancel and restart the running RP output' : 'Regenerate the last RP output'}
              >
                <RegenerateIcon />
              </button>
              <span className="big-screen-turn" title="Current turn">
                <small>Turn</small>
                {currentSessionTurn?.number ?? 0}
              </span>
            </div>
            <div className="big-screen-rail-group" aria-label="Active player">
              <button
                className="big-screen-rail-button primary"
                type="button"
                onClick={triggerAutoTurn}
                disabled={autoTurnDisabled}
                title={autoTurnTitle || autoTurnLabel}
                aria-label={autoTurnLabel}
              >
                {chatPanelView === 'events' ? <RunEventIcon /> : <AutoTurnIcon />}
              </button>
              <button
                className="big-screen-rail-button"
                type="button"
                onClick={switchActivePlayer}
                disabled={switchPlayerDisabled}
                title={switchPlayerTitle || 'Switch player'}
                aria-label="Switch player"
              >
                <SwitchPlayerIcon />
              </button>
              <span
                className="big-screen-rail-player"
                role="img"
                title={`Playing as ${bigScreenPlayerName}`}
                aria-label={`Playing as ${bigScreenPlayerName}`}
              >
                <CharacterAvatar
                  className="big-screen-rail-avatar"
                  name={bigScreenPlayerName}
                  fallback={bigScreenPlayerName.trim().slice(0, 1).toUpperCase() || '?'}
                  profileImageDataUrl={narratorSelected ? undefined : characterPortraitUrl(selectedCharacter)}
                  ringColor={
                    (!narratorSelected && selectedCharacter && characterColors.get(selectedCharacter.name)) || '#cbd5e1'
                  }
                />
              </span>
            </div>
          </nav>
        )}
      </main>

      {outputFormatHelpKind && (
        <OutputFormatHelpDialog
          kind={outputFormatHelpKind}
          onClose={() => setOutputFormatHelpKind(null)}
        />
      )}


      {storybookCreatorNode && storybookCreatorNode.data.nodeType === 'rp-storybook' && (
        <StorybookCreatorDialog
          referenceCharacters={npcParticipants.registry().characters.map((entry) => entry.character)}
          node={storybookCreatorNode}
          identityLocked={messages.length > 0}
          onClearChat={clearStorybookCreatorChat}
          onRetry={retryStorybookCreatorMessage}
          messages={storybookCreatorMessages}
          isSubmitting={storybookCreatorSubmitting}
          connections={connections}
          providerHealthById={providerHealthById}
          onSubmit={(message, referenceIds) => submitStorybookCreatorMessage(message, message, referenceIds)}
          onLoad={async () => {
            await openStorybookPicker();
            return true;
          }}
          onSaveStorybook={() => requestSaveStorybook(false)}
          promptTextCustomPresets={promptTextCustomPresets}
          setPromptTextCustomPresets={setPromptTextCustomPresets}
          usedImageIds={usedStorybookImageIds}
          imageCaptionChangesById={phoneImageCaptionChangesById}
          onUpdateStorybook={(storybook: RpStorybook, status?: string) =>
            updateStorybook(storybookCreatorNode.id, storybook, status)
          }
          onChangeImageCaptionUpdate={changeImageCaptionUpdate}
          onUpdateFormattedTextSettings={(settings) => {
            updateRuntimeNode(storybookCreatorNode.id, {
              storybookFormattedTextSettings: settings,
            });
          }}
          onDescribeCharacterImage={(characterContext, image, prompt) =>
            describeStorybookCharacterImage(storybookCreatorNode, characterContext, image, prompt)
          }
          onLoadCharacterComfyLoras={loadCharacterComfyLoras}
          onGenerateCharacterComfyPreview={generateCharacterComfyPreview}
          onGenerateCharacterVoicePreview={generateCharacterVoicePreview}
          onUnloadCharacterComfyModels={unloadCharacterComfyModels}
          onImportOpeningHistory={() => importCurrentSessionAsOpeningHistory(storybookCreatorNode.id)}
          onClearOpeningHistory={() => clearStorybookOpeningHistory(storybookCreatorNode.id)}
          onResetStorybook={() => resetStorybook(storybookCreatorNode.id)}
          onImportSillyTavernStory={importSillyTavernStory}
          onImportSillyTavernCharacter={() => importSillyTavernCharacter(storybookCreatorNode.id)}
          onImportCharacterCard={() => importCharacterCard(storybookCreatorNode.id)}
          onExportCharacter={(characterId) => exportStorybookCharacter(storybookCreatorNode.id, characterId)}
          onDeleteCharacter={(characterId) => setCharacterRemoval({ nodeId: storybookCreatorNode.id, characterId })}
          imageGeneration={{
            connections,
            providerHealthById,
            estimatedTokenBytesPerToken: activeTokenEstimateBytesPerToken,
            modelStateById: imageAssistantModelStateById,
            onSetLlmModelLoaded: setImageAssistantLlmModelLoaded,
            onUnloadComfyModel: unloadImageAssistantComfyModel,
            onRefreshModelState: (providerId) => void refreshImageAssistantModelState(providerId),
            onSubmitAssistantMessage: submitImageAssistantMessage,
            onGenerateImages: generateImageAssistantImages,
            availableComfyModels,
            onLoadComfyModels: (connection) => void loadComfyModelLists(connection, { showStatus: false }),
          }}
          pendingConversion={
            pendingStorybookConversion?.nodeId === storybookCreatorNode.id
              ? pendingStorybookConversion
              : null
          }
          onApplyConversion={applyPendingStorybookConversion}
          onCancelConversion={cancelPendingStorybookConversion}
          onBeginConversionReview={beginPendingStorybookReview}
          onImproveConversion={improvePendingStorybookConversion}
          onClose={() => setStorybookCreatorNodeId(null)}
        />
      )}

      {storybookEditorNode && storybookEditorNode.data.nodeType === 'rp-storybook-editor' && (
        <StorybookEditorDialog
          referenceCharacters={npcParticipants.registry().characters.map((entry) => entry.character)}
          node={storybookEditorNode}
          identityLocked={messages.length > 0}
          onRemoveCharacter={(characterId) => setCharacterRemoval({ nodeId: storybookEditorNode.id, characterId })}
          onExportCharacter={(characterId) => exportStorybookCharacter(storybookEditorNode.id, characterId)}
          onImportCharacter={() => importCharacterCard(storybookEditorNode.id)}
          onCommit={(storybook, status) =>
            commitStorybookToNode(storybookEditorNode.id, storybook, { storybookStatus: status })
          }
          onClose={() => setStorybookEditorNodeId(null)}
        />
      )}

      {customNodeAssistantNode && customNodeAssistantNode.data.nodeType === 'custom' && (
        <CustomNodeAssistantDialog
          providerHealthById={providerHealthById}
          node={customNodeAssistantNode}
          connections={connections}
          defaultConnectionId={assistantConnectionId}
          messages={customNodeAssistant.messages}
          diagnostics={customNodeAssistant.diagnostics}
          onSubmit={customNodeAssistant.submitMessage}
          onStructureCheck={() => customNodeAssistant.checkStructure(customNodeAssistantNode.id)}
          onSecurityCheck={(connectionId) =>
            customNodeAssistant.checkSecurity(customNodeAssistantNode.id, connectionId)
          }
          onApplyDefinitionText={(text) =>
            customNodeAssistant.applyDefinitionText(customNodeAssistantNode.id, text)
          }
          onToggleDiagnostic={(diagnosticId) =>
            customNodeAssistant.toggleDiagnostic(customNodeAssistantNode.id, diagnosticId)
          }
          onDismissDiagnostic={(diagnosticId) =>
            customNodeAssistant.dismissDiagnostic(customNodeAssistantNode.id, diagnosticId)
          }
          onClearChat={() => customNodeAssistant.clearChat(customNodeAssistantNode.id)}
          onReset={() => customNodeAssistant.resetDefinition(customNodeAssistantNode.id)}
          onClose={customNodeAssistant.close}
        />
      )}

      {nodeAssistantNode && (
        <AssistantDialog
          key={nodeAssistantNode.id}
          mode="node"
          node={nodeAssistantNode}
          debugSnapshotSections={assistantDebugSnapshotSections}
          connections={connections}
          providerHealthById={providerHealthById}
          defaultConnectionId={defaultConnectionId}
          preferredConnectionId={assistantConnectionId}
          onPreferredConnectionChange={(connectionId) => assignModelSlot(assistantsModelSlotKey, connectionId)}
          resolveConnection={resolveConnection}
          messages={nodeAssistantMessages}
          setMessages={setNodeAssistantMessages}
          systemLog={systemLog}
          estimatedTokenBytesPerToken={activeTokenEstimateBytesPerToken}
          onClose={() => setNodeAssistantNodeId(null)}
        />
      )}

      {workflowAssistantOpen && !nodeAssistantNode && (
        <AssistantDialog
          key="workflow"
          mode="workflow"
          workflowNodes={nodeViewNodes}
          workflowSnapshotJson={workflowAssistantSnapshotJson}
          debugSnapshotSections={assistantDebugSnapshotSections}
          connections={connections}
          providerHealthById={providerHealthById}
          defaultConnectionId={defaultConnectionId}
          preferredConnectionId={assistantConnectionId}
          onPreferredConnectionChange={(connectionId) => assignModelSlot(assistantsModelSlotKey, connectionId)}
          resolveConnection={resolveConnection}
          messages={workflowAssistantMessages}
          setMessages={setWorkflowAssistantMessages}
          systemLog={systemLog}
          estimatedTokenBytesPerToken={activeTokenEstimateBytesPerToken}
          onClose={() => setWorkflowAssistantOpen(false)}
        />
      )}

      {/* Rendered before the studio dialogs so Providers opens above it. */}
      {showBenchmarks && (
        <BenchmarkDialog
          connections={connections}
          providerHealthById={providerHealthById}
          nodeLlm={nodeLlm}
          estimatedTokenBytesPerToken={activeTokenEstimateBytesPerToken}
          onOpenProviders={openConnectionManager}
          onClose={() => setShowBenchmarks(false)}
        />
      )}
      <StudioDialogs
        textEffects={textEffects}
        onTextEffectsChange={setTextEffects}
        appCharacters={npcParticipants.characters()}
        textDialogNode={textDialogNode}
        nodes={nodeViewNodes}
        textDialogView={textDialogView}
        onCloseText={() => {
          setTextDialogNodeId(null);
          setTextDialogView('text');
        }}
        onSelectTextDialog={(view, nodeId) => {
          setTextDialogView(view);
          setTextDialogNodeId(nodeId);
        }}
        lorebookEditorActions={lorebookEditorActions}
        storyMemoryActions={storyMemoryActions}
        characterMemoryActions={characterMemoryActions}
        jsonDialogNode={jsonDialogNode}
        onCloseJson={() => setJsonDialogNodeId(null)}
        showOptions={showOptions}
        englishProcessingEnabled={englishProcessingEnabled}
        inputTranslationOnlyEnabled={inputTranslationOnlyEnabled}
        displayLanguage={displayLanguage}
        tokenEstimateBytesPerToken={tokenEstimateBytesPerToken}
        autoCalibrateTokenEstimate={autoCalibrateTokenEstimate}
        activeTokenEstimateBytesPerToken={activeTokenEstimateBytesPerToken}
        settingsValueDefinitions={settingsValueDefinitions}
        settingsValues={resolvedWorkflowSettingsValues}
        chatTextBrightness={chatTextBrightness}
        chatColorIntensity={chatColorIntensity}
        chatMessageAvatarSize={chatMessageAvatarSize}
        chatMessageAvatarsEnabled={chatMessageAvatarsEnabled}
        chatTextSize={chatTextSize}
        phoneChatTextSize={phoneChatTextSize}
        smoothChatAutoScrollEnabled={smoothChatAutoScrollEnabled}
        smoothChatAutoScrollMinSpeed={smoothChatAutoScrollMinSpeed}
        thoughtTextStyle={thoughtTextStyle}
        rpDateTimeFormat={rpDateTimeFormat}
        rpWeekdayLanguage={rpWeekdayLanguage}
        glassDesignEnabled={glassDesignEnabled}
        glassDesignOpacity={glassDesignOpacity}
        nodeTextSize={nodeTextSize}
        retryFormatErrorsEnabled={retryFormatErrorsEnabled}
        uiScale={appliedUiScale}
        minUiScale={minimumAllowedUiScale}
        maxUiScale={allowedUiScale}
        onCloseOptions={() => setShowOptions(false)}
        onOpenBenchmarks={() => {
          setShowOptions(false);
          setShowBenchmarks(true);
        }}
        accountActivationDisabled={isRunning}
        defaultCharacterExportDestination={defaultCharacterExportDestination}
        onDefaultCharacterExportDestinationChange={setDefaultCharacterExportDestination}
        onEnglishProcessingChange={changeEnglishProcessing}
        onInputTranslationOnlyChange={changeInputTranslationOnly}
        onDisplayLanguageChange={setDisplayLanguage}
        onTokenEstimateBytesPerTokenChange={changeTokenEstimateBytesPerToken}
        onAutoCalibrateTokenEstimateChange={changeAutoCalibrateTokenEstimate}
        onSettingsValueAdd={addWorkflowSettingsValue}
        onSettingsValueChange={changeWorkflowSettingsValue}
        onSettingsValueRename={renameWorkflowSettingsValue}
        onSettingsValueRemove={removeWorkflowSettingsValue}
        onChatTextBrightnessChange={setChatTextBrightness}
        onChatColorIntensityChange={setChatColorIntensity}
        onChatMessageAvatarSizeChange={setChatMessageAvatarSize}
        appMessageAvatarsEnabled={appMessageAvatarsEnabled}
        onAppMessageAvatarsEnabledChange={setAppMessageAvatarsEnabled}
        onChatMessageAvatarsEnabledChange={setChatMessageAvatarsEnabled}
        onChatTextSizeChange={setChatTextSize}
        onPhoneChatTextSizeChange={setPhoneChatTextSize}
        onSmoothChatAutoScrollEnabledChange={setSmoothChatAutoScrollEnabled}
        onSmoothChatAutoScrollMinSpeedChange={setSmoothChatAutoScrollMinSpeed}
        onThoughtTextStyleChange={setThoughtTextStyle}
        onRpDateTimeFormatChange={setRpDateTimeFormat}
        onRpWeekdayLanguageChange={setRpWeekdayLanguage}
        onGlassDesignEnabledChange={setGlassDesignEnabled}
        onGlassDesignOpacityChange={setGlassDesignOpacity}
        onNodeTextSizeChange={setNodeTextSize}
        onUiScaleChange={changeUiScale}
        onRetryFormatErrorsChange={setRetryFormatErrorsEnabled}
        autoInventoryEnabled={autoInventoryEnabled}
        onAutoInventoryEnabledChange={setAutoInventoryEnabled}
        autoNpcCaptureEnabled={autoNpcCaptureEnabled}
        onAutoNpcCaptureEnabledChange={setAutoNpcCaptureEnabled}
        autoWhatsUpContactsEnabled={autoWhatsUpContactsEnabled}
        onAutoWhatsUpContactsEnabledChange={setAutoWhatsUpContactsEnabled}
        showFiles={showFiles}
        showStorybookPicker={showStorybookPicker}
        savedFiles={savedFiles}
        selectedFile={selectedFile}
        workflowName={workflowNameDraft}
        storybookName={storybookNameDraft}
        characterName={characterNameDraft}
        workflowFormatVersion={currentWorkflowFormatVersion}
        rpSaveFormatVersion={currentSessionFormatVersion}
        storybookFormatVersion={currentStorybookFormatVersion}
        workflowOverwritePending={workflowOverwritePending}
        fileStorageStatus={fileStorageStatus}
        onCloseFiles={() => {
          returnToFilesAfterSaveRef.current = false;
          setShowFiles(false);
          setWorkflowOverwritePending(false);
          setSessionOverwritePending(false);
          setSessionPasswordAction(null);
          setSessionPassword('');
          setPendingSessionFilePath(null);
          setPendingStorybookLoad(null);
        }}
        onCloseStorybookPicker={() => {
          setShowStorybookPicker(false);
          setSelectedFile(null);
          setFileStorageStatus('');
        }}
        showStartDialog={showStartDialog}
        startSelectionLoading={startSelectionLoading}
        startWorkflowFileName={startWorkflowFileName}
        startTargetFileName={startTargetFileName}
        onCloseStartDialog={() => {
          closeStartDialog();
          setFileStorageStatus('');
        }}
        onSelectStartWorkflow={(file) => {
          setStartWorkflowFileName(file.fileName);
          setFileStorageStatus('');
        }}
        onSelectStartTarget={(file) => {
          setStartTargetFileName(file.fileName);
          setFileStorageStatus('');
        }}
        onOpenStartSelection={(file) => void openStartSelection(file)}
        onOpenStartDialogFromFiles={() => void openStartDialog()}
        onOpenFilesFromStartDialog={() => {
          closeStartDialog();
          void openFiles();
        }}
        onRequestOpenStorybookFile={() => {
          const storybookNode = nodesRef.current.find(
            (node) => node.data.nodeType === 'rp-storybook',
          );
          if (!storybookNode) {
            setFileStorageStatus('No RP Storybook V3 node is available.');
            return;
          }
          void loadStorybookFile(storybookNode.id).then((loaded) => {
            if (loaded) {
              setShowStorybookPicker(false);
            }
          });
        }}
        onSelectFile={(file) => {
          setSelectedFile(file.fileName);
          if (file.type === 'workflow') {
            setWorkflowNameDraft(file.name);
          } else if (file.type === 'session') {
            setSessionName(file.name);
          } else if (file.type === 'storybook') {
            setStorybookNameDraft(file.name);
          } else if (file.type === 'character-card') {
            setCharacterNameDraft(file.name);
          }
          setWorkflowOverwritePending(false);
          setSessionOverwritePending(false);
          setFileStorageStatus(
            file.compatible
              ? file.type === 'workflow'
                ? `Workflow File Format ${file.workflowFormatVersion} is compatible.`
                : file.type === 'session'
                  ? `RP Save Format v${file.formatVersion} is compatible.`
                  : file.type === 'storybook'
                    ? `Storybook Format ${file.formatVersion} is compatible.`
                  : file.type === 'character-card'
                    ? `Character Card Format ${file.formatVersion} is compatible.`
                    : 'This is not a supported RPGraph file.'
              : file.type === 'workflow'
                ? incompatibleWorkflowStatus(file)
                : file.type === 'session'
                  ? incompatibleSessionStatus(file)
                  : file.type === 'storybook'
                    ? incompatibleStorybookStatus(file)
                  : file.type === 'character-card'
                    ? incompatibleCharacterCardStatus(file)
                    : 'This is not a supported RPGraph file.',
          );
        }}
        onOpenFile={(file) => void openStoredFile(file)}
        onDeleteFile={(file) => void deleteStoredFile(file)}
        onRequestOpenFile={() => void requestOpenFile()}
        onRestoreDefaultFiles={() => void restoreDefaultFiles()}
        onRequestExportWorkflow={() => requestExportWorkflow(true)}
        onRequestSaveStorybook={() => requestSaveStorybook(true)}
        onWorkflowNameChange={(name) => {
          setWorkflowNameDraft(name);
          setWorkflowOverwritePending(false);
        }}
        onStorybookNameChange={(name) => {
          setStorybookNameDraft(name);
          setSessionOverwritePending(false);
        }}
        onCharacterNameChange={(name) => {
          setCharacterNameDraft(name);
          setSessionOverwritePending(false);
        }}
        onRequestSaveSession={() => requestSaveSession(true)}
        sessionPasswordAction={sessionPasswordAction}
        sessionOverwritePending={sessionOverwritePending}
        sessionName={sessionName}
        sessionPassword={sessionPassword}
        fileProtection={fileProtection}
        encryptionRequired={encryptionRequired}
        workflowSaveScope={workflowSaveScope}
        chooseSaveLocation={chooseSaveLocation}
        characterSaveLocation={characterSaveLocation}
        includeCharacterReceivedImages={includeCharacterReceivedImages}
        onIncludeCharacterReceivedImagesChange={setIncludeCharacterReceivedImages}
        includeCharacterOwnPosts={includeCharacterOwnPosts}
        onCloseSessionPassword={() => {
          if (showStartDialog) cancelStartSelection();
          if (sessionPasswordAction === 'load-character') {
            cancelCharacterCardUnlock();
          }
          setShowFiles(
            showStorybookPicker || showStartDialog
              ? false
              : sessionPasswordAction === 'save-workflow' ||
              sessionPasswordAction === 'save-session' ||
              sessionPasswordAction === 'save-storybook' ||
              sessionPasswordAction === 'save-character'
              ? returnToFilesAfterSaveRef.current
              : sessionPasswordAction === 'load-storybook'
                ? false
              : sessionPasswordAction === 'load-character'
                ? false
              : true,
          );
          returnToFilesAfterSaveRef.current = false;
          setSessionPasswordAction(null);
          setSessionOverwritePending(false);
          setSessionPassword('');
          setChooseSaveLocation(false);
          setPendingSessionFilePath(null);
          setPendingStorybookLoad(null);
        }}
        onSessionNameChange={(name) => {
          setSessionName(name);
          setSessionOverwritePending(false);
        }}
        onSessionPasswordChange={setSessionPassword}
        onFileProtectionChange={(protection) => {
          setFileProtection(protection);
          setSessionPassword('');
        }}
        onWorkflowSaveScopeChange={setWorkflowSaveScope}
        onChooseSaveLocationChange={(enabled) => {
          setChooseSaveLocation(enabled);
          if (enabled) {
            setWorkflowOverwritePending(false);
            setSessionOverwritePending(false);
          }
        }}
        onCharacterSaveLocationChange={(location) => {
          setCharacterSaveLocation(location);
          setSessionOverwritePending(false);
        }}
        onIncludeCharacterOwnPostsChange={setIncludeCharacterOwnPosts}
        onSubmitSessionPassword={() =>
          void (
            sessionPasswordAction === 'save-workflow'
              ? saveNamedWorkflow()
              : sessionPasswordAction === 'save-session'
                ? saveSession()
                : sessionPasswordAction === 'save-storybook'
                  ? saveStorybook()
                : sessionPasswordAction === 'save-character'
                  ? saveCharacter()
                : sessionPasswordAction === 'open-file'
                  ? pendingSessionFilePath
                    ? unlockOpenFilePath(pendingSessionFilePath)
                  : requestOpenFile()
              : sessionPasswordAction === 'load-storybook'
                ? unlockStorybookFile()
              : sessionPasswordAction === 'load-character'
                ? unlockCharacterCard()
                : unlockStoredFile()
          )
        }
        showCharacterFiles={showCharacterFiles}
        characterImportChoices={characterImportChoices}
        selectedCharacterImportKey={selectedCharacterImportKey}
        characterFileStatus={characterFileStatus}
        onCloseCharacterFiles={closeCharacterFiles}
        onSelectCharacterImport={(choice) => setSelectedCharacterImportKey(choice?.key ?? null)}
        onImportCharacterChoice={(choice) => void importSelectedCharacterCard(choice)}
        onOpenExternalCharacterFile={() => void openExternalCharacterCard()}
        showConnections={showConnections}
        connections={connections}
        editingConnection={editingConnection}
        connectionDraftPending={connectionDraftPending}
        editingConnectionCapabilities={editingConnectionCapabilities}
        editingConnectionArchitecture={editingConnectionArchitecture}
        editingConnectionReasoning={editingConnectionReasoning}
        editingConnectionSupportedVoices={editingConnectionSupportedVoices}
        editingConnectionSupportedParameters={editingConnectionSupportedParameters}
        providerHealthById={providerHealthById}
        availableConnectionModels={availableConnectionModels}
        chatgptModelsByProfileId={chatgptModelsByProfileId}
        onSelectChatGPTProfile={selectChatGPTProfile}
        onRefreshChatGPTConnections={refreshChatGPTConnections}
        availableComfyModels={availableComfyModels}
        comfyWorkflowInspection={comfyWorkflowInspection}
        comfyWorkflowRepairStatus={comfyWorkflowRepairStatus}
        comfyWorkflowRepairReady={comfyWorkflowRepairReady}
        comfyWorkflowRepairInspection={comfyWorkflowRepairInspection}
        connectionStatus={connectionStatus}
        onCloseConnections={closeConnectionManager}
        onSelectConnection={selectConnection}
        onNewConnection={newConnection}
        onApplyProviderPreset={applyProviderPreset}
        onApplyComfyConnectionRole={applyComfyConnectionRole}
        onEditConnection={editConnection}
        onRefreshConnectionModels={() => void loadConnectionModels(false)}
        onDeleteConnection={deleteConnection}
        onCheckConnectionModels={() => void checkConnectionModels()}
        onConnectComfyProvider={() => {
          const connection = connectionFromEditingConnection();
          if (isComfyVoiceConnection(connection)) {
            void checkProviderConnection(connection, { showStatus: true });
          } else {
            void loadComfyModelLists(connection);
          }
        }}
        onSelectBundledComfyWorkflow={selectBundledComfyWorkflow}
        onConfirmComfyWorkflowSetup={confirmComfyWorkflowSetup}
        onRepairComfyWorkflow={(llmConnectionId) => void repairComfyWorkflow(llmConnectionId)}
        onApplyComfyWorkflowRepair={() => void applyComfyWorkflowRepair()}
        onGenerateComfyTestImage={() => void generateComfyTestImage()}
        onGenerateCharacterVoicePreview={generateCharacterVoicePreview}
        onUnloadComfyModels={() => void unloadComfyModels()}
        comfyProviderActionActive={comfyProviderActionActive}
        lmStudioToolsAvailable={isLmStudioConnection(editingConnection)}
        modelCapabilitiesSourceLabel={modelCapabilitiesSourceLabel}
        lmStudioModelActionActive={lmStudioModelActionActive}
        onLoadLmStudioModel={() => void loadLmStudioModel()}
        onUnloadLmStudioModels={() => void unloadLmStudioModels()}
        ollamaToolsAvailable={isOllamaConnection(editingConnection)}
        llamaCppToolsAvailable={isLlamaCppConnection(editingConnection)}
        ollamaModelActionActive={ollamaModelActionActive}
        onLoadOllamaModel={() => void loadOllamaModel()}
        onUnloadOllamaModels={() => void unloadOllamaModels()}
        onLoadLlamaCppModel={() => void loadLlamaCppModel()}
        onUnloadLlamaCppModels={() => void unloadLlamaCppModels()}
        onApplyConnectionToModelTier={applyConnectionToModelTier}
        modelAssignments={modelAssignments}
        modelFallbackConnectionId={modelFallbackConnectionId}
        activeModelSlotKeys={activeModelSlotKeys}
        onAssignModelTier={assignModelTier}
        onAssignModelSlot={assignModelSlot}
        mediaModelRows={mediaModelRows}
        onSetNarratorOnlyProvider={setDialogueNarratorProviderId}
      />
      {showWebServerDialog && (
        <WebServerDialog
          status={webServerStatus}
          onStart={handleStartWebServer}
          onStop={handleStopWebServer}
          onClose={() => setShowWebServerDialog(false)}
        />
      )}
      {showInventoryDialog && inventoryCharacter && (
        <InventoryDialog
          characters={playerCharacters.map((character) => ({ id: character.id, name: character.name }))}
          characterId={inventoryCharacter.id}
          characterName={inventoryCharacter.name}
          initialTab={inventoryInitialTab}
          dev={
            devicesByCharacter[inventoryCharacter.id]
              ? normalizeCharacterDevices(devicesByCharacter[inventoryCharacter.id])
              : emptyCharacterDevices()
          }
          onSelectCharacter={setInventoryCharacterId}
          onTransition={(action) => transitionDevices(inventoryCharacter.id, action)}
          onClose={() => setShowInventoryDialog(false)}
        />
      )}
      {showPromptPresetsDialog && (
        <PromptPresetsDialog
          presets={promptPresets}
          setPresets={setPromptPresets}
          activePresetId={activePromptPresetId}
          setActivePresetId={setActivePromptPresetId}
          workflowNormalSlot={workflowNormalSlot}
          activeConnection={activePromptConnection}
          tokenBytesPerToken={activeTokenEstimateBytesPerToken}
          onClose={() => setShowPromptPresetsDialog(false)}
        />
      )}
      {showSystemLog && (
        <SystemLogDialog
          entries={systemLog}
          counts={systemLogCounts}
          turnTraces={turnTraces}
          estimatedTokenBytesPerToken={activeTokenEstimateBytesPerToken}
          onCreateDebugSnapshot={createDebugSnapshot}
          onClear={clearSystemLog}
          onClose={() => setShowSystemLog(false)}
        />
      )}
      {showCharacterAssistant && (
        <CharacterAssistantDialog providerHealthById={providerHealthById} referenceCharacters={npcParticipants.registry().characters.map((entry) => entry.character)} initialEntry={characterAssistantEntry} nodeLlm={nodeLlm} connections={connections} defaultConnectionId={assistantConnectionId}
          requiredPassword={workspacePassword}
          defaultExportDestination={defaultCharacterExportDestination}
          defaultNpcSetId={activeNpcSetSelection.saveTargetSetId}
          rpBusy={isRunning}
          onApplyToRp={characterAssistantEntry?.source === `snapshot:${characterAssistantEntry?.character.id}` ? (character) => {
            if (activeRunRef.current) throw new Error('Wait for the current run to finish before editing the RP copy.');
            const expected = editedNpcSnapshotRef.current;
            if (!expected) throw new Error('Reopen the active RP copy before applying edits.');
            const plan = planNpcCopyEdit(nodesRef.current, npcParticipants.current(), npcParticipants.registry(), expected, character, messagesRef.current);
            npcParticipants.restore(plan.participants);
            commitNodes(plan.nodes);
            editedNpcSnapshotRef.current = npcParticipants.current()[character.id];
            plan.warnings.forEach((warning) => notifySystem('warning', warning.message));
          } : undefined}
          imageGeneration={{
            connections,
            providerHealthById,
            // The draft character is not necessarily in the running story, so
            // the LoRA list and context come from the story cast as reference
            // material only.
            availableCharacterLoras: storyCharacters.flatMap((entry) => {
              const loraName = entry.comfyConfig?.loraName.trim();
              return loraName ? [`${entry.name}: ${loraName}`] : [];
            }),
            characterContext: imageGenerationCharacterContext(storyCharacters),
            characterCount: storyCharacters.length,
            // No RP transcript here: the assistant is editing a character file,
            // not illustrating a scene.
            chatHistoryContext: '',
            estimatedTokenBytesPerToken: activeTokenEstimateBytesPerToken,
            modelStateById: imageAssistantModelStateById,
            onSetLlmModelLoaded: setImageAssistantLlmModelLoaded,
            onUnloadComfyModel: unloadImageAssistantComfyModel,
            onRefreshModelState: (providerId) => void refreshImageAssistantModelState(providerId),
            onSubmitAssistantMessage: submitImageAssistantMessage,
            onGenerateImages: generateImageAssistantImages,
            availableComfyModels,
            onLoadComfyModels: (connection) => void loadComfyModelLists(connection, { showStatus: false }),
          }}
          snapshot={effectiveNpcLibrary} onSaved={async () => { await npcLibrary.reload(); }}
          onClose={() => setShowCharacterAssistant(false)} />
      )}
      {characterRemoval && npcParticipants.registry().characters.some((entry) => entry.character.id === characterRemoval.characterId && entry.provenance.tier === 'storybook' && entry.provenance.source === characterRemoval.nodeId) && <CharacterRemovalDialog
        key={`${characterRemoval.nodeId}:${characterRemoval.characterId}`}
        info={removalInfo(characterRemoval.nodeId, characterRemoval.characterId)}
        blocked={isRunning} canSave={!!window.rpgraph?.saveCharacter}
        onRemove={(mode, overwrite) => removeStorybookCharacter(characterRemoval.nodeId, characterRemoval.characterId, mode, overwrite)}
        onClose={() => setCharacterRemoval(null)} />}
      {npcLibrary.open && !showCharacterAssistant && (
        <NpcLibraryDialog
          characterColors={characterColors}
          onCreateCharacter={() => { setCharacterAssistantEntry(undefined); setShowCharacterAssistant(true); }}
          onEditCharacter={(entry) => { editedNpcSnapshotRef.current = npcParticipants.current()[entry.character.id]; setCharacterAssistantEntry(entry); setShowCharacterAssistant(true); }}
          onOpenStorybook={(nodeId) => {
            openStorybookCreator(nodeId);
            npcLibrary.close();
          }}
          snapshot={effectiveNpcLibrary}
          activeRegistry={npcParticipants.registry()}
          participants={npcParticipants.current()}
          openingParticipants={openingHistoryNpcParticipantsFromNodes(nodes)}
          activity={characterActivity}
          interactedCharacterIds={interactedCharacterIds}
          onRemove={(characterId, nodeId) => setCharacterRemoval({ nodeId, characterId })}
          busy={isRunning}
          dismissOnEscape={!characterRemoval}
          storybookNodeId={storybookSourceNodeId}
          onAddToStorybook={(characterId, nodeId) => {
            const previous = npcParticipants.current();
            try {
              if (isRunning) throw new Error('Wait for the current generation to finish.');
              const card = npcPromotionCard(npcParticipants.registry(), characterId);
              npcParticipants.capture([{ kind: 'character', id: characterId }]);
              applyCharacterCardToNode(nodeId, card, 'NPC Library');
            } catch (error) {
              npcParticipants.restore(previous);
              throw error;
            }
          }}
          loading={npcLibrary.loading}
          status={npcLibrary.status}
          activeStorybookLabel={activeNpcSetLabel}
          npcSetSelection={activeNpcSetSelection}
          availableSets={npcLibrary.snapshot?.sets}
          bundledCount={(npcLibrary.snapshot?.entries ?? []).filter((entry) => entry.tier === 'bundled').length}
          externalStorybookCount={(npcLibrary.snapshot?.entries ?? []).filter((entry) => entry.tier === 'saved-storybook').length}
          onUpdateNpcSetSelection={updateActiveNpcSetSelection}
          onCreateNpcSet={npcLibrary.createSet}
          onDuplicateNpcSet={npcLibrary.duplicateSet}
          onRenameNpcSet={npcLibrary.renameSet}
          onDeleteNpcSet={async (setId) => { await npcLibrary.deleteSet(setId); }}
          onReload={() => void npcLibrary.reload()}
          onOpenFolder={(setId) => void npcLibrary.openFolder(setId)}
          onClose={npcLibrary.close}
        />
      )}
      {npcCandidates.length > 0 && (
        <NpcCaptureDialog
          candidates={npcCandidates}
          busy={npcCaptureBusy}
          error={npcCaptureError}
          availableNpcSets={npcLibrary.snapshot?.sets}
          defaultNpcSetId={activeNpcSetSelection.saveTargetSetId}
          imageGeneration={{
            connections,
            providerHealthById,
            availableCharacterLoras: storyCharacters.flatMap((entry) => {
              const loraName = entry.comfyConfig?.loraName.trim();
              return loraName ? [`${entry.name}: ${loraName}`] : [];
            }),
            characterContext: imageGenerationCharacterContext(storyCharacters),
            characterCount: storyCharacters.length,
            chatHistoryContext: '',
            estimatedTokenBytesPerToken: activeTokenEstimateBytesPerToken,
            modelStateById: imageAssistantModelStateById,
            onSetLlmModelLoaded: setImageAssistantLlmModelLoaded,
            onUnloadComfyModel: unloadImageAssistantComfyModel,
            onRefreshModelState: (providerId) => void refreshImageAssistantModelState(providerId),
            onSubmitAssistantMessage: submitImageAssistantMessage,
            onGenerateImages: generateImageAssistantImages,
            availableComfyModels,
            onLoadComfyModels: (connection) => void loadComfyModelLists(connection, { showStatus: false }),
          }}
          onDismiss={() => {
            // Refuse every listed name, so the same people are never offered twice.
            setRefusedNpcCandidates((current) => [
              ...current,
              ...npcCandidates.map((candidate) => normalizeCandidateName(candidate.name)),
            ]);
            setNpcCandidates([]);
            setNpcCaptureError(null);
          }}
          onAdd={(accepted, refused, { portraitsByName, generateMissingPortraits, npcSetId }) => {
            void (async () => {
              setNpcCaptureBusy(true);
              setNpcCaptureError(null);
              const targetNpcSetId = npcSetId || activeNpcSetSelection.saveTargetSetId;
              const preferredImageConnection =
                connections.find(
                  (connection) =>
                    connection.id === resolvedImageProviderId &&
                    isImageGenerationConnection(connection, providerHealthById[connection.id]),
                ) ??
                connections.find((connection) =>
                  isImageGenerationConnection(connection, providerHealthById[connection.id]),
                );
              const failures: string[] = [];
              let portraitsAttached = 0;
              const linkedTurnIds: string[] = [];
              const reloadLibrary = () => npcLibrary.reload().then(() => captureStoryContacts(
                turnsRef.current.filter((turn) => linkedTurnIds.includes(turn.id))));
              for (const candidate of accepted) {
                try {
                  const result = await saveNpcCandidateWithOptionalPortrait(candidate, {
                    portrait: portraitsByName[candidate.name],
                    npcSetId: targetNpcSetId,
                    generatePortrait:
                      generateMissingPortraits && preferredImageConnection
                        ? async (target) => {
                            const dataUrls = await generateImageAssistantImages({
                              providerId: preferredImageConnection.id,
                              prompt: buildNpcPortraitPrompt(target),
                              settings: { width: 832, height: 1216, characterLora: '' },
                            });
                            if (!dataUrls[0]) return undefined;
                            const slug = target.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'npc';
                            const normalized = await normalizeGeneratedCharacterImage(
                              dataUrls[0],
                              `${slug}-portrait.png`,
                            );
                            return {
                              ...normalized,
                              description: target.appearance || target.description || '',
                            };
                          }
                        : undefined,
                    notifySystem,
                  });
                  const linkedMessages = messagesRef.current.flatMap((message) => {
                    const acquisitions = message.storyContactAcquisitions;
                    if (!acquisitions?.length) return [];
                    const next = linkAcceptedNpcToContacts(acquisitions, candidate.name, result.characterId,
                      npcParticipants.characters());
                    return next.some((entry, index) => entry !== acquisitions[index])
                      ? [{ ...message, storyContactAcquisitions: next }] : [];
                  });
                  if (linkedMessages.length > 0) {
                    linkedTurnIds.push(...replaceMessages(linkedMessages).map((turn) => turn.id));
                    bumpSessionDirty();
                  }
                  if (result.portraitAttached) portraitsAttached += 1;
                } catch (error) {
                  failures.push(`${candidate.name}: ${error instanceof Error ? error.message : String(error)}`);
                }
              }
              const saved = accepted.length - failures.length;
              // Only unticked candidates count as refusals. Saved characters
              // are tracked by the NPC Library itself (so deleting one later
              // allows re-capture), and failed saves can be retried once fixed.
              const refusedNames = refused.map((candidate) => normalizeCandidateName(candidate.name));
              if (refusedNames.length > 0) {
                setRefusedNpcCandidates((current) => [...new Set([...current, ...refusedNames])]);
              }
              setNpcCaptureBusy(false);
              if (failures.length > 0) {
                setNpcCaptureError(failures.join(' · '));
                notifySystem('warning', `Could not save ${failures.length} character(s). ${failures.join(' · ')}`);
                if (saved > 0) void reloadLibrary();
                return;
              }
              if (saved > 0) {
                const portraitNote =
                  portraitsAttached > 0
                    ? ` (${portraitsAttached} portrait${portraitsAttached === 1 ? '' : 's'} attached)`
                    : '';
                notifySystem(
                  'info',
                  `Added ${saved} character${saved === 1 ? '' : 's'} to the NPC Library${portraitNote}.`,
                );
                void reloadLibrary();
              }
              setNpcCandidates([]);
            })();
          }}
        />
      )}
      {comfyPreview && (
        <ComfyGeneratedImageDialog
          promptId={comfyPreview.promptId}
          images={comfyPreview.images}
          onClose={() => setComfyPreview(null)}
        />
      )}
      {previewImage && (
        <ImagePreviewDialog
          image={previewImage.image}
          caption={storybookImageDescriptionById.get(previewImage.image.id)}
          captionHistory={phoneImageCaptionChangesById.get(previewImage.image.id)}
          onClose={() => setPreviewImage(null)}
        />
      )}
      {showWelcome && (!bigScreenMode || welcomeRequested) && (
        <WelcomeDialog
          onClose={() => {
            window.localStorage.setItem('rpgraph.welcomeSeen', 'true');
            setWelcomeRequested(false);
            setShowWelcome(false);
          }}
        />
      )}
      {pendingBulkNodeRemoval && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={cancelBulkNodeRemoval}
        >
          <section
            className="storybook-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="node-bulk-remove-title"
            aria-describedby="node-bulk-remove-message"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="node-bulk-remove-title">
              Remove {pendingBulkNodeRemoval.nodeCount} Nodes
            </h3>
            <p id="node-bulk-remove-message">
              Remove {pendingBulkNodeRemoval.nodeCount} selected nodes from the graph?
              You can undo this with Ctrl+Z or the restore button afterward.
            </p>
            <div className="storybook-confirm-actions">
              <button className="inspect-button" type="button" onClick={cancelBulkNodeRemoval}>
                Cancel
              </button>
              <button
                className="inspect-button danger"
                type="button"
                onClick={confirmBulkNodeRemoval}
              >
                Remove All Selected
              </button>
            </div>
          </section>
        </div>
      )}
      <UiRenderMark name="dialogs.end" />
    </div>
    </ModelAssignmentContext.Provider>
    </AccountLinkContext.Provider>
  );
}

export default App;

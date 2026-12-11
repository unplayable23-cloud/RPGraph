import { isUiPerformanceRecording, measureUiWork } from '../diagnostics/uiPerformance';
import { createMessageStream } from './messageStream';
import { bindAccountLinks } from './accountLinks';
import { canonicalSocialDirectMessage } from './socialMessageValidation';
import { matchMeMessageAllowed, matchMeState } from './matchMe';
import type { StorybookCharacter } from '../storybook/runtime';
import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { restoreTurnRuntime } from './turns';
import {
  applyTurnCheckpointToNodes,
  createTurnCheckpointFromNodesForTurnRecord,
  trimCheckpoints,
  workflowVariablesFromTurnCheckpoint,
} from '../data-management/checkpointStore';
import type { TurnCheckpoint } from '../data-management/types';
import type {
  MessageRecord,
  TurnRecord,
  TurnRecordMode,
  TurnRuntimeSnapshot,
  WorkflowNode,
} from '../types';
import { withStorybookImageDescriptions } from '../storybook/imageUsage';
import type { CreatedPhoneNoteCommit } from './phoneAppsSessions';
import {
  removeCreatedPhoneNoteFromLastTurn,
  replaceCreatedPhoneNoteInLastTurn,
} from './phoneAppHistoryMessages';
import { randomId } from '../utils/randomId';

type ActiveTurnCollector = {
  turnId: string;
  turnNumber: number;
  createdAt: string;
  part: 'input' | 'output';
  inputMessages: MessageRecord[];
  outputMessages: MessageRecord[];
};

export type TurnReplacement = {
  turn: TurnRecord;
  replaceInput: boolean;
};

type UseTurnRecordStateOptions = {
  appCharacters: () => StorybookCharacter[];
  captureNpcMessages: (messages: MessageRecord[]) => void;
  reconcileNpcMessages: (messages: MessageRecord[]) => void;
  nodesRef: RefObject<WorkflowNode[]>;
  setNodes: Dispatch<SetStateAction<WorkflowNode[]>>;
  workflowVariablesRef: RefObject<Record<string, string>>;
  setWorkflowVariables: (values: Record<string, string>) => void;
};

type AppendMessageInput = Omit<MessageRecord, 'id' | 'isOpening'>;
type MessageUpdateOptions = { streaming?: boolean; deferPublication?: boolean };

export function useTurnRecordState({
  appCharacters,
  captureNpcMessages,
  reconcileNpcMessages,
  nodesRef,
  setNodes,
  workflowVariablesRef,
  setWorkflowVariables,
}: UseTurnRecordStateOptions) {
  const [messageStream] = useState(createMessageStream);
  const [messages, setMessagesState] = useState<MessageRecord[]>([]);
  const [turns, setTurnsState] = useState<TurnRecord[]>([]);
  const [turnCheckpoints, setTurnCheckpointsState] = useState<TurnCheckpoint[]>([]);
  const messagesRef = useRef(messages);
  const turnsRef = useRef(turns);
  const turnCheckpointsRef = useRef(turnCheckpoints);
  const nextMessageIdRef = useRef(1);
  const activeTurnCollectorRef = useRef<ActiveTurnCollector | null>(null);
  const deferredPublicationRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A deferred update joins the next committed publication. The task fallback
  // publishes it alone when the caller waits for real asynchronous work or fails.
  function scheduleDeferredPublication() {
    if (deferredPublicationRef.current !== undefined) return;
    deferredPublicationRef.current = setTimeout(() => setMessages(messagesRef.current), 0);
  }

  // All writes must go through these setters so the refs stay in sync with the
  // state without ref writes during render.
  function setMessages(update: SetStateAction<MessageRecord[]>) {
    if (deferredPublicationRef.current !== undefined) {
      clearTimeout(deferredPublicationRef.current);
      deferredPublicationRef.current = undefined;
    }
    const next = typeof update === 'function' ? update(messagesRef.current) : update;
    measureUiWork('characters.reconcileMessages', () => reconcileNpcMessages(next));
    messagesRef.current = next;
    setMessagesState(next);
    messageStream.publish(next);
  }

  function setTurns(update: SetStateAction<TurnRecord[]>) {
    const next = typeof update === 'function' ? update(turnsRef.current) : update;
    turnsRef.current = next;
    setTurnsState(next);
  }

  function setTurnCheckpoints(nextCheckpoints: TurnCheckpoint[]) {
    turnCheckpointsRef.current = nextCheckpoints;
    setTurnCheckpointsState(nextCheckpoints);
  }

  function appendMessage(input: AppendMessageInput, options?: { deferPublication?: boolean }) {
    return measureUiWork('messages.append', () => appendMessageImpl(input, options),
      isUiPerformanceRecording() ? { fields: Object.keys(input), messageCount: messagesRef.current.length } : undefined);
  }

  function appendMessageImpl({
    role,
    originalText,
    translatedText,
    imageAttachments,
    includeInHistory = role !== 'error',
    speakerName,
    speakerNames,
    speakerColors,
    originalDialogue,
    translatedDialogue,
    turnContext,
    channel,
    eventInput,
    eventDisplayText,
    phoneMessage,
    phoneFromAccountId,
    phoneToAccountId,
    phoneFrom,
    phoneTo,
    phoneVoiceMessage,
    phoneAutoTurnSource,
    embeddedPhoneMessages,
    embeddedSocialMessages,
    embeddedPhoneTextBefore,
    embeddedPhoneTextAfter,
    embeddedPhoneTranslatedTextBefore,
    embeddedPhoneTranslatedTextAfter,
    phoneImageIds,
    phoneImageDescription,
    phoneImageCaptionChange,
    replyToMessageId,
    inputMessageFormat,
    inputPromptSlot,
    rpImageDescription,
    rpImageName,
    outputActionChoices,
    outputActionsHidden,
    outputActionsHiddenByTurnId,
    outputActionInfoBoxes,
    outputActionProgressBars,
    outputActionContextCapacityBars,
    rpDateTime,
    voiceClips,
    bankTransfer,
    socialPost,
    socialThreadAction,
    socialReactions,
    socialDirectMessage,
    matchMeMatch,
    matchMeAction,
    createdPhoneNote,
    deletedPhoneNote,
    simulatedAiChat,
  }: AppendMessageInput, options?: { deferPublication?: boolean }) {
    if (socialDirectMessage && socialDirectMessage.app !== 'matchme') {
      socialDirectMessage = canonicalSocialDirectMessage(socialDirectMessage, appCharacters(), messagesRef.current);
    }
    if (socialDirectMessage?.app === 'matchme') {
      if (!matchMeMessageAllowed(socialDirectMessage, matchMeState(appCharacters(), messagesRef.current))) {
        throw new Error('MatchMe delivery blocked: the accounts need an active match.');
      }
      const existing = messagesRef.current.find((entry) => entry.socialDirectMessage?.messageId === socialDirectMessage.messageId);
      if (existing) return existing.id;
    }
    const id = nextMessageIdRef.current;
    nextMessageIdRef.current += 1;
    const collector = activeTurnCollectorRef.current;
    const message: MessageRecord = {
      id,
      role,
      originalText,
      translatedText,
      imageAttachments,
      includeInHistory,
      speakerName,
      speakerNames,
      speakerColors,
      originalDialogue,
      translatedDialogue,
      turnContext,
      channel,
      eventInput,
      eventDisplayText,
      phoneMessage,
      phoneFromAccountId,
      phoneToAccountId,
      phoneFrom,
      phoneTo,
      phoneVoiceMessage,
      phoneAutoTurnSource,
      embeddedPhoneMessages,
      embeddedSocialMessages,
      embeddedPhoneTextBefore,
      embeddedPhoneTextAfter,
      embeddedPhoneTranslatedTextBefore,
      embeddedPhoneTranslatedTextAfter,
      phoneImageIds,
      phoneImageDescription,
      phoneImageCaptionChange,
      replyToMessageId,
      inputMessageFormat,
      inputPromptSlot,
      rpImageDescription,
      rpImageName,
      outputActionChoices,
      outputActionsHidden,
      outputActionsHiddenByTurnId,
      outputActionInfoBoxes,
      outputActionProgressBars,
      outputActionContextCapacityBars,
      rpDateTime,
      voiceClips,
      bankTransfer,
      socialPost,
      socialThreadAction,
      socialReactions,
      socialDirectMessage,
      matchMeMatch,
      matchMeAction,
      createdPhoneNote,
      deletedPhoneNote,
      simulatedAiChat,
      turnId: collector?.turnId,
      turnNumber: collector?.turnNumber,
      turnPart: collector?.part,
    };
    message.accountLinks = bindAccountLinks(message.originalText, appCharacters());
    if (message.socialDirectMessage) {
      message.socialDirectMessage = { ...message.socialDirectMessage,
        accountLinks: bindAccountLinks(message.socialDirectMessage.text, appCharacters()) };
    }
    measureUiWork('characters.captureMessages', () => captureNpcMessages([...messagesRef.current, message]));
    if (collector) {
      const collectedMessages =
        collector.part === 'input' ? collector.inputMessages : collector.outputMessages;
      collectedMessages.push(message);
    }
    messagesRef.current = [...messagesRef.current, message];
    // Appending can establish reciprocal contacts but cannot retract existing ones.
    // Embedded social records are published together with their parent links.
    // Refs, contacts and the active collector remain current during preparation.
    if (!options?.deferPublication) {
      setMessagesState(messagesRef.current);
      messageStream.publish(messagesRef.current);
    }
    return id;
  }

  function updateMessage(messageId: number, patch: Partial<MessageRecord>, options?: MessageUpdateOptions) {
    return measureUiWork(options?.streaming ? 'messages.stream' : 'messages.update',
      () => updateMessageImpl(messageId, patch, options), isUiPerformanceRecording() ? {
        messageId, fields: Object.keys(patch), messageCount: messagesRef.current.length,
      } : undefined);
  }

  function updateMessageImpl(messageId: number, patch: Partial<MessageRecord>, options?: MessageUpdateOptions) {
    if (patch.socialDirectMessage) {
      const previous = messagesRef.current.find((entry) => entry.id === messageId)?.socialDirectMessage;
      patch = { ...patch, socialDirectMessage: { ...patch.socialDirectMessage,
        accountLinks: previous?.text === patch.socialDirectMessage.text && previous.accountLinks
          ? previous.accountLinks : bindAccountLinks(patch.socialDirectMessage.text, appCharacters()) } };
    }
    if (patch.originalText !== undefined) {
      const previous = messagesRef.current.find((entry) => entry.id === messageId);
      patch = { ...patch, accountLinks: previous?.originalText === patch.originalText && previous.accountLinks
        ? previous.accountLinks : bindAccountLinks(patch.originalText, appCharacters()) };
    }

    const patchMessages = (current: MessageRecord[]) =>
      current.some((message) => message.id === messageId) ? current.map((message) =>
        message.id === messageId ? { ...message, ...patch } : message,
      ) : current;
    const collector = activeTurnCollectorRef.current;
    if (collector) {
      collector.inputMessages = patchMessages(collector.inputMessages);
      collector.outputMessages = patchMessages(collector.outputMessages);
    }
    // Live output belongs to the active collector. Persist contacts and update
    // completed turns only when the final message is applied, not per preview.
    if (!options?.streaming) {
      const nextTurns = turnsRef.current.map((turn) => {
        const input = patchMessages(turn.input.messages);
        const output = patchMessages(turn.output.messages);
        return input === turn.input.messages && output === turn.output.messages ? turn : {
          ...turn, input: { ...turn.input, messages: input }, output: { ...turn.output, messages: output },
        };
      });
      if (nextTurns.some((turn, index) => turn !== turnsRef.current[index])) setTurns(nextTurns);
    }
    const nextMessages = patchMessages(messagesRef.current);
    const updatedMessage = nextMessages.find((message) => message.id === messageId);
    if (updatedMessage && !options?.streaming) measureUiWork('characters.captureMessages', () => captureNpcMessages(nextMessages));
    messagesRef.current = nextMessages;
    // Stream only to the chat subscriber. App and its graph/phone/social
    // derivations consume committed state, while refs and the collector stay live.
    if (options?.streaming) messageStream.publish(nextMessages);
    else if (options?.deferPublication) scheduleDeferredPublication();
    else setMessages(nextMessages);
  }

  function updateHistoryMessageTimes(patches: Array<{ id: number; rpDateTime: string }>) {
    return measureUiWork('messages.timestamps', () => updateHistoryMessageTimesImpl(patches),
      { patchCount: patches.length, messageCount: messagesRef.current.length });
  }

  function updateHistoryMessageTimesImpl(patches: Array<{ id: number; rpDateTime: string }>) {
    const timeById = new Map(patches.map((patch) => [patch.id, patch.rpDateTime]));
    const patchMessages = (current: MessageRecord[]) => {
      let changed = false;
      const next = current.map((message) => {
        const rpDateTime = timeById.get(message.id);
        if (!rpDateTime || rpDateTime === message.rpDateTime) return message;
        changed = true;
        return { ...message, rpDateTime };
      });
      return changed ? next : current;
    };
    const collector = activeTurnCollectorRef.current;
    if (collector) {
      collector.inputMessages = patchMessages(collector.inputMessages);
      collector.outputMessages = patchMessages(collector.outputMessages);
    }
    let turnsChanged = false;
    const nextTurns = turnsRef.current.map((turn) => {
      const input = patchMessages(turn.input.messages);
      const output = patchMessages(turn.output.messages);
      if (input === turn.input.messages && output === turn.output.messages) return turn;
      turnsChanged = true;
      return { ...turn, input: { ...turn.input, messages: input },
        output: { ...turn.output, messages: output } };
    });
    if (turnsChanged) setTurns(nextTurns);
    const nextMessages = patchMessages(messagesRef.current);
    if (nextMessages !== messagesRef.current) {
      messagesRef.current = nextMessages;
      // A timestamp cannot add/remove NPC contacts. Avoid reconciling the whole
      // history for this metadata-only change while the user is still scrolling.
      setMessagesState(nextMessages);
      messageStream.publish(nextMessages);
    }
  }

  function updatePhoneImageDescriptions(descriptionsById: ReadonlyMap<string, string>) {
    const patchMessages = (current: MessageRecord[]) =>
      withStorybookImageDescriptions(current, descriptionsById);
    const collector = activeTurnCollectorRef.current;
    if (collector) {
      collector.inputMessages = patchMessages(collector.inputMessages);
      collector.outputMessages = patchMessages(collector.outputMessages);
    }
    const nextTurns = turnsRef.current.map((turn) => ({
      ...turn,
      input: { ...turn.input, messages: patchMessages(turn.input.messages) },
      output: { ...turn.output, messages: patchMessages(turn.output.messages) },
    }));
    messagesRef.current = patchMessages(messagesRef.current);
    turnsRef.current = nextTurns;
    setTurns(nextTurns);
    setMessages(messagesRef.current);
  }

  /** Replace committed messages by ID everywhere they are held; returns the turns that changed. */
  function replaceMessages(replacements: MessageRecord[]) {
    const byId = new Map(replacements.map((message) => [message.id, message]));
    const patch = (current: MessageRecord[]) => current.some((message) => (byId.get(message.id) ?? message) !== message)
      ? current.map((message) => byId.get(message.id) ?? message) : current;
    const changedTurns: TurnRecord[] = [];
    const nextTurns = turnsRef.current.map((turn) => {
      const input = patch(turn.input.messages);
      const output = patch(turn.output.messages);
      if (input === turn.input.messages && output === turn.output.messages) return turn;
      const next = { ...turn, input: { ...turn.input, messages: input }, output: { ...turn.output, messages: output } };
      changedTurns.push(next);
      return next;
    });
    if (changedTurns.length) setTurns(nextTurns);
    const nextMessages = patch(messagesRef.current);
    if (nextMessages !== messagesRef.current) setMessages(nextMessages);
    return changedTurns;
  }

  function removeMessage(messageId: number) {
    messagesRef.current = messagesRef.current.filter((message) => message.id !== messageId);
    setMessages(messagesRef.current);
  }

  function replaceLastTurnCreatedPhoneNote(commit: CreatedPhoneNoteCommit) {
    const next = replaceCreatedPhoneNoteInLastTurn(
      turnsRef.current,
      messagesRef.current,
      commit,
    );
    if (!next) {
      return false;
    }
    setTurns(next.turns);
    setMessages(next.messages);
    return true;
  }

  function removeLastTurnCreatedPhoneNote(characterId: string, noteId: string) {
    const next = removeCreatedPhoneNoteFromLastTurn(
      turnsRef.current,
      messagesRef.current,
      characterId,
      noteId,
    );
    if (!next) {
      return false;
    }
    setTurns(next.turns);
    setMessages(next.messages);
    return true;
  }

  function applyTurnRuntime(snapshot: TurnRuntimeSnapshot) {
    const restoredNodes = restoreTurnRuntime(nodesRef.current, snapshot);
    nodesRef.current = restoredNodes;
    setNodes(restoredNodes);
    if (snapshot.workflowVariables) {
      setWorkflowVariables(snapshot.workflowVariables);
    }
  }

  function applyTurnCheckpointRuntime(turn: TurnRecord, target: 'before' | 'after') {
    const checkpoint =
      turnCheckpointsRef.current.find((entry) => entry.turnId === turn.id) ?? {
        turnId: turn.id,
        createdTimelineEntryIds: [],
        nodeSnapshots: {},
      };
    const restoredNodes = applyTurnCheckpointToNodes(nodesRef.current, checkpoint, target);
    nodesRef.current = restoredNodes;
    setNodes(restoredNodes);
    const workflowVariables = workflowVariablesFromTurnCheckpoint(checkpoint, target);
    if (workflowVariables) {
      setWorkflowVariables(workflowVariables);
    }
  }

  function removeTurnCheckpoint(turnId: string) {
    const nextCheckpoints = turnCheckpointsRef.current.filter((checkpoint) => checkpoint.turnId !== turnId);
    turnCheckpointsRef.current = nextCheckpoints;
    setTurnCheckpoints(nextCheckpoints);
  }

  function commitCollectedTurn(
    inputGraphText: string,
    outputGraphText: string,
    checkpointBeforeNodes: WorkflowNode[],
    checkpointBeforeWorkflowVariables: Record<string, string>,
    replacement?: TurnReplacement,
    mode: TurnRecordMode = 'user',
    metadata: Pick<TurnRecord, 'messageFormat' | 'promptSlot' | 'directAction' | 'playerCharacterId' | 'userInteractions'> = {},
  ) {
    const collector = activeTurnCollectorRef.current;
    if (!collector) {
      return undefined;
    }
    // Regeneration keeps input records without appending them again. Their
    // contacts must be reacquired after restoring the turn's before state.
    captureNpcMessages([...messagesRef.current, ...collector.inputMessages, ...collector.outputMessages]);
    const turn: TurnRecord = {
      id: collector.turnId,
      number: collector.turnNumber,
      createdAt: collector.createdAt,
      openingHistory: replacement?.turn.openingHistory || undefined,
      mode,
      messageFormat: metadata.messageFormat,
      promptSlot: metadata.promptSlot,
      directAction: metadata.directAction || undefined,
      playerCharacterId: metadata.playerCharacterId,
      userInteractions: metadata.userInteractions?.length ? metadata.userInteractions : undefined,
      input: {
        graphText: inputGraphText,
        messages: collector.inputMessages,
      },
      output: {
        graphText: outputGraphText,
        messages: collector.outputMessages,
      },
    };
    const nextTurns = replacement
      ? turnsRef.current.map((existingTurn) =>
          existingTurn.id === replacement.turn.id ? turn : existingTurn,
        )
      : [...turnsRef.current, turn];
    const checkpoint = createTurnCheckpointFromNodesForTurnRecord(
      turn,
      checkpointBeforeNodes,
      nodesRef.current,
      checkpointBeforeWorkflowVariables,
      workflowVariablesRef.current,
    );
    const existingCheckpointIndex = replacement
      ? turnCheckpointsRef.current.findIndex((entry) => entry.turnId === replacement.turn.id)
      : -1;
    const nextCheckpoints = trimCheckpoints(
      existingCheckpointIndex >= 0
        ? turnCheckpointsRef.current.map((existingCheckpoint, index) =>
            index === existingCheckpointIndex ? checkpoint : existingCheckpoint,
          )
        : [...turnCheckpointsRef.current, checkpoint],
    );
    turnsRef.current = nextTurns;
    turnCheckpointsRef.current = nextCheckpoints;
    setTurns(nextTurns);
    setTurnCheckpoints(nextCheckpoints);
    activeTurnCollectorRef.current = null;
    return turn;
  }

  /** Append an output message to an already-committed turn (e.g. post-turn story ATM cash movement) so undo/regenerate removes it with that turn. */
  function appendMessageToCommittedTurn(turnId: string, input: AppendMessageInput): MessageRecord | undefined {
    const turnIndex = turnsRef.current.findIndex((entry) => entry.id === turnId);
    if (turnIndex < 0) return undefined;
    const turn = turnsRef.current[turnIndex];
    const id = nextMessageIdRef.current;
    nextMessageIdRef.current += 1;
    const turnRpDateTime =
      input.rpDateTime ??
      [...turn.output.messages, ...turn.input.messages]
        .reverse()
        .find((m) => !!m.rpDateTime)?.rpDateTime;
    const message: MessageRecord = {
      id,
      ...input,
      rpDateTime: turnRpDateTime,
      turnId: turn.id,
      turnNumber: turn.number,
      turnPart: input.role === 'user' ? 'input' : 'output',
    };
    message.accountLinks = bindAccountLinks(message.originalText, appCharacters());

    const updatedTurn: TurnRecord =
      input.role === 'user'
        ? { ...turn, input: { ...turn.input, messages: [...turn.input.messages, message] } }
        : { ...turn, output: { ...turn.output, messages: [...turn.output.messages, message] } };
    const nextTurns = turnsRef.current.map((entry, idx) => (idx === turnIndex ? updatedTurn : entry));

    const existingTurnMsgIds = new Set(
      [...turn.input.messages, ...turn.output.messages].map((m) => m.id),
    );
    let lastTurnMsgIdx = -1;
    for (let i = messagesRef.current.length - 1; i >= 0; i -= 1) {
      if (existingTurnMsgIds.has(messagesRef.current[i].id)) {
        lastTurnMsgIdx = i;
        break;
      }
    }
    const nextMessages =
      lastTurnMsgIdx >= 0
        ? [
            ...messagesRef.current.slice(0, lastTurnMsgIdx + 1),
            message,
            ...messagesRef.current.slice(lastTurnMsgIdx + 1),
          ]
        : [...messagesRef.current, message];

    measureUiWork('characters.captureMessages', () => captureNpcMessages(nextMessages));
    turnsRef.current = nextTurns;
    messagesRef.current = nextMessages;
    setTurns(nextTurns);
    setMessages(nextMessages);
    return message;
  }

  /** Commit synchronous app actions through the same timeline and checkpoint transaction. */
  function commitLocalAppTurn(entries: AppendMessageInput[], mutate: (turnId: string) => boolean,
    metadata: Pick<TurnRecord, 'messageFormat' | 'promptSlot' | 'directAction'> = { messageFormat: 2, directAction: true }) {
    if (activeTurnCollectorRef.current) return false;
    const beforeNodes = nodesRef.current;
    const beforeVariables = { ...workflowVariablesRef.current };
    const beforeMessages = messagesRef.current;
    const beforeTurns = turnsRef.current;
    const beforeCheckpoints = turnCheckpointsRef.current;
    const turnId = `app-${randomId()}`;
    try {
      if (!mutate(turnId)) return false;
      if (!entries.length) return true;
      const createdAt = new Date().toISOString();
      activeTurnCollectorRef.current = {
        turnId, turnNumber: (turnsRef.current[turnsRef.current.length - 1]?.number ?? 0) + 1,
        createdAt, part: 'input', inputMessages: [], outputMessages: [],
      };
      entries.forEach((entry) => {
        if (activeTurnCollectorRef.current) {
          activeTurnCollectorRef.current.part = entry.role === 'output' ? 'output' : 'input';
        }
        appendMessage(entry);
      });
      commitCollectedTurn(entries.map((entry) => entry.originalText).join('\n'), '', beforeNodes, beforeVariables,
        undefined, 'user', metadata);
      return true;
    } catch {
      activeTurnCollectorRef.current = null;
      nodesRef.current = beforeNodes;
      setNodes(beforeNodes);
      setWorkflowVariables(beforeVariables);
      setMessages(beforeMessages);
      setTurns(beforeTurns);
      setTurnCheckpoints(beforeCheckpoints);
      return false;
    }
  }

  return {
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
  };
}

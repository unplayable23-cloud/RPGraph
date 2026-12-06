import { stripFontTags, stripVisualStorytellingBlocks } from '../chat/textRendering';
import type { NodeLlmApi } from '../llm/NodeLlmApi';
import type { RpStorybookCharacterImage } from '../nodes/rp-storybook/model';
import type { MessageRecord } from '../types';
import { newAssistantCharacter, validateAssistantCharacter } from './assistant';
import { createCharacterContainer } from './creator';
import { isUnknownNumberIdentity } from './unknownNumbers';

/**
 * Offers people the story just invented as reusable NPC Library characters.
 *
 * The bar is deliberately high: NAMED and SPEAKS. Roleplay prose is full of
 * scenery people — "a security guard looks up from his paperback", "a woman in
 * a hairnet leans out" — and offering those turns the feature into a nuisance
 * that gets switched off. A named person with a line of dialogue is almost
 * always someone worth keeping.
 *
 * There is NO text-matching fallback, on purpose. The inventory extractor
 * shipped with one and it invented items from narration, including on turns
 * where the model had correctly reported nothing. A missed NPC costs one turn;
 * an invented one costs trust in the whole feature.
 */

export type NpcCandidateConfidence = 'high' | 'medium';

export interface NpcCandidate {
  name: string;
  spoke: boolean;
  description: string;
  appearance: string;
  confidence: NpcCandidateConfidence;
}

export interface TurnNpcCaptureContext {
  outputText: string;
  /** Storybook + library characters and previously refused names. */
  knownNames: string[];
  nodeLlm?: NodeLlmApi;
  connectionId?: string;
  notifySystem?: (level: 'info' | 'warning' | 'error', text: string) => void;
}

/** Case- and punctuation-insensitive key so "Officer Miller" and "officer  miller" are one person. */
export function normalizeCandidateName(name: string): string {
  return name
    .toLowerCase()
    .replace(/["'`’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export type NpcCaptureTurnMessage = Pick<
  MessageRecord,
  | 'phoneMessage'
  | 'phoneFrom'
  | 'phoneTo'
  | 'originalText'
  | 'socialDirectMessage'
  | 'embeddedPhoneMessages'
  | 'embeddedSocialMessages'
>;

function cleanNpcCaptureProse(text: string): string {
  return stripFontTags(stripVisualStorytellingBlocks(text))
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:details|summary|div|p|span|b|strong|i|em|u|small|mark|code|pre)\b[^>]*>/gi, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Builds the turn text inspected for newly introduced NPCs by combining cleaned
 * RP prose with any WhatsUp phone messages and social DMs emitted in this turn
 * (whether direct phone turns where `rpOutput` is empty, or embedded app blocks
 * that were stripped out of `rpOutput`).
 */
export function buildNpcCaptureTurnText(
  rpOutput: string,
  outputMessages: NpcCaptureTurnMessage[] = [],
): string {
  const sections: string[] = [];
  const cleanedProse = cleanNpcCaptureProse(rpOutput);
  if (cleanedProse) {
    sections.push(cleanedProse);
  }

  const seenMessages = new Set<string>();
  const messageLines: string[] = [];
  const pushMessage = (appLabel: string, from: string, to: string, body: string) => {
    const cleanBody = body.trim();
    if (!cleanBody) return;
    const cleanFrom = from.trim() || 'Unknown';
    const cleanTo = to.trim() || 'Recipient';
    const key = `${appLabel.toLowerCase()}|${cleanFrom.toLowerCase()}|${cleanTo.toLowerCase()}|${cleanBody}`;
    if (seenMessages.has(key)) return;
    seenMessages.add(key);
    messageLines.push(`[${appLabel}] ${cleanFrom} to ${cleanTo}: ${cleanBody}`);
  };

  for (const message of outputMessages) {
    if (message.phoneMessage && message.originalText?.trim()) {
      pushMessage('WhatsUp', message.phoneFrom ?? '', message.phoneTo ?? '', message.originalText);
    }
    if (message.socialDirectMessage?.text?.trim()) {
      pushMessage(
        message.socialDirectMessage.app,
        message.socialDirectMessage.from,
        message.socialDirectMessage.to,
        message.socialDirectMessage.text,
      );
    }
    for (const embedded of message.embeddedPhoneMessages ?? []) {
      pushMessage('WhatsUp', embedded.from, embedded.to, embedded.message);
    }
    for (const embedded of message.embeddedSocialMessages ?? []) {
      pushMessage(embedded.app, embedded.from, embedded.to, embedded.message);
    }
  }

  if (messageLines.length > 0) {
    sections.push(messageLines.join('\n'));
  }
  return sections.join('\n\n');
}

export function buildNpcCapturePrompt(outputText: string, knownNames: string[]): string {
  const known = knownNames.length > 0 ? knownNames.join(', ') : '(none)';
  const cleanedTurn = cleanNpcCaptureProse(outputText);
  return `You identify people worth saving as reusable characters from one roleplay turn.

Return ONLY people who are BOTH:
1. Referred to by a proper name (for example "Officer Miller", "Shane", "Mrs. Kovac", "Byron Castella"). A description such as "a security guard", "the bus driver" or "a woman in a hairnet" is NOT a name, and a raw phone number like "+13305550184" is NOT a name.
2. Given at least one line of spoken dialogue OR a direct phone/chat message (such as a WhatsUp text or social DM) in this turn.

Unknown phone numbers: if someone texts from an unknown phone number and identifies themselves by name in the message (for example "[WhatsUp] +13305550184 to ...: It's Byron Castella"), return their real name ("Byron Castella"), never the phone number.

Already known — never return these: ${known}
Anyone NOT listed above is NOT yet saved — include them when both rules hold, even if the story treats them as an old acquaintance or they previously texted from an unknown number.

Return high confidence only when both rules clearly hold. If nobody qualifies, return an empty list. An empty list is a correct and common answer; never pad it.

Turn text:
${cleanedTurn}

Reply with JSON only:
{"candidates":[{"name":"Officer Miller","spoke":true,"description":"Parole officer at the county APA. Methodical, level voice.","appearance":"Short grey hair, navy polo with a county badge, reading glasses on a cord.","confidence":"high"}]}`;
}

function candidateFromRecord(value: unknown): NpcCandidate | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!name) return undefined;
  return {
    name,
    spoke: record.spoke === true || record.spoke === 'true',
    description: typeof record.description === 'string' ? record.description.trim() : '',
    appearance: typeof record.appearance === 'string' ? record.appearance.trim() : '',
    confidence: record.confidence === 'medium' ? 'medium' : 'high',
  };
}

/** `undefined` means the reply could not be read at all, which is NOT the same as "nobody qualified". */
export function parseNpcCandidates(replyText: string): NpcCandidate[] | undefined {
  const start = replyText.indexOf('{');
  const end = replyText.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    const parsed = JSON.parse(replyText.slice(start, end + 1)) as { candidates?: unknown };
    if (!Array.isArray(parsed.candidates)) return undefined;
    return parsed.candidates
      .map(candidateFromRecord)
      .filter((candidate): candidate is NpcCandidate => candidate !== undefined);
  } catch {
    return undefined;
  }
}

export function filterNpcCandidates(candidates: NpcCandidate[], knownNames: string[]): NpcCandidate[] {
  const known = new Set(knownNames.map(normalizeCandidateName).filter(Boolean));
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    // Silence beats noise: anything short of a confident, named, speaking
    // person is dropped rather than put in front of the player.
    if (!candidate.spoke || candidate.confidence !== 'high') return false;
    if (isUnknownNumberIdentity(candidate.name)) return false;
    const key = normalizeCandidateName(candidate.name);
    if (!key || known.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function detectTurnNpcCandidates(ctx: TurnNpcCaptureContext): Promise<NpcCandidate[]> {
  const { outputText, knownNames, nodeLlm, connectionId, notifySystem } = ctx;
  if (!outputText.trim() || !nodeLlm || !connectionId) return [];

  let reply: string;
  try {
    const completion = await nodeLlm.complete({
      connectionId,
      nodeId: 'npc-capture-detector',
      label: 'NPC Capture Detection',
      prompt: buildNpcCapturePrompt(outputText, knownNames),
      fastTask: true,
    });
    reply = completion.text;
  } catch (error) {
    notifySystem?.(
      'warning',
      `NPC detection failed (${error instanceof Error ? error.message : String(error)}). No characters were suggested for this turn.`,
    );
    return [];
  }

  const parsed = parseNpcCandidates(reply);
  if (parsed === undefined) {
    notifySystem?.('warning', 'NPC detection returned no readable JSON. No characters were suggested for this turn.');
    return [];
  }
  return filterNpcCandidates(parsed, knownNames);
}

/**
 * Builds a concise portrait generation prompt seeded from the detected NPC's
 * appearance (falling back to description when appearance is empty).
 */
export function buildNpcPortraitPrompt(candidate: NpcCandidate): string {
  const details = candidate.appearance.trim() || candidate.description.trim();
  return [
    `Character portrait of ${candidate.name.trim()}.`,
    details,
    'Head-and-shoulders portrait, clear face, natural lighting, sharp focus.',
  ]
    .filter(Boolean)
    .join(' ');
}

export interface SaveNpcCandidateOptions {
  portrait?: RpStorybookCharacterImage;
  overwrite?: boolean;
  npcSetId?: string;
}

export interface SaveNpcWithOptionalPortraitOptions {
  portrait?: RpStorybookCharacterImage;
  npcSetId?: string;
  generatePortrait?: (candidate: NpcCandidate) => Promise<RpStorybookCharacterImage | undefined>;
  notifySystem?: (level: 'info' | 'warning' | 'error', text: string) => void;
}

export interface SaveNpcWithOptionalPortraitResult {
  saved: boolean;
  portraitAttached: boolean;
  portraitError?: string;
}

function buildNpcCandidateCharacter(
  candidate: NpcCandidate,
  portrait?: RpStorybookCharacterImage,
  existingId?: string,
) {
  const base = newAssistantCharacter();
  const character = {
    ...base,
    ...(existingId ? { id: existingId } : {}),
    name: candidate.name,
    description: [candidate.description, candidate.appearance].filter(Boolean).join('\n\n'),
    ...(portrait
      ? {
          images: [portrait],
          profileImage: { imageId: portrait.id, dataUrl: portrait.dataUrl },
        }
      : {}),
  };
  validateAssistantCharacter(character);
  return character;
}

async function saveNpcCandidateRecord(
  candidate: NpcCandidate,
  options: SaveNpcCandidateOptions = {},
): Promise<{ characterId: string; fileName?: string }> {
  const bridge = window.rpgraph;
  if (!bridge?.saveCharacter) {
    throw new Error('Saving characters is unavailable in this build.');
  }

  const character = buildNpcCandidateCharacter(candidate, options.portrait);

  const npcSetArg =
    options.npcSetId && options.npcSetId !== 'default' ? ([options.npcSetId] as const) : [];
  const saved = await bridge.saveCharacter(
    candidate.name,
    createCharacterContainer(character),
    'plain',
    '',
    options.overwrite ?? false,
    'npc-characters',
    ...npcSetArg,
  );
  const fileName =
    saved && typeof saved === 'object' && typeof saved.fileName === 'string' && saved.fileName.trim()
      ? saved.fileName.trim()
      : undefined;
  return { characterId: character.id, fileName };
}

/**
 * Writes one accepted candidate into the NPC Library folder.
 *
 * `overwrite: false` by default — the library is the player's own curated
 * folder, so a name clash is reported rather than silently replacing work.
 */
export async function saveNpcCandidateToLibrary(
  candidate: NpcCandidate,
  options: SaveNpcCandidateOptions = {},
): Promise<string> {
  const { characterId } = await saveNpcCandidateRecord(candidate, options);
  return characterId;
}

/**
 * Saves an NPC candidate to the library, optionally attaching a prepared
 * portrait or generating one after the character is safely written.
 *
 * The character is always saved first (`overwrite: false`). If portrait
 * generation fails, the saved character remains intact and the failure is
 * reported as a non-fatal warning.
 */
export async function saveNpcCandidateWithOptionalPortrait(
  candidate: NpcCandidate,
  options: SaveNpcWithOptionalPortraitOptions = {},
): Promise<SaveNpcWithOptionalPortraitResult> {
  if (options.portrait) {
    await saveNpcCandidateRecord(candidate, {
      portrait: options.portrait,
      overwrite: false,
      npcSetId: options.npcSetId,
    });
    return { saved: true, portraitAttached: true };
  }

  const { characterId: savedCharacterId, fileName: savedFileName } = await saveNpcCandidateRecord(
    candidate,
    {
      overwrite: false,
      npcSetId: options.npcSetId,
    },
  );
  if (!options.generatePortrait) {
    return { saved: true, portraitAttached: false };
  }

  try {
    const portrait = await options.generatePortrait(candidate);
    if (!portrait) {
      return { saved: true, portraitAttached: false };
    }
    const bridge = window.rpgraph;
    if (!bridge?.saveCharacter) {
      throw new Error('Saving characters is unavailable in this build.');
    }
    const updated = buildNpcCandidateCharacter(candidate, portrait, savedCharacterId);
    const npcSetArg =
      options.npcSetId && options.npcSetId !== 'default' ? ([options.npcSetId] as const) : [];
    await bridge.saveCharacter(
      savedFileName ?? candidate.name,
      createCharacterContainer(updated),
      'plain',
      '',
      true,
      'npc-characters',
      ...npcSetArg,
    );
    return { saved: true, portraitAttached: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    options.notifySystem?.(
      'warning',
      `Saved ${candidate.name} to the NPC Library, but portrait generation failed (${message}).`,
    );
    return { saved: true, portraitAttached: false, portraitError: message };
  }
}

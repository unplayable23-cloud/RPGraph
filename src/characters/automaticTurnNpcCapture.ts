import { stripFontTags, stripVisualStorytellingBlocks } from '../chat/textRendering';
import type { NodeLlmApi } from '../llm/NodeLlmApi';
import type { RpStorybookCharacterImage } from '../nodes/rp-storybook/model';
import type { MessageRecord } from '../types';
import { newAssistantCharacter, validateAssistantCharacter } from './assistant';
import { createCharacterContainer } from './creator';
import { isUnknownNumberIdentity, unknownNumberAccountId } from './unknownNumbers';
import type { StorySocialFollowProposal } from './storySocialFollows';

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

type NpcCandidateConfidence = 'high' | 'medium';

export interface NpcCandidate {
  name: string;
  spoke: boolean;
  description: string;
  appearance: string;
  confidence: NpcCandidateConfidence;
}

interface StoryContactProposal {
  ownerName: string;
  contactName: string;
  phoneNumber?: string;
  reciprocal: boolean;
  confidence: NpcCandidateConfidence;
}

interface NumberIntroductionProposal {
  ownerName: string;
  characterName: string;
  phoneNumber: string;
  confidence: NpcCandidateConfidence;
}

export interface TurnNpcCaptureAnalysis {
  candidates: NpcCandidate[];
  contacts: StoryContactProposal[];
  numberIntroductions: NumberIntroductionProposal[];
  socialFollows: StorySocialFollowProposal[];
}

export interface TurnNpcCaptureContext {
  outputText: string;
  inputText?: string;
  /** Storybook + library characters and previously refused names. */
  knownNames: string[];
  /** Characters in this story, used to identify who acquired whose number. */
  storyCharacters?: string[];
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

export function buildNpcCapturePrompt(outputText: string, knownNames: string[], storyCharacters: string[] = [], inputText = ''): string {
  const known = knownNames.length > 0 ? knownNames.join(', ') : '(none)';
  const cast = storyCharacters.length > 0 ? storyCharacters.join(', ') : '(none)';
  const cleanedTurn = cleanNpcCaptureProse(outputText);
  return `You identify people worth saving as reusable characters from one roleplay turn.

Return ONLY people who are BOTH:
1. Referred to by a proper name (for example "Officer Miller", "Shane", "Mrs. Kovac", "Byron Castella"). A description such as "a security guard", "the bus driver" or "a woman in a hairnet" is NOT a name, and a raw phone number like "+13305550184" is NOT a name.
2. Given at least one line of spoken dialogue OR a direct phone/chat message (such as a WhatsUp text or social DM) in this turn.

Unknown phone numbers: if someone texts from an unknown phone number and identifies themselves by name in the message (for example "[WhatsUp] +13305550184 to ...: It's Byron Castella"), return their real name ("Byron Castella"), never the phone number.

Already known — never return these: ${known}
Anyone NOT listed above is NOT yet saved — include them when both rules hold, even if the story treats them as an old acquaintance or they previously texted from an unknown number.

Return high confidence only when both rules clearly hold. If nobody qualifies, return an empty list. An empty list is a correct and common answer; never pad it.

Also track WhatsUp contacts learned in this turn. The story's tracked characters are: ${cast}
Return a contact only when the turn clearly establishes that a character obtained another person's phone number/contact, including finding a public listing (for example, looking up a place on a map and finding the owner's number there). Do not treat vague plans, thoughts, or searches that find no number as contact acquisition. Use exact full names from the tracked cast for ownerName and use the person's known name for contactName when available. People and businesses outside the cast count too, but only under a proper name, never a description. Include phoneNumber only when its digits appear in this turn; otherwise leave phoneNumber out and still return the contact. Never make up digits. Set reciprocal true only when the story clearly says both people exchanged numbers.

When a phone number texts and identifies who they are, also add a numberIntroductions entry with the exact number, their name, and the tracked character who received the message. Include known and new characters. Do not infer an identity from a number alone. Only include high confidence entries.

Also track explicit one-way social media follows and unfollows on Fotogram ("fotogram") and OnlyFriends ("onlyfriends") between tracked characters (${cast}) that actually happened in this turn:
- Use exact full names from the tracked cast for followerName and targetName.
- Return a socialFollows entry ONLY when the turn explicitly states that one tracked character followed/subscribed to, or unfollowed, another tracked character on Fotogram or OnlyFriends.
- Looking at, browsing, scrolling, liking, commenting on, or messaging someone's profile is NOT following — do NOT return an entry for viewing or scrolling a profile.
- Follows are strictly one-way ("followerName" -> "targetName"). Only include both directions if the turn explicitly says both people followed each other.
- Never return MatchMe, never invent handles or strangers outside the tracked cast, and only include high confidence entries.

Player action (context for contact/follow changes only; do not suggest characters based only on this):
${inputText || '(none)'}

Story response and app messages:
${cleanedTurn}

Reply with JSON only:
{"candidates":[{"name":"Officer Miller","spoke":true,"description":"Parole officer at the county APA. Methodical, level voice.","appearance":"Short grey hair, navy polo with a county badge, reading glasses on a cord.","confidence":"high"}],"contacts":[{"ownerName":"Dana Wells","contactName":"Harbor Books","reciprocal":false,"confidence":"high"}],"numberIntroductions":[{"ownerName":"Dana Wells","characterName":"Byron Castella","phoneNumber":"+1 330 555 0184","confidence":"high"}],"socialFollows":[{"followerName":"Dana Wells","targetName":"Maya Lin","app":"fotogram","action":"follow","confidence":"high"}]}`;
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

function parseHighConfidenceContacts(value: unknown): StoryContactProposal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const ownerName = typeof record.ownerName === 'string' ? record.ownerName.trim() : '';
    const contactName = typeof record.contactName === 'string' ? record.contactName.trim() : '';
    const phoneNumber = typeof record.phoneNumber === 'string' && isUnknownNumberIdentity(record.phoneNumber)
      ? unknownNumberAccountId(record.phoneNumber) : undefined;
    if (!ownerName || !contactName || record.confidence !== 'high') return [];
    return [{ ownerName, contactName, phoneNumber, reciprocal: record.reciprocal === true, confidence: 'high' as const }];
  });
}

function parseNumberIntroductions(value: unknown): NumberIntroductionProposal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const ownerName = typeof record.ownerName === 'string' ? record.ownerName.trim() : '';
    const characterName = typeof record.characterName === 'string' ? record.characterName.trim() : '';
    const rawNumber = typeof record.phoneNumber === 'string' ? record.phoneNumber.trim() : '';
    if (!ownerName || !characterName || !isUnknownNumberIdentity(rawNumber) || record.confidence !== 'high') return [];
    return [{ ownerName, characterName, phoneNumber: unknownNumberAccountId(rawNumber), confidence: 'high' as const }];
  });
}

function parseSocialFollows(value: unknown): StorySocialFollowProposal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const followerName = typeof record.followerName === 'string' ? record.followerName.trim() : '';
    const targetName = typeof record.targetName === 'string' ? record.targetName.trim() : '';
    const appRaw = typeof record.app === 'string' ? record.app.trim().toLowerCase() : '';
    const actionRaw = typeof record.action === 'string' ? record.action.trim().toLowerCase() : '';
    const app = appRaw === 'fotogram' || appRaw === 'onlyfriends' ? appRaw : null;
    const action = actionRaw === 'follow' || actionRaw === 'unfollow' ? actionRaw : null;
    if (!followerName || !targetName || !app || !action || record.confidence !== 'high') return [];
    return [{ followerName, targetName, app, action, confidence: 'high' as const }];
  });
}

export function parseTurnNpcCaptureAnalysis(replyText: string, contextText = ''): TurnNpcCaptureAnalysis | undefined {
  const start = replyText.indexOf('{');
  const end = replyText.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    const parsed = JSON.parse(replyText.slice(start, end + 1)) as Record<string, unknown>;
    if (!Array.isArray(parsed.candidates)) return undefined;
    const mentionedNumbers = new Set(
      (contextText.match(/\+?\(?[0-9][0-9 ()\-.]{5,}[0-9]/g) ?? [])
        .filter(isUnknownNumberIdentity)
        .map(unknownNumberAccountId),
    );
    /** The number as the turn wrote it; a country code may be present on one side only. */
    const mentionedNumber = (number: string | undefined) => {
      if (!number || mentionedNumbers.has(number)) return number;
      const digits = number.slice(1);
      return [...mentionedNumbers].find((entry) => Math.abs(entry.length - number.length) <= 3 &&
        (entry.endsWith(digits) || digits.endsWith(entry.slice(1))));
    };
    return {
      candidates: parsed.candidates.map(candidateFromRecord)
        .filter((candidate): candidate is NpcCandidate => candidate !== undefined),
      // Made-up digits cost the contact its number, never the contact itself.
      contacts: parseHighConfidenceContacts(parsed.contacts).map((entry) => {
        const mentioned = mentionedNumber(entry.phoneNumber);
        return { ...entry, phoneNumber: mentioned && mentioned.length < entry.phoneNumber!.length ? entry.phoneNumber : mentioned };
      }),
      // The thread is stored under the number exactly as it texted.
      numberIntroductions: parseNumberIntroductions(parsed.numberIntroductions).flatMap((entry) => {
        const phoneNumber = mentionedNumber(entry.phoneNumber);
        return phoneNumber ? [{ ...entry, phoneNumber }] : [];
      }),
      socialFollows: parseSocialFollows(parsed.socialFollows),
    };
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

export async function detectTurnNpcAndContacts(ctx: TurnNpcCaptureContext): Promise<TurnNpcCaptureAnalysis> {
  const { outputText, knownNames, nodeLlm, connectionId, notifySystem } = ctx;
  const empty = { candidates: [], contacts: [], numberIntroductions: [], socialFollows: [] } satisfies TurnNpcCaptureAnalysis;
  if (!outputText.trim() || !nodeLlm || !connectionId) return empty;

  let reply: string;
  try {
    const completion = await nodeLlm.complete({
      connectionId,
      nodeId: 'npc-capture-detector',
      label: 'NPC Capture Detection',
      prompt: buildNpcCapturePrompt(outputText, knownNames, ctx.storyCharacters, ctx.inputText),
      fastTask: true,
    });
    reply = completion.text;
  } catch (error) {
    notifySystem?.(
      'warning',
      `NPC detection failed (${error instanceof Error ? error.message : String(error)}). No characters were suggested for this turn.`,
    );
    return empty;
  }

  const parsed = parseTurnNpcCaptureAnalysis(reply, `${ctx.inputText ?? ''}\n${outputText}`);
  if (parsed === undefined) {
    notifySystem?.('warning', 'Turn character/contact analysis returned no readable JSON. No suggestions were applied.');
    return empty;
  }
  return { ...parsed, candidates: filterNpcCandidates(parsed.candidates, knownNames) };
}

export async function detectTurnNpcCandidates(ctx: TurnNpcCaptureContext): Promise<NpcCandidate[]> {
  return (await detectTurnNpcAndContacts(ctx)).candidates;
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
  characterId: string;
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
    const { characterId } = await saveNpcCandidateRecord(candidate, {
      portrait: options.portrait,
      overwrite: false,
      npcSetId: options.npcSetId,
    });
    return { saved: true, portraitAttached: true, characterId };
  }

  const { characterId: savedCharacterId, fileName: savedFileName } = await saveNpcCandidateRecord(
    candidate,
    {
      overwrite: false,
      npcSetId: options.npcSetId,
    },
  );
  if (!options.generatePortrait) {
    return { saved: true, portraitAttached: false, characterId: savedCharacterId };
  }

  try {
    const portrait = await options.generatePortrait(candidate);
    if (!portrait) {
      return { saved: true, portraitAttached: false, characterId: savedCharacterId };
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
    return { saved: true, portraitAttached: true, characterId: savedCharacterId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    options.notifySystem?.(
      'warning',
      `Saved ${candidate.name} to the NPC Library, but portrait generation failed (${message}).`,
    );
    return { saved: true, portraitAttached: false, characterId: savedCharacterId, portraitError: message };
  }
}

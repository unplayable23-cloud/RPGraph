import type { MessageRecord } from '../types';
import { isUnknownNumberIdentity } from './unknownNumbers';

/** A contact learned during a story turn. Stored on that turn so undo removes it. */
export type StoryContactAcquisition = {
  ownerCharacterId: string;
  contactName: string;
  contactAccountId: string;
  /** Set when the account belongs to a known or user-approved character. */
  targetCharacterId?: string;
  /** The story explicitly establishes that both people exchanged numbers. */
  reciprocal?: boolean;
  /** A number said who it is. This can be a lie, so the player may unlink it. */
  introduced?: boolean;
  /** The owner did not have this character on WhatsUp before. */
  addedContact?: boolean;
};

export function validStoryContactAcquisitions(value: unknown): value is StoryContactAcquisition[] {
  return value === undefined || (Array.isArray(value) && value.every((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const contact = entry as Record<string, unknown>;
    return typeof contact.ownerCharacterId === 'string' && !!contact.ownerCharacterId.trim() &&
      typeof contact.contactName === 'string' && !!contact.contactName.trim() &&
      typeof contact.contactAccountId === 'string' && !!contact.contactAccountId.trim() &&
      (contact.targetCharacterId === undefined || typeof contact.targetCharacterId === 'string') &&
      [contact.reciprocal, contact.introduced, contact.addedContact].every((flag) => flag === undefined || typeof flag === 'boolean');
  }));
}

type ContactCandidate = {
  ownerName: string;
  contactName: string;
  phoneNumber?: string;
  reciprocal?: boolean;
  introduced?: boolean;
};

type ContactCharacter = {
  sourceId: string;
  name: string;
  apps?: { whatsup?: { accountId?: string; enabled?: boolean } };
  relationships?: Array<{ characterId: string; apps: { whatsup?: boolean } }>;
};

/** Account of a contact whose number the story never spelled out; the form name-only contacts already use. */
const nameOnlyPrefix = 'whatsup:contact:';

function identityKey(value: string) {
  return value.toLocaleLowerCase().replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function uniqueNamedCharacter(characters: ContactCharacter[], name: string) {
  const key = identityKey(name);
  const matches = characters.filter((character) => identityKey(character.name) === key);
  return matches.length === 1 ? matches[0] : undefined;
}

/** "Earl" or "Pruitt" may mean Earl Pruitt, so it never becomes a separate contact. */
function looksLikeCastName(characters: ContactCharacter[], name: string) {
  const words = identityKey(name).split(' ');
  return characters.some((character) => {
    const castWords = identityKey(character.name).split(' ');
    return words.every((word) => castWords.includes(word));
  });
}

function accountId(character: ContactCharacter) {
  return character.apps?.whatsup?.accountId || `character:${character.sourceId}:whatsup`;
}

/**
 * Who each learned account belongs to now. The latest name wins, but a bare name
 * never replaces a known character. Once the number behind a name-only contact
 * is learned, the name-only entry steps aside.
 */
export function currentStoryContacts(messages: MessageRecord[]): StoryContactAcquisition[] {
  const byAccount = new Map<string, StoryContactAcquisition>();
  for (const message of messages) {
    for (const contact of message.storyContactAcquisitions ?? []) {
      if (byAccount.get(contact.contactAccountId)?.targetCharacterId && !contact.targetCharacterId) continue;
      byAccount.set(contact.contactAccountId, contact);
    }
  }
  const current = [...byAccount.values()];
  const numbered = new Set(current.filter((contact) => !contact.contactAccountId.startsWith(nameOnlyPrefix))
    .map((contact) => identityKey(contact.contactName)));
  return current.filter((contact) => !contact.contactAccountId.startsWith(nameOnlyPrefix) ||
    !numbered.has(identityKey(contact.contactName)));
}

/** Convert high confidence model proposals to stable, validated story contacts. Known contacts are left out. */
export function resolveStoryContactProposals(
  proposals: ContactCandidate[],
  characters: ContactCharacter[],
  messages: MessageRecord[] = [],
): StoryContactAcquisition[] {
  const current = currentStoryContacts(messages);
  const learned = messages.flatMap((message) => message.storyContactAcquisitions ?? []);
  const result: StoryContactAcquisition[] = [];
  const add = (owner: ContactCharacter, contact: { name: string; accountId: string; target?: ContactCharacter },
    flags: Pick<ContactCandidate, 'reciprocal' | 'introduced'>) => {
    const { target } = contact;
    const hasContact = !!target && !!owner.relationships?.some((entry) =>
      entry.characterId === target.sourceId && entry.apps.whatsup);
    if (target && hasContact && contact.accountId === accountId(target)) return;
    const same = (entry: StoryContactAcquisition) => entry.contactAccountId === contact.accountId &&
      entry.targetCharacterId === target?.sourceId && identityKey(entry.contactName) === identityKey(contact.name);
    if (current.some(same) && learned.some((entry) => same(entry) && entry.ownerCharacterId === owner.sourceId)) return;
    const existing = result.find((entry) => same(entry) && entry.ownerCharacterId === owner.sourceId);
    if (existing) {
      if (flags.reciprocal) existing.reciprocal = true;
      return;
    }
    result.push({
      ownerCharacterId: owner.sourceId,
      contactName: contact.name,
      contactAccountId: contact.accountId,
      ...(target ? { targetCharacterId: target.sourceId } : {}),
      ...(flags.reciprocal ? { reciprocal: true } : {}),
      ...(flags.introduced ? { introduced: true } : {}),
      ...(target && !hasContact ? { addedContact: true } : {}),
    });
  };

  for (const proposal of proposals) {
    const owner = uniqueNamedCharacter(characters, proposal.ownerName);
    const name = proposal.contactName.trim();
    if (!owner || !name || owner.apps?.whatsup?.enabled === false) continue;
    const target = uniqueNamedCharacter(characters, name);
    if (target === owner || target?.apps?.whatsup?.enabled === false) continue;
    // The introduction already covers this person; a second entry would survive an unlink.
    if (!proposal.introduced && result.some((entry) => entry.introduced &&
      entry.ownerCharacterId === owner.sourceId && identityKey(entry.contactName) === identityKey(name))) continue;
    if (target) {
      add(owner, { name: target.name, accountId: proposal.phoneNumber ?? accountId(target), target }, proposal);
      if (proposal.reciprocal) {
        add(target, { name: owner.name, accountId: accountId(owner), target: owner }, { reciprocal: true });
      }
      continue;
    }
    if (!proposal.phoneNumber && (isUnknownNumberIdentity(name) || looksLikeCastName(characters, name))) continue;
    const contactAccountId = proposal.phoneNumber ??
      current.find((entry) => identityKey(entry.contactName) === identityKey(name))?.contactAccountId ??
      `${nameOnlyPrefix}${encodeURIComponent(name)}`;
    add(owner, { name, accountId: contactAccountId }, proposal);
  }
  return result;
}

export function linkAcceptedNpcToContacts(
  acquisitions: StoryContactAcquisition[],
  characterName: string,
  characterId: string,
  characters: ContactCharacter[],
) {
  const key = identityKey(characterName);
  const ownerById = new Map(characters.map((character) => [character.sourceId, character]));
  const result = [...acquisitions];
  for (let index = 0; index < result.length; index += 1) {
    const acquisition = result[index];
    if (identityKey(acquisition.contactName) !== key || acquisition.targetCharacterId) continue;
    result[index] = { ...acquisition, targetCharacterId: characterId, addedContact: true };
    if (!acquisition.reciprocal) continue;
    const owner = ownerById.get(acquisition.ownerCharacterId);
    if (!owner) continue;
    const reverse: StoryContactAcquisition = {
      ownerCharacterId: characterId,
      contactName: owner.name,
      contactAccountId: accountId(owner),
      targetCharacterId: owner.sourceId,
      reciprocal: true,
      addedContact: true,
    };
    if (!result.some((entry) => entry.ownerCharacterId === reverse.ownerCharacterId &&
      entry.contactAccountId === reverse.contactAccountId && entry.targetCharacterId === reverse.targetCharacterId)) {
      result.push(reverse);
    }
  }
  return result;
}

/**
 * Take back "this number is Byron". Besides dropping the link, texts sent since then
 * return to the number, unless the owner already had that character before.
 */
export function unlinkIntroducedNumber(
  messages: MessageRecord[], contactAccountId: string, characters: ContactCharacter[],
) {
  const isLink = (contact: StoryContactAcquisition) => contact.introduced === true && contact.contactAccountId === contactAccountId;
  const byId = new Map(characters.map((character) => [character.sourceId, character]));
  const removed: StoryContactAcquisition[] = [];
  const pairs: Array<{ owner: string; target: string }> = [];
  const next = messages.map((message) => {
    const links = (message.storyContactAcquisitions ?? []).filter(isLink);
    for (const link of links) {
      removed.push(link);
      const owner = byId.get(link.ownerCharacterId);
      const target = byId.get(link.targetCharacterId ?? '');
      if (owner && target && link.addedContact) pairs.push({ owner: accountId(owner), target: accountId(target) });
    }
    const unlinked = links.length ? { ...message,
      storyContactAcquisitions: message.storyContactAcquisitions!.filter((contact) => !isLink(contact)) } : message;
    if (message.phoneMessage && pairs.some(({ owner, target }) =>
      message.phoneFromAccountId === target && message.phoneToAccountId === owner)) {
      return { ...unlinked, phoneFromAccountId: contactAccountId, phoneFrom: contactAccountId,
        speakerName: contactAccountId, speakerNames: [contactAccountId] };
    }
    if (message.phoneMessage && pairs.some(({ owner, target }) =>
      message.phoneToAccountId === target && message.phoneFromAccountId === owner)) {
      return { ...unlinked, phoneToAccountId: contactAccountId, phoneTo: contactAccountId };
    }
    return unlinked;
  });
  return { messages: next, removed };
}

import { describe, expect, it } from 'vitest';
import type { StorybookCharacter } from '../storybook/runtime';
import { phoneRuntimeCharactersFromMessages } from '../chat/phoneCharacters';
import { phoneImagesWithCurrentSenders, phoneMessagesWithCurrentNames } from '../chat/phoneIdentity';
import { phoneConversationInfoFromMessages, phoneConversationKey } from '../data-management/selectors';
import { resolveWhatsUpMessageParticipants, resolveWhatsUpRecipient } from './messageIdentity';
import { linkAcceptedNpcToContacts, resolveStoryContactProposals, unlinkIntroducedNumber } from './storyContacts';
import type { MessageRecord } from '../types';

const randy = {
  id: 'randy', sourceId: 'randy', storybookNodeId: 'book', name: 'Randy Rorke', label: 'Randy Rorke',
  profile: { name: 'Randy Rorke', description: '', personality: '', speechStyle: '', role: '' },
  phoneSettings: { wallpaperId: 'wallpaper-1' }, banking: {}, social: {},
  apps: { whatsup: { accountId: 'randy-phone', enabled: true, bio: '' } },
} as unknown as StorybookCharacter;
const earl = {
  ...randy, id: 'earl', sourceId: 'earl', name: 'Earl Pruitt', label: 'Earl Pruitt',
  profile: { ...randy.profile, name: 'Earl Pruitt' }, apps: { whatsup: { accountId: 'earl-phone', enabled: true, bio: '' } },
} as StorybookCharacter;

describe('story-learned WhatsUp contacts', () => {
  it('resolves cast contacts and number-only contacts, and honors reciprocal exchanges', () => {
    expect(resolveStoryContactProposals([
      { ownerName: 'Randy Rorke', contactName: 'Earl Pruitt', reciprocal: false },
      { ownerName: 'Randy Rorke', contactName: "Joe's Garage", phoneNumber: '+13305550184' },
      { ownerName: 'Randy Rorke', contactName: 'Earl Pruitt', reciprocal: true },
    ], [randy, earl])).toEqual([
      { ownerCharacterId: 'randy', contactName: 'Earl Pruitt', contactAccountId: 'earl-phone', targetCharacterId: 'earl', reciprocal: true, addedContact: true },
      { ownerCharacterId: 'randy', contactName: "Joe's Garage", contactAccountId: '+13305550184' },
      { ownerCharacterId: 'earl', contactName: 'Randy Rorke', contactAccountId: 'randy-phone', targetCharacterId: 'randy', reciprocal: true, addedContact: true },
    ]);
  });

  it('keeps an unrecognized service as a simple WhatsUp contact that can be addressed by name', () => {
    const acquisition = { ownerCharacterId: 'randy', contactName: "Joe's Garage", contactAccountId: '+13305550184' };
    const history: MessageRecord[] = [{ id: 1, role: 'output', originalText: 'Found the listing.', storyContactAcquisitions: [acquisition] }];
    const runtime = phoneRuntimeCharactersFromMessages([randy], history);
    expect(runtime.find((character) => character.name === "Joe's Garage")).toMatchObject({
      temporaryPhone: true, contactOwnerIds: ['randy'], apps: { whatsup: { accountId: '+13305550184' } },
    });
    expect(resolveWhatsUpMessageParticipants([randy], history, { from: 'Randy Rorke', to: "Joe's Garage" }).to).toMatchObject({
      name: "Joe's Garage", accountId: '+13305550184',
    });
  });

  it('merges an unknown-number thread into an NPC after the user accepts that NPC', () => {
    const unknown = '+13305550184';
    const received: MessageRecord = { id: 1, role: 'output', originalText: 'Hi, it is Byron.', channel: 'phone', phoneMessage: true,
      phoneFrom: unknown, phoneTo: 'Randy Rorke', phoneFromAccountId: unknown, phoneToAccountId: 'randy-phone' };
    const event: MessageRecord = { id: 2, role: 'output', originalText: 'I am Byron Castella.', storyContactAcquisitions: [{
      ownerCharacterId: 'randy', contactName: 'Byron Castella', contactAccountId: unknown,
    }] };
    const byron = { ...earl, id: 'byron', sourceId: 'byron', name: 'Byron Castella', label: 'Byron Castella',
      profile: { ...earl.profile, name: 'Byron Castella' } };
    const linkedEvent = { ...event, storyContactAcquisitions: linkAcceptedNpcToContacts(
      event.storyContactAcquisitions!, 'Byron Castella', 'byron', [randy, earl],
    ) };
    const projected = phoneMessagesWithCurrentNames([received, linkedEvent], [randy, byron]);
    expect(projected[0].phoneFrom).toBe('Byron Castella');
    expect(phoneConversationInfoFromMessages(projected, {}).get(phoneConversationKey('Randy Rorke', 'Byron Castella'))?.latestId).toBe(1);
    expect(linkedEvent.storyContactAcquisitions?.[0].targetCharacterId).toBe('byron');
    expect(phoneImagesWithCurrentSenders([{
      id: 'photo', name: 'photo.jpg', mimeType: 'image/jpeg', size: 1,
      dataUrl: 'data:image/jpeg;base64,AA==', receivedFrom: unknown, receivedFromAccountId: unknown,
    }], [randy, byron], [linkedEvent])[0].receivedFrom).toBe('Byron Castella');
  });

  const number = '+13305550184';
  const text = (id: number, from: [string, string], to: [string, string]): MessageRecord => ({ id, role: 'output', originalText: 'Hey',
    channel: 'phone', phoneMessage: true, phoneFrom: from[0], phoneTo: to[0], phoneFromAccountId: from[1], phoneToAccountId: to[1] });
  const learned = (id: number, contactName: string, extra = {}): MessageRecord => ({ id, role: 'output', originalText: 'Story',
    storyContactAcquisitions: [{ ownerCharacterId: 'randy', contactName, contactAccountId: number, ...extra }] });
  const listed = (messages: MessageRecord[], cast = [randy]) =>
    phoneRuntimeCharactersFromMessages(cast, phoneMessagesWithCurrentNames(messages, cast)).map((character) => character.name);

  it('lists a learned contact once, before and after texting, and renames a number that introduced itself', () => {
    expect(listed([learned(1, "Joe's Garage")])).toEqual(['Randy Rorke', "Joe's Garage"]);
    expect(listed([learned(1, "Joe's Garage"), text(2, ['Randy Rorke', 'randy-phone'], ["Joe's Garage", number])]))
      .toEqual(['Randy Rorke', "Joe's Garage"]);
    expect(listed([text(1, [number, number], ['Randy Rorke', 'randy-phone']), learned(2, 'Byron Castella', { introduced: true })]))
      .toEqual(['Randy Rorke', 'Byron Castella']);
  });

  it('gives a renamed number one current owner that its old and new names still reach', () => {
    const history = [learned(1, "Joe's Garage"), learned(2, 'Joe Smith')];
    for (const identity of [number, "Joe's Garage", 'Joe Smith']) {
      expect(resolveWhatsUpRecipient([randy], history, identity)).toEqual({ name: 'Joe Smith', accountId: number });
    }
    expect(listed(history)).toEqual(['Randy Rorke', 'Joe Smith']);
    // A bare name heard later never replaces the confirmed character.
    const confirmed = [learned(1, 'Earl Pruitt', { targetCharacterId: 'earl' }), learned(2, 'Some Guy')];
    expect(resolveWhatsUpRecipient([randy, earl], confirmed, number)).toMatchObject({ name: 'Earl Pruitt', characterId: 'earl' });
  });

  it('keeps a business without digits and merges it once its number is known', () => {
    const [garage] = resolveStoryContactProposals([{ ownerName: 'Randy Rorke', contactName: "Joe's Garage" }], [randy, earl]);
    expect(garage).toEqual({ ownerCharacterId: 'randy', contactName: "Joe's Garage", contactAccountId: "whatsup:contact:Joe's%20Garage" });
    const history: MessageRecord[] = [{ id: 1, role: 'output', originalText: '', storyContactAcquisitions: [garage] }, learned(2, "Joe's Garage")];
    expect(listed(history)).toEqual(['Randy Rorke', "Joe's Garage"]);
    expect(resolveWhatsUpRecipient([randy], history, "Joe's Garage").accountId).toBe(number);
  });

  it('skips known contacts, partial cast names, self contacts and owners without WhatsUp', () => {
    const knows = { ...randy, relationships: [{ characterId: 'earl', description: '', apps: { whatsup: true } }] };
    const proposal = { ownerName: 'Randy Rorke', contactName: 'Earl Pruitt' };
    expect(resolveStoryContactProposals([proposal], [knows, earl])).toEqual([]);
    expect(resolveStoryContactProposals([{ ...proposal, contactName: 'Earl' }, { ...proposal, contactName: 'Randy Rorke' }], [randy, earl])).toEqual([]);
    const off = { ...randy, apps: { whatsup: { ...randy.apps!.whatsup!, enabled: false } } };
    expect(resolveStoryContactProposals([{ ...proposal, reciprocal: true }], [off, earl])).toEqual([]);
    expect(resolveStoryContactProposals([{ ownerName: 'Randy Rorke', contactName: "Joe's Garage", phoneNumber: number }], [randy],
      [learned(1, "Joe's Garage")])).toEqual([]);
  });

  it('unlinks a number that lied and returns the texts sent since then', () => {
    const proposals = [{ ownerName: 'Randy Rorke', contactName: 'Earl Pruitt', phoneNumber: number, introduced: true },
      { ownerName: 'Randy Rorke', contactName: 'Earl Pruitt' }];
    const acquisitions = resolveStoryContactProposals(proposals, [randy, earl]);
    expect(acquisitions).toHaveLength(1);
    const history = [text(1, [number, number], ['Randy Rorke', 'randy-phone']),
      { id: 2, role: 'output', originalText: '', storyContactAcquisitions: acquisitions } as MessageRecord,
      text(3, ['Randy Rorke', 'randy-phone'], ['Earl Pruitt', 'earl-phone'])];
    const linked = phoneRuntimeCharactersFromMessages([randy, earl], phoneMessagesWithCurrentNames(history, [randy, earl]));
    expect(linked.map((character) => [character.name, character.introducedNumber])).toEqual([['Randy Rorke', undefined], ['Earl Pruitt', number]]);
    const { messages, removed } = unlinkIntroducedNumber(history, number, [randy, earl]);
    expect(removed).toEqual(acquisitions);
    expect(messages[0]).toBe(history[0]);
    expect(messages[2]).toMatchObject({ phoneTo: number, phoneToAccountId: number, phoneFrom: 'Randy Rorke' });
    expect(phoneMessagesWithCurrentNames(messages, [randy, earl])[0].phoneFrom).toBe(number);
    // Someone Randy already knew keeps their own texts.
    const known = unlinkIntroducedNumber([learned(1, 'Earl Pruitt', { targetCharacterId: 'earl', introduced: true }), history[2]], number, [randy, earl]);
    expect(known.messages[1]).toBe(history[2]);
  });
});

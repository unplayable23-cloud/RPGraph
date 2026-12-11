import { describe, expect, it } from 'vitest';
import type { StorybookCharacter } from '../storybook/runtime';
import type { MessageRecord } from '../types';
import { buildSocialDirectory, socialConnectionIds, withSocialConnectionAdded } from '../chat/socialDirectory';
import { parseTurnNpcCaptureAnalysis } from './automaticTurnNpcCapture';
import { resolveStorySocialFollowProposals, withoutStoryUnfollows, withStorySocialFollows } from './storySocialFollows';

const character = (name: string, onlyfriendsUsername = '') => ({
  id: `node:${name}`,
  sourceId: name,
  storybookNodeId: 'node',
  name: `${name} Stone`,
  banking: { startBalance: 0 },
  social: { fotogramUsername: `${name.toLowerCase()}.pics`, onlyfriendsUsername },
  phoneSettings: {},
  profile: { description: '', personality: '', speechStyle: '' },
}) as unknown as StorybookCharacter;

const alex = character('Alex');
const mia = character('Mia', 'mia.after');
const cast = [alex, mia];
const { users } = buildSocialDirectory({ storyCharacters: cast, messages: [] });
const message = (id: number, follows: MessageRecord['storySocialFollows']): MessageRecord =>
  ({ id, role: 'output', originalText: '', includeInHistory: true, storySocialFollows: follows });
const follow = (action: 'follow' | 'unfollow', app: 'fotogram' | 'onlyfriends' = 'fotogram') =>
  ({ followerName: 'Alex Stone', targetName: 'Mia Stone', app, action, confidence: 'high' as const });

describe('story social follows', () => {
  it('follows one way, undoes with the message, and skips accounts that do not exist', () => {
    const changes = resolveStorySocialFollowProposals([follow('follow'), follow('follow')], cast, {}, users);
    expect(changes).toEqual([{ followerCharacterId: 'Alex', targetCharacterId: 'Mia', app: 'fotogram', action: 'follow' }]);
    const followed = withStorySocialFollows({}, [message(1, changes)], cast, users);
    expect(socialConnectionIds(followed, alex.id, 'fotogram', cast)).toHaveLength(1);
    expect(socialConnectionIds(followed, mia.id, 'fotogram', cast)).toHaveLength(0);
    expect(withStorySocialFollows({}, [], cast, users)).toEqual({});
    // Alex has no OnlyFriends account.
    expect(resolveStorySocialFollowProposals([follow('follow', 'onlyfriends')], cast, {}, users)).toEqual([]);
    expect(resolveStorySocialFollowProposals([follow('unfollow')], cast, {}, users)).toEqual([]);
  });

  it('hides a saved follow after a story unfollow until the player follows again', () => {
    const target = users.find((user) => user.characterId === mia.id)!;
    const saved = withSocialConnectionAdded({}, alex.id, 'fotogram', target.id);
    const changes = resolveStorySocialFollowProposals([follow('unfollow')], cast, saved, users);
    const history = [message(1, changes)];
    expect(socialConnectionIds(withStorySocialFollows(saved, history, cast, users), alex.id, 'fotogram', cast)).toHaveLength(0);
    const rewritten = withoutStoryUnfollows(history, cast, users, alex.id, 'fotogram', target.id);
    expect(rewritten).toHaveLength(1);
    expect(socialConnectionIds(withStorySocialFollows(saved, rewritten, cast, users), alex.id, 'fotogram', cast)).toHaveLength(1);
  });

  it('reads only clear Fotogram and OnlyFriends entries from the model reply', () => {
    const entry = { followerName: 'Alex Stone', targetName: 'Mia Stone', app: 'Fotogram', action: 'follow', confidence: 'high' };
    const analysis = parseTurnNpcCaptureAnalysis(JSON.stringify({ candidates: [], socialFollows: [
      entry, { ...entry, app: 'matchme' }, { ...entry, confidence: 'medium' }, { ...entry, action: 'like' },
    ] }));
    expect(analysis?.socialFollows).toEqual([follow('follow')]);
  });
});

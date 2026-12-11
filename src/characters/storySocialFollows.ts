import type { StorybookCharacter } from '../storybook/runtime';
import type { MessageRecord, SocialAppKind } from '../types';
import {
  resolveSocialDirectoryUser,
  socialConnectionIds,
  withSocialConnectionAdded,
  type SocialConnectionsByCharacter,
  type SocialDirectoryUser,
} from '../chat/socialDirectory';

type StorySocialFollowAction = 'follow' | 'unfollow';

export type StorySocialFollowProposal = {
  followerName: string;
  targetName: string;
  app: SocialAppKind;
  action: StorySocialFollowAction;
  confidence: 'high' | 'medium';
};

/** A directed one-way Fotogram or OnlyFriends follow/unfollow established during a story turn. */
export type StorySocialFollowChange = {
  followerCharacterId: string;
  targetCharacterId: string;
  app: SocialAppKind;
  action: StorySocialFollowAction;
};

export function validStorySocialFollows(value: unknown): value is StorySocialFollowChange[] {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.every((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
        const rec = entry as Record<string, unknown>;
        return (
          typeof rec.followerCharacterId === 'string' &&
          !!rec.followerCharacterId.trim() &&
          typeof rec.targetCharacterId === 'string' &&
          !!rec.targetCharacterId.trim() &&
          (rec.app === 'fotogram' || rec.app === 'onlyfriends') &&
          (rec.action === 'follow' || rec.action === 'unfollow')
        );
      }))
  );
}

function identityKey(value: string): string {
  return value
    .trim()
    .replace(/^@/, '')
    .toLocaleLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}_.-]+/gu, ' ')
    .trim();
}

function characterHasActiveSocialApp(character: StorybookCharacter, app: SocialAppKind): boolean {
  if (character.apps?.[app]?.enabled === false) {
    return false;
  }
  const handle =
    app === 'fotogram'
      ? character.social.fotogramUsername?.trim()
      : character.social.onlyfriendsUsername?.trim();
  return Boolean(character.apps?.[app]?.enabled || handle);
}

function resolveUniqueSocialCharacter(
  characters: StorybookCharacter[],
  rawNameOrHandle: string,
  app: SocialAppKind,
): StorybookCharacter | undefined {
  const key = identityKey(rawNameOrHandle);
  if (!key) return undefined;

  const byName = characters.filter((c) => identityKey(c.name) === key);
  if (byName.length === 1) return byName[0];

  const byHandle = characters.filter((c) => {
    const handle =
      app === 'fotogram' ? c.social.fotogramUsername : c.social.onlyfriendsUsername;
    return Boolean(handle && identityKey(handle) === key);
  });
  if (byHandle.length === 1) return byHandle[0];

  const byProfileName = characters.filter((c) => {
    const profileName = c.apps?.[app]?.profileName;
    return Boolean(profileName && identityKey(profileName) === key);
  });
  if (byProfileName.length === 1) return byProfileName[0];

  return undefined;
}

function withoutSocialConnectionForCharacter(
  connections: SocialConnectionsByCharacter,
  follower: StorybookCharacter,
  app: SocialAppKind,
  targetUser: SocialDirectoryUser,
): SocialConnectionsByCharacter {
  const followerKeys = [
    follower.id,
    follower.sourceId,
    ...(follower.identityAliases?.characterIds ?? []),
  ];
  const targetIdsToRemove = new Set([
    targetUser.id,
    ...(targetUser.aliases ?? []),
  ]);

  let changed = false;
  const next: SocialConnectionsByCharacter = { ...connections };
  for (const key of followerKeys) {
    const existing = next[key]?.[app];
    if (!existing?.length) continue;
    const filtered = existing.filter((id) => !targetIdsToRemove.has(id));
    if (filtered.length !== existing.length) {
      changed = true;
      next[key] = {
        ...next[key],
        [app]: filtered,
      };
    }
  }
  return changed ? next : connections;
}

/**
 * Replays timeline story follow/unfollow deltas onto a social connections map.
 * Because deltas live on timeline messages, undoing or regenerating a turn removes
 * that turn's message and automatically restores prior follows (including authored ones).
 */
export function withStorySocialFollows(
  baseConnections: SocialConnectionsByCharacter,
  messages: MessageRecord[],
  characters: StorybookCharacter[],
  users: SocialDirectoryUser[],
): SocialConnectionsByCharacter {
  let connections = baseConnections;
  for (const message of messages) {
    if (!message.storySocialFollows?.length) continue;
    for (const change of message.storySocialFollows) {
      const follower = characters.find(
        (c) => c.sourceId === change.followerCharacterId || c.id === change.followerCharacterId,
      );
      const target = characters.find(
        (c) => c.sourceId === change.targetCharacterId || c.id === change.targetCharacterId,
      );
      if (!follower || !target || follower.sourceId === target.sourceId) continue;
      if (!characterHasActiveSocialApp(follower, change.app) || !characterHasActiveSocialApp(target, change.app)) {
        continue;
      }
      const targetUser = users.find((u) => u.characterId === target.id && Boolean(u.handles[change.app]));
      if (!targetUser) continue;

      if (change.action === 'follow') {
        connections = withSocialConnectionAdded(connections, follower.sourceId, change.app, targetUser.id);
      } else {
        connections = withoutSocialConnectionForCharacter(connections, follower, change.app, targetUser);
      }
    }
  }
  return connections;
}

/** Messages rewritten without the story unfollows that would hide a follow the player just added. */
export function withoutStoryUnfollows(
  messages: MessageRecord[],
  characters: StorybookCharacter[],
  users: SocialDirectoryUser[],
  followerId: string,
  app: SocialAppKind,
  targetUserId: string,
): MessageRecord[] {
  const follower = characters.find((c) => c.id === followerId || c.sourceId === followerId);
  const targetCharacterId = resolveSocialDirectoryUser(users, targetUserId)?.characterId;
  const target = characters.find((c) => c.id === targetCharacterId);
  if (!follower || !target) return [];
  return messages.flatMap((message) => {
    const kept = message.storySocialFollows?.filter((change) => !(
      change.action === 'unfollow' && change.app === app &&
      (change.followerCharacterId === follower.sourceId || change.followerCharacterId === follower.id) &&
      (change.targetCharacterId === target.sourceId || change.targetCharacterId === target.id)
    ));
    return kept && kept.length !== message.storySocialFollows?.length
      ? [{ ...message, storySocialFollows: kept.length > 0 ? kept : undefined }]
      : [];
  });
}

function currentlyFollowsCharacter(
  connections: SocialConnectionsByCharacter,
  follower: StorybookCharacter,
  target: StorybookCharacter,
  app: SocialAppKind,
  characters: StorybookCharacter[],
  users: SocialDirectoryUser[],
): boolean {
  const targetUser = users.find((u) => u.characterId === target.id && Boolean(u.handles[app]));
  if (!targetUser) return false;
  const connectedIds = socialConnectionIds(connections, follower.id, app, characters);
  return connectedIds.some((id) => {
    const resolved = resolveSocialDirectoryUser(users, id);
    return (resolved?.id ?? id) === targetUser.id;
  });
}

/**
 * Validates high-confidence model follow/unfollow proposals against existing cast
 * accounts and current connection state:
 * - Only Fotogram and OnlyFriends (never MatchMe).
 * - Only known tracked characters who BOTH have active accounts on that app.
 * - Strictly one-way unless both directions were explicitly proposed.
 * - Skips no-ops (following someone already followed, or unfollowing someone not followed).
 */
export function resolveStorySocialFollowProposals(
  proposals: StorySocialFollowProposal[],
  characters: StorybookCharacter[],
  currentConnections: SocialConnectionsByCharacter,
  users: SocialDirectoryUser[],
): StorySocialFollowChange[] {
  let workingConnections = currentConnections;
  const changes: StorySocialFollowChange[] = [];

  for (const proposal of proposals) {
    if (proposal.confidence !== 'high') continue;
    if (proposal.app !== 'fotogram' && proposal.app !== 'onlyfriends') continue;
    if (proposal.action !== 'follow' && proposal.action !== 'unfollow') continue;

    const follower = resolveUniqueSocialCharacter(characters, proposal.followerName, proposal.app);
    const target = resolveUniqueSocialCharacter(characters, proposal.targetName, proposal.app);
    if (!follower || !target || follower.sourceId === target.sourceId) continue;
    if (!characterHasActiveSocialApp(follower, proposal.app) || !characterHasActiveSocialApp(target, proposal.app)) {
      continue;
    }

    const targetUser = users.find((u) => u.characterId === target.id && Boolean(u.handles[proposal.app]));
    if (!targetUser) continue;

    const alreadyFollowing = currentlyFollowsCharacter(
      workingConnections,
      follower,
      target,
      proposal.app,
      characters,
      users,
    );
    if (proposal.action === 'follow' && alreadyFollowing) continue;
    if (proposal.action === 'unfollow' && !alreadyFollowing) continue;

    changes.push({
      followerCharacterId: follower.sourceId,
      targetCharacterId: target.sourceId,
      app: proposal.app,
      action: proposal.action,
    });

    workingConnections =
      proposal.action === 'follow'
        ? withSocialConnectionAdded(workingConnections, follower.sourceId, proposal.app, targetUser.id)
        : withoutSocialConnectionForCharacter(workingConnections, follower, proposal.app, targetUser);
  }

  return changes;
}

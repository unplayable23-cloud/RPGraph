import { describe, expect, it } from 'vitest';
import { isRpgraphSessionV2 } from '../data-management/validation';
import { appStateFromSessionV2, sessionV2FromCurrentState } from '../data-management/sessionStore';
import { currentWorkflowFormatVersion } from '../workflow/version';
import {
  applyDeviceTransition,
  emptyCharacterDevices,
  type DevicesByCharacter,
} from './deviceInventory';

function saveSession(devices: DevicesByCharacter | undefined) {
  const session = sessionV2FromCurrentState(
    {
      name: 'devices round trip',
      settings: { englishProcessingEnabled: false, displayLanguage: 'English' },
      workflowVariables: {},
      turns: [],
      turnCheckpoints: [],
      openingMessages: [],
      bankingSeenByCharacter: {},
      phoneSeenByConversation: {},
      ...(devices === undefined ? {} : { devicesByCharacter: devices }),
    },
    {
      format: 'rpgraph-workflow',
      formatVersion: currentWorkflowFormatVersion,
      savedAt: '2026-10-17T00:00:00Z',
      nodes: [],
      edges: [],
    },
    [],
  );
  return JSON.parse(JSON.stringify(session)) as ReturnType<typeof sessionV2FromCurrentState>;
}

describe('device persistence', () => {
  it('round-trips per-character devices, inventory, and Nightshift access', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-place', name: 'Apartment' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'cracked' }).state;
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Black envelope', kind: 'credential', tags: ['nightshift-invite'] }).state;
    dev = applyDeviceTransition(dev, { type: 'grant-nightshift', inviteItemId: dev.items[0].id, reason: '' }).state;
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 85 }).state;
    dev = applyDeviceTransition(dev, { type: 'add-wallet-card', card: { name: 'Metro Card', kind: 'transit' } }).state;

    const session = saveSession({ sam: dev });
    expect(isRpgraphSessionV2(session)).toBe(true);
    const restored = appStateFromSessionV2(session).devicesByCharacter.sam;
    expect(restored.devices.laptop.ownership).toBe('owned');
    expect(restored.devices.phone.display).toBe('cracked');
    expect(restored.items).toHaveLength(1);
    expect(restored.nightshift.unlocked).toBe(true);
    expect(restored.wallet.cash.find((c) => c.currency === 'USD')?.amount).toBe(85);
    expect(restored.wallet.cards).toHaveLength(1);
    expect(restored.log.length).toBeGreaterThan(0);
  });

  it('loads legacy sessions without device state as an empty map', () => {
    const session = saveSession(undefined);
    expect(isRpgraphSessionV2(session)).toBe(true);
    expect(appStateFromSessionV2(session).devicesByCharacter).toEqual({});
  });

  it('accepts sessions that omit the device field', () => {
    const session = saveSession({ sam: emptyCharacterDevices() });
    const legacy = JSON.parse(JSON.stringify(session)) as Record<string, unknown>;
    delete (legacy.ui as Record<string, unknown>).devicesByCharacter;
    expect(isRpgraphSessionV2(legacy)).toBe(true);
  });
});

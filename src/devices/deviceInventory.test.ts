import { describe, expect, it } from 'vitest';
import {
  applyDeviceTransition,
  canEnterNightshift,
  emptyCharacterDevices,
  formatAllCharactersDeviceStateForPrompt,
  formatCharacterDevicesForPrompt,
  normalizeCharacterDevices,
  normalizeDevicesByCharacter,
  resolveDeviceAccess,
  formatCash,
  walletCashSummary,
} from './deviceInventory';
import { extractProposedEventsHeuristic, validateAndApplyTurnEvents } from './automaticTurnInventory';

describe('device availability', () => {
  it('a fresh character has no laptop but a working phone', () => {
    const dev = emptyCharacterDevices();
    expect(resolveDeviceAccess(dev, 'laptop').ok).toBe(false);
    expect(resolveDeviceAccess(dev, 'laptop').reason).toMatch(/No laptop/);
    expect(resolveDeviceAccess(dev, 'phone').ok).toBe(true);
  });

  it('phone display defaults to normal (no damage overlay)', () => {
    expect(emptyCharacterDevices().devices.phone.display).toBe('normal');
  });

  it('a laptop left at home is unavailable while the character is elsewhere', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-place', name: 'Apartment' }).state;
    const placeId = dev.places[0].id;
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-possession', device: 'laptop', possession: 'placed', placeId }).state;
    // Character is "on person" (elsewhere) -> blocked.
    const blocked = resolveDeviceAccess(dev, 'laptop');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toMatch(/Apartment/);
    // Character returns home -> available.
    dev = applyDeviceTransition(dev, { type: 'set-whereabouts', placeId, label: '' }).state;
    expect(resolveDeviceAccess(dev, 'laptop').ok).toBe(true);
  });

  it('a laptop in an uncarried bag is unavailable', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-container', name: 'Backpack' }).state;
    const bagId = dev.containers[0].id;
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-possession', device: 'laptop', possession: 'stored', containerId: bagId }).state;
    expect(resolveDeviceAccess(dev, 'laptop').ok).toBe(true);
    dev = applyDeviceTransition(dev, { type: 'set-container-carried', containerId: bagId, carried: false }).state;
    const blocked = resolveDeviceAccess(dev, 'laptop');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toMatch(/Backpack/);
  });

  it('power and lock states gate access', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    // Default laptop power is off -> blocked until powered on.
    expect(resolveDeviceAccess(dev, 'laptop').ok).toBe(false);
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    expect(resolveDeviceAccess(dev, 'laptop').ok).toBe(true);
    dev = applyDeviceTransition(dev, { type: 'set-device-lock', device: 'laptop', locked: true }).state;
    expect(resolveDeviceAccess(dev, 'laptop').ok).toBe(false);
    dev = applyDeviceTransition(dev, { type: 'set-device-lock', device: 'laptop', locked: false }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'dead' }).state;
    expect(resolveDeviceAccess(dev, 'laptop').reason).toMatch(/battery/);
  });
});

describe('validated transitions', () => {
  it('rejects storing a device in an unknown container and keeps state unchanged', () => {
    const dev = emptyCharacterDevices();
    const owned = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    const result = applyDeviceTransition(owned, { type: 'set-device-possession', device: 'laptop', possession: 'stored', containerId: 'nope' });
    expect(result.error).toMatch(/container/);
    expect(result.state).toBe(owned);
  });

  it('rejects removing a container that still holds a device', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-container', name: 'Bag' }).state;
    const bagId = dev.containers[0].id;
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-possession', device: 'laptop', possession: 'stored', containerId: bagId }).state;
    const result = applyDeviceTransition(dev, { type: 'remove-container', containerId: bagId });
    expect(result.error).toMatch(/stored inside/);
  });

  it('tracks display damage and repair', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'cracked' }).state;
    expect(dev.devices.phone.display).toBe('cracked');
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'normal' }).state;
    expect(dev.devices.phone.display).toBe('normal');
  });
});

describe('nightshift access', () => {
  it('is closed by default with no implicit access', () => {
    const dev = emptyCharacterDevices();
    expect(dev.nightshift.unlocked).toBe(false);
    expect(canEnterNightshift(dev).ok).toBe(false);
  });

  it('cannot unlock without a reachable laptop', () => {
    const dev = emptyCharacterDevices();
    const result = applyDeviceTransition(dev, { type: 'grant-nightshift', reason: 'Story event 12' });
    expect(result.error).toMatch(/laptop/);
  });

  it('requires an invite item or an explicit reason', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    const noReason = applyDeviceTransition(dev, { type: 'grant-nightshift', reason: '  ' });
    expect(noReason.error).toMatch(/invitation|explicit grant/i);
    const granted = applyDeviceTransition(dev, { type: 'grant-nightshift', reason: 'Met the courier in chapter 4' });
    expect(granted.error).toBeNull();
    expect(granted.state.nightshift.unlocked).toBe(true);
    expect(canEnterNightshift(granted.state).ok).toBe(true);
  });

  it('redeems a carried nightshift invitation item', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Black envelope', kind: 'credential' }).state;
    const inviteId = dev.items[0].id;
    // Tag is applied by the test directly (UI tags invite items on creation).
    dev = { ...dev, items: dev.items.map((item) => (item.id === inviteId ? { ...item, tags: ['nightshift-invite'] } : item)) };
    const granted = applyDeviceTransition(dev, { type: 'grant-nightshift', inviteItemId: inviteId, reason: '' });
    expect(granted.error).toBeNull();
    expect(granted.state.nightshift.inviteId).toBe(inviteId);
  });
});

describe('normalization', () => {
  it('rebuilds safe defaults from garbage', () => {
    const dev = normalizeCharacterDevices({ laptop: 'junk', nightshift: { unlocked: 'yes' } });
    expect(dev.devices.laptop.ownership).toBe('none');
    expect(dev.nightshift.unlocked).toBe(false);
    expect(dev.devices.phone.display).toBe('normal');
  });

  it('normalizes a record keyed by character', () => {
    const map = normalizeDevicesByCharacter({ sam: {}, '': { devices: {} }, junk: 42 });
    expect(Object.keys(map).sort()).toEqual(['junk', 'sam']);
    expect(map.sam.devices.laptop.possession).toBe('none');
  });

  it('normalizes legacy sessions to include default physical wallet', () => {
    const dev = normalizeCharacterDevices({ version: 1, devices: {} });
    expect(dev.wallet).toBeDefined();
    expect(dev.wallet.possession).toBe('carried');
    expect(dev.wallet.cash[0].amount).toBe(0);
  });
});

describe('physical wallet & cash handling', () => {
  it('defaults to carried with zero balance and separate from digital bank', () => {
    const dev = emptyCharacterDevices();
    expect(dev.wallet.possession).toBe('carried');
    expect(dev.wallet.cash[0].amount).toBe(0);
    expect(dev.wallet.cards).toHaveLength(0);
  });

  it('receives physical cash and updates total', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 150 }).state;
    expect(dev.wallet.cash.find((c) => c.currency === 'USD')?.amount).toBe(150);
  });

  it('spends physical cash when sufficient and logs receipt', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 100 }).state;
    const result = applyDeviceTransition(dev, { type: 'spend-cash', currency: 'USD', amount: 40, reason: 'Coffee and sandwich' });
    expect(result.error).toBeNull();
    expect(result.state.wallet.cash.find((c) => c.currency === 'USD')?.amount).toBe(60);
    expect(result.state.wallet.receipts).toHaveLength(1);
    expect(result.state.wallet.receipts[0].title).toBe('Coffee and sandwich');
    expect(result.state.wallet.receipts[0].amount).toBe(40);
  });

  it('strictly rejects spending more cash than available (no negative cash)', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 30 }).state;
    const result = applyDeviceTransition(dev, { type: 'spend-cash', currency: 'USD', amount: 50, reason: 'Expensive meal' });
    expect(result.error).toMatch(/Insufficient physical cash/i);
    expect(result.state.wallet.cash.find((c) => c.currency === 'USD')?.amount).toBe(30);
  });

  it('prevents spending cash when wallet is lost or left behind', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 100 }).state;
    dev = applyDeviceTransition(dev, { type: 'set-wallet-possession', possession: 'lost' }).state;
    const result = applyDeviceTransition(dev, { type: 'spend-cash', currency: 'USD', amount: 20 });
    expect(result.error).toMatch(/wallet is lost/i);
    expect(result.state.wallet.cash.find((c) => c.currency === 'USD')?.amount).toBe(100);
  });

  it('adds and removes physical cards', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, {
      type: 'add-wallet-card',
      card: { name: 'Metro Transit Pass', kind: 'transit', issuer: 'City Metro' },
    }).state;
    expect(dev.wallet.cards).toHaveLength(1);
    const cardId = dev.wallet.cards[0].id;
    dev = applyDeviceTransition(dev, { type: 'remove-wallet-card', cardId }).state;
    expect(dev.wallet.cards).toHaveLength(0);
  });

  it('records turn IDs for idempotency', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'record-turn-id', turnId: 'turn-123' }).state;
    expect(dev.appliedTurnIds).toContain('turn-123');
    // Calling again does not duplicate
    dev = applyDeviceTransition(dev, { type: 'record-turn-id', turnId: 'turn-123' }).state;
    expect(dev.appliedTurnIds?.filter((t) => t === 'turn-123')).toHaveLength(1);
  });

  it('supports multi-step inventory undo and rejects undo when stack is empty (P2-8)', () => {
    let dev = emptyCharacterDevices();
    expect(applyDeviceTransition(dev, { type: 'undo-last-transition' }).error).toMatch(/No previous/);

    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 80 }).state;
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Brass Key', kind: 'tool' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'cracked' }).state;

    expect(dev.devices.phone.display).toBe('cracked');
    expect(dev.items).toHaveLength(1);
    expect(dev.undoStack).toHaveLength(3);

    // Undo phone crack
    dev = applyDeviceTransition(dev, { type: 'undo-last-transition' }).state;
    expect(dev.devices.phone.display).toBe('normal');
    expect(dev.items).toHaveLength(1);

    // Undo item pickup
    dev = applyDeviceTransition(dev, { type: 'undo-last-transition' }).state;
    expect(dev.items).toHaveLength(0);
    expect(dev.wallet.cash[0].amount).toBe(80);

    // Undo cash receive
    dev = applyDeviceTransition(dev, { type: 'undo-last-transition' }).state;
    expect(dev.wallet.cash[0].amount).toBe(0);
    expect(dev.undoStack).toHaveLength(0);
  });

  it('annotates extracted turn events with source and confidence (P2-9)', () => {
    const dev = emptyCharacterDevices();
    const events = extractProposedEventsHeuristic(
      'She picked up the brass key and dropped the phone, cracking the phone screen.',
    );
    expect(events.length).toBeGreaterThanOrEqual(2);
    const updated = validateAndApplyTurnEvents(dev, 'turn-conf-1', events);
    const keyLog = updated.log.find((entry) => entry.kind === 'item-add');
    const damageLog = updated.log.find((entry) => entry.kind === 'device-display');
    expect(keyLog?.source).toBe('heuristic');
    expect(keyLog?.confidence).toBe('medium');
    expect(damageLog?.source).toBe('heuristic');
    expect(damageLog?.confidence).toBe('high');
  });

  it('formats character device and inventory state for LLM prompts and returns empty string for baseline defaults (P1-8)', () => {
    let dev = emptyCharacterDevices();
    expect(formatCharacterDevicesForPrompt('Sam', dev)).toBe('');

    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 45 }).state;
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Harbor Pass', kind: 'credential' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'shattered' }).state;
    dev = applyDeviceTransition(dev, { type: 'acquire-device', device: 'laptop', label: 'ThinkPad X1' }).state;

    const formatted = formatAllCharactersDeviceStateForPrompt(
      { 'char-sam': dev },
      [{ id: 'char-sam', name: 'Sam' }],
    );
    expect(formatted).toContain('[Physical Inventory & Device State] — Sam');
    expect(formatted).toContain('screen condition: SHATTERED');
    expect(formatted).toContain('45 USD');
    expect(formatted).toContain('Harbor Pass');
    expect(formatted).toContain('Laptop (ThinkPad X1)');
  });

  it('does not extract prepositional body-part phrases like "Paper with both hands" or attribute other NPC pickups to the player', () => {
    const npcPickup = extractProposedEventsHeuristic(
      '*Renee takes the paper with both hands, as though it might tear.*',
      "Randy 'Ren' Martinov",
    );
    expect(npcPickup).toEqual([]);

    const playerPickupWithPreposition = extractProposedEventsHeuristic(
      '*Ren picks up the brass key with both hands and pockets a folded map from the table.*',
      "Randy 'Ren' Martinov",
    );
    expect(playerPickupWithPreposition.map((e) => e.name)).toEqual(['Brass key', 'Folded map']);

    // Also scrubs already-persisted "with both hands" heuristic artifacts during normalization
    const cleaned = normalizeCharacterDevices({
      version: 1,
      items: [
        { id: 'bad-1', name: 'Paper with both hands', kind: 'document', location: { type: 'carried' } },
        { id: 'good-1', name: 'Government Phone', kind: 'tool', location: { type: 'carried' } },
      ],
    });
    expect(cleaned.items.map((i) => i.name)).toEqual(['Government Phone']);
  });
});

describe('item editing and currency display', () => {
  it('edits an item and refuses a quantity below one', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Rope', kind: 'tool' }).state;
    const id = dev.items[0].id;
    const edited = applyDeviceTransition(dev, { type: 'update-item', itemId: id, name: 'Long rope', quantity: 3, notes: '20 m' });
    expect(edited.error).toBeNull();
    expect(edited.state.items[0]).toMatchObject({ name: 'Long rope', quantity: 3, notes: '20 m', kind: 'tool' });
    expect(applyDeviceTransition(dev, { type: 'update-item', itemId: id, quantity: 0 }).error).toBeTruthy();
  });

  it('drops to "lost" when the character is at no known place', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Hat', kind: 'other' }).state;
    const dropped = applyDeviceTransition(dev, { type: 'drop-item', itemId: dev.items[0].id }).state;
    expect(dropped.items[0].location).toEqual({ type: 'lost' });
  });

  it('summarises every currency held', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'IDR', amount: 5000 }).state;
    expect(walletCashSummary(dev.wallet)).toBe(formatCash(5000, 'IDR'));
    expect(walletCashSummary(emptyCharacterDevices().wallet)).toBe('no cash');
  });
});

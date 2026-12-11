import { describe, expect, it } from 'vitest';
import {
  extractProposedEventsHeuristic,
  processTurnForCharactersInventory,
  processTurnForInventory,
  validateAndApplyTurnEvents,
  type TurnCharactersInventoryContext,
  type TurnInventoryContext,
  type TurnInventoryParticipant,
} from './automaticTurnInventory';
import type { NodeLlmApi } from '../llm/NodeLlmApi';
import {
  applyDeviceTransition,
  emptyCharacterDevices,
  getWalletCashTotal,
  normalizeDevicesByCharacter,
  revertTurnInventoryForAll,
} from './deviceInventory';

describe('automatic turn inventory extraction', () => {
  it('extracts cash spending from established narrative action', () => {
    const text = 'Helga reaches into her purse and paid $25 in cash for the taxi ride.';
    const events = extractProposedEventsHeuristic(text, 'Helga');
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'spend-cash',
          amount: 25,
          currency: 'USD',
        }),
      ]),
    );
  });

  it('extracts cash receiving from narrative action', () => {
    const text = 'The client smiled and handed her $200 in cash as an advance payment.';
    const events = extractProposedEventsHeuristic(text, 'Helga');
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'receive-cash',
          amount: 200,
          currency: 'USD',
        }),
      ]),
    );
  });

  it('extracts item pickup', () => {
    const text = 'Helga picked up the brass key from the counter before leaving.';
    const events = extractProposedEventsHeuristic(text, 'Helga');
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'acquire-item',
          name: 'Brass key',
        }),
      ]),
    );
  });

  it('extracts phone screen damage', () => {
    const text = 'Helga tripped and dropped her phone on the pavement, cracking the phone screen badly.';
    const events = extractProposedEventsHeuristic(text, 'Helga');
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'damage-device',
          device: 'phone',
          condition: 'cracked',
        }),
      ]),
    );
  });

  it('extracts phone screen repair', () => {
    const text = 'The technician handed it back: the phone screen repair is finished and looks brand new.';
    const events = extractProposedEventsHeuristic(text, 'Helga');
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'repair-device',
          device: 'phone',
        }),
      ]),
    );
  });

  it('does NOT extract mentions without physical action', () => {
    const text = 'Helga was thinking about getting a new laptop next month if she saves enough money.';
    const events = extractProposedEventsHeuristic(text, 'Helga');
    expect(events.filter((e) => e.type === 'acquire-device')).toHaveLength(0);
  });
});

describe('validation and application logic', () => {
  it('applies cash receipt and spending in sequence with sufficient funds', () => {
    const initial = emptyCharacterDevices();
    const updated = validateAndApplyTurnEvents(
      initial,
      'turn-1',
      [
        { type: 'receive-cash', amount: 100, currency: 'USD' },
        { type: 'spend-cash', amount: 40, currency: 'USD', reason: 'groceries' },
      ],
    );
    expect(getWalletCashTotal(updated.wallet, 'USD')).toBe(60);
    expect(updated.wallet.receipts).toHaveLength(1);
    expect(updated.appliedTurnIds).toContain('turn-1');
  });

  it('rejects spending when funds are insufficient (prevents negative cash)', () => {
    let initial = emptyCharacterDevices();
    initial = applyDeviceTransition(initial, { type: 'receive-cash', currency: 'USD', amount: 30 }).state;

    let warningLogged = '';
    const updated = validateAndApplyTurnEvents(
      initial,
      'turn-2',
      [{ type: 'spend-cash', amount: 50, currency: 'USD' }],
      (msg) => { warningLogged = msg; },
    );

    expect(getWalletCashTotal(updated.wallet, 'USD')).toBe(30);
    expect(warningLogged).toMatch(/only has 30 USD/i);
  });

  it('rejects spending when wallet is lost', () => {
    let initial = emptyCharacterDevices();
    initial = applyDeviceTransition(initial, { type: 'receive-cash', currency: 'USD', amount: 100 }).state;
    initial = applyDeviceTransition(initial, { type: 'set-wallet-possession', possession: 'lost' }).state;

    let warningLogged = '';
    const updated = validateAndApplyTurnEvents(
      initial,
      'turn-3',
      [{ type: 'spend-cash', amount: 20, currency: 'USD' }],
      (msg) => { warningLogged = msg; },
    );

    expect(getWalletCashTotal(updated.wallet, 'USD')).toBe(100);
    expect(warningLogged).toMatch(/wallet is lost/i);
  });

  it('enforces idempotency: does not apply the same turn twice on retry or restore', () => {
    const initial = emptyCharacterDevices();
    const firstRun = validateAndApplyTurnEvents(
      initial,
      'turn-repeat-1',
      [{ type: 'receive-cash', amount: 50, currency: 'USD' }],
    );
    expect(getWalletCashTotal(firstRun.wallet, 'USD')).toBe(50);

    // Second run with identical turnId
    const secondRun = validateAndApplyTurnEvents(
      firstRun,
      'turn-repeat-1',
      [{ type: 'receive-cash', amount: 50, currency: 'USD' }],
    );
    expect(getWalletCashTotal(secondRun.wallet, 'USD')).toBe(50);
  });

  it('only allows display damage on phone and laptop, never on other items', () => {
    const initial = emptyCharacterDevices();
    const updated = validateAndApplyTurnEvents(
      initial,
      'turn-dmg',
      [
        { type: 'damage-device', device: 'phone', condition: 'cracked' },
        // Malformed or invalid target
        { type: 'damage-device', device: 'wallet' as unknown as 'phone', condition: 'cracked' },
      ],
    );
    expect(updated.devices.phone.display).toBe('cracked');
  });

  it('updates phone display on repair', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'cracked' }).state;
    const updated = validateAndApplyTurnEvents(
      dev,
      'turn-repair',
      [{ type: 'repair-device', device: 'phone' }],
    );
    expect(updated.devices.phone.display).toBe('normal');
  });
});

describe('turn processing: when the model is trusted and when it is not', () => {
  const PICKUP_TEXT = 'Ren grabs the envelope and walks out into the rain.';

  function llmReturning(text: string) {
    return { complete: async () => ({ text }) } as unknown as NodeLlmApi;
  }

  function llmThatFails() {
    return {
      complete: async () => {
        throw new Error('provider exploded');
      },
    } as unknown as NodeLlmApi;
  }

  function context(overrides: Partial<TurnInventoryContext> = {}): TurnInventoryContext {
    return {
      turnId: 'turn-1',
      outputText: PICKUP_TEXT,
      characterId: 'ren',
      characterName: 'Ren',
      currentDev: emptyCharacterDevices(),
      connectionId: 'conn-1',
      ...overrides,
    };
  }

  // Zero events is the correct answer for a turn with no physical action. It
  // used to be indistinguishable from failure, so the regex matcher overrode
  // the model and invented items (bug §20⑬).
  it('does not fall back to text matching when the model answered with no events', async () => {
    const warnings: string[] = [];
    const result = await processTurnForInventory(
      context({
        nodeLlm: llmReturning('{"events":[]}'),
        notifySystem: (_level, text) => warnings.push(text),
      }),
    );

    expect(result.items).toHaveLength(0);
    expect(warnings).toHaveLength(0);
  });

  it('falls back to text matching only when the model actually failed', async () => {
    const warnings: string[] = [];
    await processTurnForInventory(
      context({
        nodeLlm: llmThatFails(),
        notifySystem: (_level, text) => warnings.push(text),
      }),
    );

    expect(warnings.join(' ')).toContain('provider exploded');
    // The guessed pickup is uncertain, so it is reported rather than applied.
    expect(warnings.join(' ').toLowerCase()).toContain('envelope');
  });

  // Inventory is injected into the next prompt, so an uncertain guess would
  // become a story fact before the player could judge it.
  it('holds uncertain events instead of applying them', async () => {
    const warnings: string[] = [];
    const result = await processTurnForInventory(
      context({
        nodeLlm: llmReturning(
          '{"events":[{"type":"acquire-item","name":"Envelope","kind":"document","confidence":"medium"}]}',
        ),
        notifySystem: (_level, text) => warnings.push(text),
      }),
    );

    expect(result.items).toHaveLength(0);
    expect(warnings.join(' ')).toContain('held 1 uncertain change');
  });

  it('still applies confident events', async () => {
    const result = await processTurnForInventory(
      context({
        nodeLlm: llmReturning(
          '{"events":[{"type":"acquire-item","name":"Envelope","kind":"document","confidence":"high"}]}',
        ),
      }),
    );

    expect(result.items.map((item) => item.name)).toContain('Envelope');
  });
});

describe('inventory fixes: drop, matching, stacking, regenerate', () => {
  function llmReturning(text: string) {
    return { complete: async () => ({ text }) } as unknown as NodeLlmApi;
  }
  const run = (dev: ReturnType<typeof emptyCharacterDevices>, turnId: string, events: string) =>
    processTurnForInventory({
      turnId,
      outputText: 'story',
      characterId: 'ren',
      characterName: 'Ren',
      currentDev: dev,
      nodeLlm: llmReturning(`{"events":${events}}`),
      connectionId: 'c',
    });

  it('drops an item where the character is instead of deleting it', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-place', name: 'Cafe' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-whereabouts', placeId: dev.places[0].id, label: '' }).state;
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Umbrella', kind: 'other' }).state;
    const after = validateAndApplyTurnEvents(dev, 't', [{ type: 'drop-item', name: 'Umbrella' }]);
    expect(after.items).toHaveLength(1);
    expect(after.items[0].location).toEqual({ type: 'place', placeId: dev.places[0].id });
  });

  it('prefers the exact name over a partial match', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Keycard', kind: 'tool' }).state;
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Key', kind: 'tool' }).state;
    const after = validateAndApplyTurnEvents(dev, 't', [{ type: 'consume-item', name: 'key' }]);
    expect(after.items.map((item) => item.name)).toEqual(['Keycard']);
  });

  it('stacks a repeat pickup through a logged, undoable transition without relabelling older log entries', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Coin', kind: 'other' }).state;
    const before = dev.log[dev.log.length - 1];
    const after = validateAndApplyTurnEvents(dev, 't', [{ type: 'acquire-item', name: 'coin', source: 'llm', confidence: 'high' }]);
    expect(after.items).toHaveLength(1);
    expect(after.items[0].quantity).toBe(2);
    expect(after.log[after.log.length - 2]).toEqual(before);
    expect(after.log[after.log.length - 1].source).toBe('llm');
    expect(applyDeviceTransition(after, { type: 'undo-last-transition' }).state.items[0].quantity).toBe(1);
  });

  it('handles remove-card and set-whereabouts', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-wallet-card', card: { name: 'Gym Pass', kind: 'membership' } }).state;
    dev = applyDeviceTransition(dev, { type: 'add-place', name: 'Office' }).state;
    const after = validateAndApplyTurnEvents(dev, 't', [
      { type: 'remove-card', cardName: 'gym pass' },
      { type: 'set-whereabouts', whereabouts: 'office' },
    ]);
    expect(after.wallet.cards).toHaveLength(0);
    expect(after.whereabouts.placeId).toBe(dev.places[0].id);
  });

  it('replaces the old reply’s changes when a turn is regenerated', async () => {
    const first = await run(emptyCharacterDevices(), 'turn-9', '[{"type":"acquire-item","name":"Envelope"}]');
    expect(first.items.map((item) => item.name)).toEqual(['Envelope']);
    const second = await run(first, 'turn-9', '[{"type":"acquire-item","name":"Ticket"}]');
    expect(second.items.map((item) => item.name)).toEqual(['Ticket']);
  });

  it('rolls a turn back for every character when the turn is undone', async () => {
    const dev = await run(emptyCharacterDevices(), 'turn-3', '[{"type":"receive-cash","amount":20,"currency":"USD"}]');
    // Round-trip through the save format: the rollback point must survive save and load.
    const reverted = revertTurnInventoryForAll(normalizeDevicesByCharacter(JSON.parse(JSON.stringify({ ren: dev }))), 'turn-3');
    expect(getWalletCashTotal(reverted.ren.wallet, 'USD')).toBe(0);
    expect(reverted.ren.appliedTurnIds).not.toContain('turn-3');
  });

  it('applies to the latest state so a manual edit made during extraction is kept', async () => {
    const manual = applyDeviceTransition(emptyCharacterDevices(), { type: 'add-item', name: 'Map', kind: 'document' }).state;
    const result = await processTurnForInventory({
      turnId: 'turn-4',
      outputText: 'story',
      characterId: 'ren',
      characterName: 'Ren',
      currentDev: emptyCharacterDevices(),
      getCurrentDev: () => manual,
      nodeLlm: llmReturning('{"events":[{"type":"acquire-item","name":"Torch"}]}'),
      connectionId: 'c',
    });
    expect(result.items.map((item) => item.name)).toEqual(['Map', 'Torch']);
  });

  it('tracks an item hand-off across two characters in a single LLM call and rolls both back on undo', async () => {
    const annaDev = applyDeviceTransition(emptyCharacterDevices(), {
      type: 'add-item',
      name: 'Brass key',
      kind: 'tool',
    }).state;
    const benDev = emptyCharacterDevices();
    let calls = 0;
    const nodeLlm = {
      complete: async () => {
        calls += 1;
        return {
          text: JSON.stringify({
            events: [
              { character: 'Anna', type: 'consume-item', name: 'Brass key' },
              { character: 'Ben', type: 'acquire-item', name: 'Brass key', kind: 'tool' },
              { character: 'Taxi Driver', type: 'receive-cash', amount: 25, currency: 'USD' },
            ],
          }),
        };
      },
    } as unknown as NodeLlmApi;

    const participants: TurnInventoryParticipant[] = [
      { id: 'anna', name: 'Anna', currentDev: annaDev },
      { id: 'ben', name: 'Ben', currentDev: benDev },
    ];
    const ctx: TurnCharactersInventoryContext = {
      turnId: 'turn-handoff',
      outputText: 'Anna hands Ben the brass key.',
      primaryCharacterId: 'anna',
      participants,
      nodeLlm,
      connectionId: 'helper-conn',
    };

    const updates = await processTurnForCharactersInventory(ctx);
    expect(calls).toBe(1);
    expect(updates.anna.items).toHaveLength(0);
    // Untracked "Taxi Driver" cash is ignored rather than credited to Anna.
    expect(getWalletCashTotal(updates.anna.wallet, 'USD')).toBe(0);
    expect(updates.ben.items.map((item) => item.name)).toEqual(['Brass key']);

    const reverted = revertTurnInventoryForAll(
      { anna: updates.anna, ben: updates.ben },
      'turn-handoff',
    );
    expect(reverted.anna.items.map((item) => item.name)).toEqual(['Brass key']);
    expect(reverted.ben.items).toHaveLength(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  extractProposedEventsHeuristic,
  processTurnForInventory,
  validateAndApplyTurnEvents,
  type TurnInventoryContext,
} from './automaticTurnInventory';
import type { NodeLlmApi } from '../llm/NodeLlmApi';
import {
  applyDeviceTransition,
  emptyCharacterDevices,
  getWalletCashTotal,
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

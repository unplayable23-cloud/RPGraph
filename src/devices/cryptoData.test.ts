import { describe, expect, it } from 'vitest';
import {
  advanceCryptoMarket,
  applyCryptoBuy,
  applyCryptoSell,
  cryptoMarketForTurns,
  detectCryptoStoryShocks,
  initialCryptoMarket,
} from './cryptoData';
import {
  emptyCharacterDevices,
  formatCharacterDevicesForPrompt,
  revertTurnInventory,
} from './deviceInventory';
import { bankingBalanceForCharacter } from '../chat/bankTransfers';
import type { StorybookCharacter } from '../storybook/runtime';
import type { MessageRecord, TurnRecord } from '../types';

function makeCharacter(name: string, startBalance: number): StorybookCharacter {
  return {
    id: `char-${name.toLowerCase()}`,
    sourceId: `char-${name.toLowerCase()}`,
    storybookNodeId: 'sb-1',
    name,
    role: 'main',
    playable: true,
    playerSelectable: true,
    banking: { startBalance },
    social: { fotogramUsername: '', onlyfriendsUsername: '' },
    phoneSettings: {},
    profile: { description: '', personality: '', speechStyle: '' },
  } as unknown as StorybookCharacter;
}

describe('Fictional Crypto Exchange', () => {
  it('buys and sells fictional coins with bank money, rejects overdrafts/short-selling, and reverses on undo', () => {
    const alex = makeCharacter('Alex', 500);
    const dev0 = emptyCharacterDevices();

    // Cannot buy more than bank balance
    expect(
      applyCryptoBuy({
        characterName: alex.name,
        symbol: 'GHOST',
        price: 12.5,
        usdAmount: 600,
        bankBalance: 500,
        devices: dev0,
      }).ok,
    ).toBe(false);

    // Buy $250 of GHOST ($12.50 initial price => 20 GHOST)
    const buyRes = applyCryptoBuy({
      characterName: alex.name,
      symbol: 'GHOST',
      price: 12.5,
      usdAmount: 250,
      bankBalance: 500,
      devices: dev0,
      turnId: 'turn-crypto-buy',
    });
    expect(buyRes.ok).toBe(true);
    if (!buyRes.ok) return;
    expect(buyRes.unitsTraded).toBe(20);
    expect(buyRes.devices.crypto?.holdings.GHOST.units).toBe(20);

    let messages: MessageRecord[] = [
      { id: 1, role: 'output', originalText: '', includeInHistory: true, bankTransfer: buyRes.bankTransfer, turnId: 'turn-crypto-buy' },
    ];
    expect(bankingBalanceForCharacter(alex, messages)).toBe(250);
    expect(formatCharacterDevicesForPrompt('Alex', buyRes.devices)).toContain('20 GHOST');

    // Cannot sell more coins than held
    expect(
      applyCryptoSell({
        characterName: alex.name,
        symbol: 'GHOST',
        price: 12.5,
        units: 25,
        devices: buyRes.devices,
      }).ok,
    ).toBe(false);

    // Sell 8 GHOST
    const sellRes = applyCryptoSell({
      characterName: alex.name,
      symbol: 'GHOST',
      price: 12.5,
      units: 8,
      devices: buyRes.devices,
      turnId: 'turn-crypto-sell',
    });
    expect(sellRes.ok).toBe(true);
    if (!sellRes.ok) return;
    expect(sellRes.devices.crypto?.holdings.GHOST.units).toBe(12);
    expect(sellRes.usdAmount).toBe(100);
    messages = [
      ...messages,
      { id: 2, role: 'output', originalText: '', includeInHistory: true, bankTransfer: sellRes.bankTransfer, turnId: 'turn-crypto-sell' },
    ];
    expect(bankingBalanceForCharacter(alex, messages)).toBe(350);

    // Undo the sell
    messages = messages.filter((m) => m.turnId !== 'turn-crypto-sell');
    const afterUndoSell = revertTurnInventory(sellRes.devices, 'turn-crypto-sell');
    expect(afterUndoSell.crypto?.holdings.GHOST.units).toBe(20);
    expect(bankingBalanceForCharacter(alex, messages)).toBe(250);

    // Undo the buy
    messages = messages.filter((m) => m.turnId !== 'turn-crypto-buy');
    const afterUndoBuy = revertTurnInventory(afterUndoSell, 'turn-crypto-buy');
    expect(afterUndoBuy.crypto).toBeUndefined();
    expect(bankingBalanceForCharacter(alex, messages)).toBe(500);
  });

  it('moves prices on a story rally or crash', () => {
    const start = initialCryptoMarket();
    const surged = advanceCryptoMarket(start, 'turn-1', 'Breaking news: GhostCoin skyrocketed overnight.');
    expect(surged.GHOST.price).toBeGreaterThan(start.GHOST.price * 1.4);
    expect(surged.GHOST.lastHeadline).toContain('GHOST surged');
    expect(surged.NEON.lastHeadline).toBeUndefined();
    const crashed = advanceCryptoMarket(surged, 'turn-2', 'Hours later, GhostCoin crashed in a brutal freefall.');
    expect(crashed.GHOST.price).toBeLessThan(surged.GHOST.price * 0.7);
  });

  it('only reads a price move when the coin and the move share a sentence', () => {
    expect(detectCryptoStoryShocks('He checked his crypto. Then he crashed on the couch.')).toEqual([]);
    expect(detectCryptoStoryShocks('The car crashed. GhostCoin was all she talked about.')).toEqual([]);
    expect(detectCryptoStoryShocks('The crypto market collapsed.')).toMatchObject([{ symbol: 'ALL', direction: 'crash', extreme: true }]);
  });

  it('replays prices from the story turns, so undo restores them and app purchases never move them', () => {
    const turn = (id: string, text: string, directAction = false) =>
      ({ id, directAction, input: { graphText: '', messages: [] }, output: { graphText: text, messages: [] } }) as unknown as TurnRecord;
    const first = [turn('t1', 'A quiet day.')];
    const before = cryptoMarketForTurns(first);
    expect(cryptoMarketForTurns([...first, turn('app-1', 'GhostCoin soared.', true)])).toEqual(before);
    const after = cryptoMarketForTurns([...first, turn('t2', 'NeonChain surged.')]);
    expect(after.NEON.price).toBeGreaterThan(before.NEON.price);
    expect(cryptoMarketForTurns(first)).toEqual(before);
  });
});

import { describe, expect, it } from 'vitest';
import {
  applyBankCashOperation,
  atmCashDepositName,
  atmCashWithdrawalName,
} from './bankCashLink';
import {
  applyDeviceTransition,
  emptyCharacterDevices,
  getWalletCashTotal,
  revertTurnInventory,
} from './deviceInventory';
import {
  extractProposedEventsHeuristic,
  processTurnForCharactersInventoryDetailed,
  validateAndApplyTurnEvents,
} from './automaticTurnInventory';
import { bankingBalanceForCharacter } from '../chat/bankTransfers';
import type { StorybookCharacter } from '../storybook/runtime';
import type { MessageRecord } from '../types';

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

function transferMessage(id: number, transfer: NonNullable<MessageRecord['bankTransfer']>, turnId: string): MessageRecord {
  return {
    id,
    role: 'output',
    originalText: '',
    includeInHistory: true,
    bankTransfer: transfer,
    turnId,
  };
}

describe('Bank account <-> Physical wallet cash link', () => {
  it('withdraws cash from bank into physical wallet and reverses both on undo', () => {
    const alex = makeCharacter('Alex', 500);
    const dev0 = emptyCharacterDevices();
    let messages: MessageRecord[] = [];

    const res = applyBankCashOperation({
      characterName: alex.name,
      direction: 'withdraw',
      amount: 120,
      bankBalance: bankingBalanceForCharacter(alex, messages),
      devices: dev0,
      turnId: 'app-turn-1',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    messages = [...messages, transferMessage(1, res.bankTransfer, 'app-turn-1')];

    expect(res.bankTransfer.from).toBe('Alex');
    expect(res.bankTransfer.to).toBe(atmCashWithdrawalName);
    expect(bankingBalanceForCharacter(alex, messages)).toBe(380);
    expect(getWalletCashTotal(res.devices.wallet, 'USD')).toBe(120);

    // Undo: remove the turn's message and revert turn inventory
    messages = messages.filter((m) => m.turnId !== 'app-turn-1');
    const revertedDev = revertTurnInventory(res.devices, 'app-turn-1');
    expect(bankingBalanceForCharacter(alex, messages)).toBe(500);
    expect(getWalletCashTotal(revertedDev.wallet, 'USD')).toBe(0);
  });

  it('deposits cash from physical wallet into bank and reverses both on undo', () => {
    const alex = makeCharacter('Alex', 100);
    const withCash = applyDeviceTransition(emptyCharacterDevices(), {
      type: 'receive-cash',
      currency: 'USD',
      amount: 85,
    }).state;
    let messages: MessageRecord[] = [];

    const res = applyBankCashOperation({
      characterName: alex.name,
      direction: 'deposit',
      amount: 60,
      bankBalance: bankingBalanceForCharacter(alex, messages),
      devices: withCash,
      turnId: 'app-turn-2',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    messages = [...messages, transferMessage(1, res.bankTransfer, 'app-turn-2')];

    expect(res.bankTransfer.from).toBe(atmCashDepositName);
    expect(res.bankTransfer.to).toBe('Alex');
    expect(bankingBalanceForCharacter(alex, messages)).toBe(160);
    expect(getWalletCashTotal(res.devices.wallet, 'USD')).toBe(25);

    // Undo
    messages = messages.filter((m) => m.turnId !== 'app-turn-2');
    const revertedDev = revertTurnInventory(res.devices, 'app-turn-2');
    expect(bankingBalanceForCharacter(alex, messages)).toBe(100);
    expect(getWalletCashTotal(revertedDev.wallet, 'USD')).toBe(85);
  });

  it('rejects overdrawing bank balance on withdrawal and rejects depositing more cash than carried or with lost wallet', () => {
    const alex = makeCharacter('Alex', 50);
    const dev = applyDeviceTransition(emptyCharacterDevices(), {
      type: 'receive-cash',
      currency: 'USD',
      amount: 30,
    }).state;

    const overWithdraw = applyBankCashOperation({
      characterName: alex.name,
      direction: 'withdraw',
      amount: 75,
      bankBalance: 50,
      devices: dev,
    });
    expect(overWithdraw.ok).toBe(false);

    const overDeposit = applyBankCashOperation({
      characterName: alex.name,
      direction: 'deposit',
      amount: 40,
      bankBalance: 50,
      devices: dev,
    });
    expect(overDeposit.ok).toBe(false);

    const lostWallet = applyDeviceTransition(dev, {
      type: 'set-wallet-possession',
      possession: 'lost',
    }).state;
    const lostWithdraw = applyBankCashOperation({
      characterName: alex.name,
      direction: 'withdraw',
      amount: 10,
      bankBalance: 50,
      devices: lostWallet,
    });
    expect(lostWithdraw.ok).toBe(false);
  });

  it('extracts ATM withdrawals and deposits from story text without double-counting and enforces bank balance limits', async () => {
    const heuristicWithdraw = extractProposedEventsHeuristic(
      'Alex walked to the corner ATM, withdrew $150 in cash from the ATM, and pocketed $150 cash.',
      'Alex',
    );
    expect(heuristicWithdraw.filter((e) => e.type === 'withdraw-cash')).toHaveLength(1);
    expect(heuristicWithdraw.filter((e) => e.type === 'receive-cash')).toHaveLength(0);

    const heuristicDeposit = extractProposedEventsHeuristic(
      'Sam deposited $90 cash into her bank account.',
      'Sam',
    );
    expect(heuristicDeposit.filter((e) => e.type === 'deposit-cash')).toHaveLength(1);

    // Validate bank balance ceiling across sequential story events in one turn
    const appliedMovements: NonNullable<Parameters<typeof validateAndApplyTurnEvents>[4]>['appliedMovements'] = [];
    const logs: string[] = [];
    const updated = validateAndApplyTurnEvents(
      emptyCharacterDevices(),
      'turn-atm-1',
      [
        { type: 'withdraw-cash', amount: 80, currency: 'USD', source: 'llm', confidence: 'high' },
        { type: 'withdraw-cash', amount: 50, currency: 'USD', source: 'llm', confidence: 'high' },
      ],
      (msg) => logs.push(msg),
      {
        bankBalance: 100,
        characterId: 'char-alex',
        characterName: 'Alex',
        appliedMovements,
      },
    );
    expect(getWalletCashTotal(updated.wallet, 'USD')).toBe(80);
    expect(appliedMovements).toHaveLength(1);
    expect(appliedMovements[0].amount).toBe(80);
    expect(logs.some((l) => l.includes('cannot overdraw'))).toBe(true);

    // End-to-end detailed turn extraction + regenerate rollback
    const alex = makeCharacter('Alex', 300);
    const turnResult = await processTurnForCharactersInventoryDetailed({
      turnId: 'turn-story-1',
      outputText: 'Alex withdrew $125 from the ATM before catching the train.',
      primaryCharacterId: alex.id,
      participants: [{ id: alex.id, name: alex.name, currentDev: emptyCharacterDevices(), bankBalance: 300 }],
    });
    expect(getWalletCashTotal(turnResult.updates[alex.id].wallet, 'USD')).toBe(125);
    expect(turnResult.bankCashMovements).toHaveLength(1);
    expect(turnResult.bankCashMovements[0].bankTransfer).toEqual({
      from: 'Alex',
      to: atmCashWithdrawalName,
      amount: 125,
      note: 'ATM cash withdrawal',
    });
  });
});

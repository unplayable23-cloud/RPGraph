import type { BankTransferRecord } from '../types';
import {
  applyDeviceTransition,
  beginTurnInventory,
  withoutPanelUndo,
  getWalletCashTotal,
  hasSufficientCash,
  resolveWalletAccess,
  type CharacterDevices,
} from './deviceInventory';

export const atmCashWithdrawalName = 'ATM Cash Withdrawal';
export const atmCashDepositName = 'ATM Cash Deposit';
/** Any name a reply may give the cash side of a withdrawal or deposit. */
export const cashCounterpartyPattern = /\b(?:atm|cash|bank)\b/i;
export const marketplaceCounterpartyName = 'Marketplace';
export const cryptoCounterpartyName = 'Crypto Exchange';

type BankCashDirection = 'withdraw' | 'deposit';

export interface BankCashOperationRequest {
  characterName: string;
  direction: BankCashDirection;
  amount: number;
  bankBalance: number;
  devices: CharacterDevices;
  turnId?: string;
  note?: string;
}

export type BankCashOperationResult =
  | {
      ok: true;
      devices: CharacterDevices;
      bankTransfer: BankTransferRecord;
      bankBalanceAfter: number;
      walletCashAfter: number;
    }
  | {
      ok: false;
      error: string;
    };

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

function validateBankCashOperation(req: BankCashOperationRequest): string | null {
  const amount = roundUsd(req.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return 'Enter an amount greater than $0.00.';
  }
  const walletAccess = resolveWalletAccess(req.devices);
  if (!walletAccess.ok) {
    return walletAccess.reason;
  }
  if (req.direction === 'withdraw') {
    const availableBank = roundUsd(req.bankBalance);
    if (amount > availableBank) {
      return `Not enough bank balance to withdraw $${amount.toFixed(2)} (available: $${Math.max(0, availableBank).toFixed(2)}).`;
    }
    return null;
  }
  if (!hasSufficientCash(req.devices.wallet, 'USD', amount)) {
    const have = getWalletCashTotal(req.devices.wallet, 'USD');
    return `Not enough physical cash in wallet to deposit $${amount.toFixed(2)} (carrying: $${have.toFixed(2)}).`;
  }
  return null;
}

/**
 * Atomically validates and prepares both sides of a bank <-> physical wallet USD cash movement.
 * When `turnId` is provided, snapshots `devices` under `beginTurnInventory(devices, turnId)` first
 * so undoing or regenerating that turn rolls back physical wallet cash alongside the bank transfer message.
 */
export function applyBankCashOperation(req: BankCashOperationRequest): BankCashOperationResult {
  const amount = roundUsd(req.amount);
  const validationError = validateBankCashOperation({ ...req, amount });
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const baseDevices = req.turnId ? beginTurnInventory(req.devices, req.turnId) : req.devices;
  const trimmedNote = req.note?.trim();

  if (req.direction === 'withdraw') {
    const res = applyDeviceTransition(baseDevices, {
      type: 'receive-cash',
      currency: 'USD',
      amount,
      source: trimmedNote || 'ATM cash withdrawal',
    });
    if (res.error) {
      return { ok: false, error: res.error };
    }
    const finalDevices = req.turnId
      ? withoutPanelUndo(applyDeviceTransition(res.state, { type: 'record-turn-id', turnId: req.turnId }).state)
      : res.state;
    return {
      ok: true,
      devices: finalDevices,
      bankTransfer: {
        from: req.characterName,
        to: atmCashWithdrawalName,
        amount,
        note: trimmedNote || 'ATM cash withdrawal',
      },
      bankBalanceAfter: roundUsd(req.bankBalance - amount),
      walletCashAfter: getWalletCashTotal(finalDevices.wallet, 'USD'),
    };
  }

  const res = applyDeviceTransition(baseDevices, {
    type: 'spend-cash',
    currency: 'USD',
    amount,
    reason: trimmedNote || 'ATM cash deposit',
  });
  if (res.error) {
    return { ok: false, error: res.error };
  }
  const finalDevices = req.turnId
    ? withoutPanelUndo(applyDeviceTransition(res.state, { type: 'record-turn-id', turnId: req.turnId }).state)
    : res.state;
  return {
    ok: true,
    devices: finalDevices,
    bankTransfer: {
      from: atmCashDepositName,
      to: req.characterName,
      amount,
      note: trimmedNote || 'ATM cash deposit',
    },
    bankBalanceAfter: roundUsd(req.bankBalance + amount),
    walletCashAfter: getWalletCashTotal(finalDevices.wallet, 'USD'),
  };
}

import type { BankTransferRecord, TurnRecord } from '../types';
import { cryptoCounterpartyName } from './bankCashLink';
import {
  applyDeviceTransition,
  beginTurnInventory,
  withoutPanelUndo,
  type CharacterDevices,
} from './deviceInventory';

export type CryptoSymbol = 'GHOST' | 'NEON' | 'VLT' | 'ASTR' | 'KRYP';

export interface CryptoCoinDefinition {
  symbol: CryptoSymbol;
  name: string;
  tagline: string;
  initialPrice: number;
  /** Per-turn normal drift ceiling (e.g. 0.08 = ±8%). */
  volatility: number;
  accent: string;
}

export const cryptoCoinCatalog: readonly CryptoCoinDefinition[] = [
  {
    symbol: 'VLT',
    name: 'VaultBit',
    tagline: 'Heavyweight digital reserve ledger',
    initialPrice: 2450,
    volatility: 0.035,
    accent: '#f59e0b',
  },
  {
    symbol: 'NEON',
    name: 'NeonChain',
    tagline: 'Smart-mesh compute & synth contracts',
    initialPrice: 148,
    volatility: 0.075,
    accent: '#38bdf8',
  },
  {
    symbol: 'ASTR',
    name: 'AstraFlux',
    tagline: 'Cross-city instant settlement token',
    initialPrice: 34.2,
    volatility: 0.06,
    accent: '#a78bfa',
  },
  {
    symbol: 'GHOST',
    name: 'GhostCoin',
    tagline: 'Zero-trace Nightshift privacy currency',
    initialPrice: 12.5,
    volatility: 0.12,
    accent: '#34d399',
  },
  {
    symbol: 'KRYP',
    name: 'KryptonDog',
    tagline: 'Hyper-volatile street meme token',
    initialPrice: 0.85,
    volatility: 0.19,
    accent: '#fb7185',
  },
];

export const cryptoSymbols: readonly CryptoSymbol[] = cryptoCoinCatalog.map((c) => c.symbol);

interface CryptoCoinMarket {
  price: number;
  previousPrice: number;
  history: number[];
  lastHeadline?: string;
}

interface CryptoHolding {
  units: number;
  totalCostUsd: number;
}

interface CryptoTradeRecord {
  id: string;
  kind: 'buy' | 'sell';
  symbol: CryptoSymbol;
  units: number;
  pricePerUnit: number;
  usdAmount: number;
  at: string;
}

/** One shared market: every character sees the same prices. */
export type CryptoMarket = Record<CryptoSymbol, CryptoCoinMarket>;

export interface CryptoState {
  holdings: Record<CryptoSymbol, CryptoHolding>;
  trades: CryptoTradeRecord[];
}

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundCryptoPrice(value: number): number {
  if (value >= 100) return Math.round(value * 100) / 100;
  if (value >= 1) return Math.round(value * 1000) / 1000;
  return Math.max(0.01, Math.round(value * 10000) / 10000);
}

export function roundCoinUnits(value: number): number {
  return Math.max(0, Math.round(value * 1_000_000) / 1_000_000);
}

export function formatCryptoPrice(price: number): string {
  if (price >= 100) {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(price);
  }
  if (price >= 1) {
    return `$${price.toFixed(2)}`;
  }
  return `$${price.toFixed(4)}`;
}

export function formatCoinUnits(units: number): string {
  if (units === 0) return '0';
  if (units >= 100) return units.toFixed(2).replace(/\.?0+$/, '');
  if (units >= 1) return units.toFixed(4).replace(/\.?0+$/, '');
  return units.toFixed(6).replace(/\.?0+$/, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function newTradeId(): string {
  return `ct-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffff).toString(36)}`;
}

function isCryptoSymbol(value: unknown): value is CryptoSymbol {
  return typeof value === 'string' && (cryptoSymbols as readonly string[]).includes(value);
}

export function initialCryptoMarket(): CryptoMarket {
  return Object.fromEntries(cryptoCoinCatalog.map((def) => [def.symbol, {
    price: def.initialPrice,
    previousPrice: def.initialPrice,
    history: [
      roundCryptoPrice(def.initialPrice * 0.97),
      roundCryptoPrice(def.initialPrice * 1.01),
      roundCryptoPrice(def.initialPrice * 0.99),
      def.initialPrice,
    ],
  }])) as CryptoMarket;
}

export function emptyCryptoState(): CryptoState {
  return {
    holdings: Object.fromEntries(cryptoSymbols.map((sym) => [sym, { units: 0, totalCostUsd: 0 }])) as CryptoState['holdings'],
    trades: [],
  };
}

export function normalizeCryptoState(raw: unknown): CryptoState {
  const { holdings } = emptyCryptoState();
  if (!isRecord(raw)) return { holdings, trades: [] };
  const rawHoldings = isRecord(raw.holdings) ? raw.holdings : {};
  for (const sym of cryptoSymbols) {
    const h = rawHoldings[sym];
    if (isRecord(h) && typeof h.units === 'number' && Number.isFinite(h.units) && h.units > 0) {
      const totalCostUsd =
        typeof h.totalCostUsd === 'number' && Number.isFinite(h.totalCostUsd) && h.totalCostUsd >= 0
          ? roundUsd(h.totalCostUsd)
          : 0;
      holdings[sym] = { units: roundCoinUnits(h.units), totalCostUsd };
    }
  }

  const trades: CryptoTradeRecord[] = Array.isArray(raw.trades)
    ? raw.trades
        .filter(isRecord)
        .flatMap((entry): CryptoTradeRecord[] => {
          const kind = entry.kind === 'buy' || entry.kind === 'sell' ? entry.kind : null;
          const symbol = isCryptoSymbol(entry.symbol) ? entry.symbol : null;
          const units = typeof entry.units === 'number' ? roundCoinUnits(entry.units) : 0;
          const pricePerUnit = typeof entry.pricePerUnit === 'number' ? roundCryptoPrice(entry.pricePerUnit) : 0;
          const usdAmount = typeof entry.usdAmount === 'number' ? roundUsd(entry.usdAmount) : 0;
          if (!kind || !symbol || units <= 0 || pricePerUnit <= 0 || usdAmount <= 0) return [];
          return [{
            id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : newTradeId(),
            kind,
            symbol,
            units,
            pricePerUnit,
            usdAmount,
            at: typeof entry.at === 'string' && entry.at.trim() ? entry.at : new Date().toISOString(),
          }];
        })
        .slice(-50)
    : [];

  return { holdings, trades };
}

/** Deterministic hash in [-1, 1] for reproducible turn-by-turn price drift. */
function seededSignedFloat(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const unsigned = h >>> 0;
  return (unsigned / 0xffffffff) * 2 - 1;
}

interface CryptoStoryShock {
  symbol: CryptoSymbol | 'ALL';
  direction: 'surge' | 'crash';
  extreme: boolean;
  headline: string;
}

const coinMatchers: ReadonlyArray<{ symbol: CryptoSymbol; regex: RegExp }> = [
  { symbol: 'GHOST', regex: /\bghost(?:[\s-]?coin|\s+token)\b/i },
  { symbol: 'NEON', regex: /\bneon(?:chain|\s+coin|\s+token)\b/i },
  { symbol: 'VLT', regex: /\b(?:vaultbit|vlt)\b/i },
  { symbol: 'ASTR', regex: /\b(?:astraflux|astr\s+coin)\b/i },
  { symbol: 'KRYP', regex: /\b(?:kryptondog|kryp\s+coin)\b/i },
];
const marketPattern = /\b(?:crypto(?:currency|currencies)?|coin|token)\s+(?:market|prices?)\b|\bcrypto(?:currency|currencies)?\s+(?:has\s+|have\s+|just\s+)?(?:surge|pump|rall|skyrocket|moon|soar|spike|crash|tank|plummet|collapse|plunge)/i;
const surgePattern = /\b(?:surg(?:ed|es|ing)|pump(?:ed|s|ing)|rall(?:ied|ies|ying)|skyrocket(?:ed|s|ing)|moon(?:ed|s|ing)|soar(?:ed|s|ing)|spik(?:ed|es|ing)|bull\s+run)\b/i;
const crashPattern = /\b(?:crash(?:ed|es|ing)|tank(?:ed|s|ing)|plummet(?:ed|s|ing)|collaps(?:ed|es|ing)|rugged|rug-pulled|freefall|wiped\s+out|plung(?:ed|es|ing))\b/i;
const extremePattern = /\b(?:skyrocket\w*|moon(?:ed|s|ing)|plummet\w*|collaps\w*|rugged|rug-pulled|freefall|wiped\s+out)\b/i;

/**
 * Crypto news in the turn text. The coin and what happened to it must share a
 * sentence, so "crashed on the couch" never moves a price.
 */
export function detectCryptoStoryShocks(text: string): CryptoStoryShock[] {
  const shocks = new Map<CryptoSymbol | 'ALL', CryptoStoryShock>();
  for (const sentence of text.split(/[.!?\n]+/)) {
    const named = coinMatchers.filter((coin) => coin.regex.test(sentence)).map((coin) => coin.symbol);
    if (named.length === 0 && !marketPattern.test(sentence)) continue;
    const surge = surgePattern.test(sentence);
    // Both at once ("crashed after it surged") is not a clear story event.
    if (surge === crashPattern.test(sentence)) continue;
    const extreme = extremePattern.test(sentence);
    for (const symbol of named.length > 0 ? named : ['ALL' as const]) {
      shocks.set(symbol, {
        symbol,
        direction: surge ? 'surge' : 'crash',
        extreme,
        headline: symbol === 'ALL'
          ? `Broad crypto market ${surge ? 'rally' : 'sell-off'}`
          : `${symbol} ${surge ? 'surged' : 'plunged'} on the news`,
      });
    }
  }
  return [...shocks.values()];
}

/** Moves every coin for one story turn: a small drift plus any rally or crash the story told. */
export function advanceCryptoMarket(market: CryptoMarket, turnId: string, storyText: string): CryptoMarket {
  const shocks = detectCryptoStoryShocks(storyText);
  return Object.fromEntries(cryptoCoinCatalog.map((def) => {
    const coin = market[def.symbol];
    // Slight upward bias (+0.4%) keeps coins from decaying to zero over long campaigns.
    let change = seededSignedFloat(`${turnId}:${def.symbol}:drift`) * def.volatility + 0.004;
    let headline = coin.lastHeadline;
    for (const shock of shocks) {
      if (shock.symbol !== def.symbol && shock.symbol !== 'ALL') continue;
      change += shock.direction === 'surge' ? (shock.extreme ? 0.65 : 0.3) : (shock.extreme ? -0.52 : -0.28);
      headline = shock.headline;
    }
    const price = roundCryptoPrice(coin.price * Math.max(0.15, 1 + change));
    return [def.symbol, {
      price,
      previousPrice: coin.price,
      history: [...coin.history, price].slice(-24),
      ...(headline ? { lastHeadline: headline } : {}),
    }];
  })) as CryptoMarket;
}

/**
 * Prices are never stored: like bank balances they are replayed from the story, so undo,
 * regenerate and loading a save always agree. Buying or texting directly is not a story turn.
 */
export function cryptoMarketForTurns(turns: ReadonlyArray<Pick<TurnRecord, 'id' | 'directAction' | 'input' | 'output'>>): CryptoMarket {
  return turns.reduce(
    (market, turn) => turn.directAction
      ? market
      : advanceCryptoMarket(market, turn.id, `${turn.input.graphText}\n${turn.output.graphText}`),
    initialCryptoMarket(),
  );
}

export function cryptoPortfolioSummary(state: CryptoState, market: CryptoMarket): {
  totalValueUsd: number;
  totalCostUsd: number;
  pnlUsd: number;
} {
  let totalValueUsd = 0;
  let totalCostUsd = 0;
  for (const sym of cryptoSymbols) {
    const h = state.holdings[sym];
    if (h && h.units > 0) {
      totalValueUsd += h.units * market[sym].price;
      totalCostUsd += h.totalCostUsd;
    }
  }
  totalValueUsd = roundUsd(totalValueUsd);
  totalCostUsd = roundUsd(totalCostUsd);
  return {
    totalValueUsd,
    totalCostUsd,
    pnlUsd: roundUsd(totalValueUsd - totalCostUsd),
  };
}

export interface CryptoBuyRequest {
  characterName: string;
  symbol: CryptoSymbol;
  usdAmount: number;
  price: number;
  bankBalance: number;
  devices: CharacterDevices;
  turnId?: string;
}

export interface CryptoSellRequest {
  characterName: string;
  symbol: CryptoSymbol;
  units: number;
  price: number;
  devices: CharacterDevices;
  turnId?: string;
}

export type CryptoTradeResult =
  | {
      ok: true;
      devices: CharacterDevices;
      bankTransfer: BankTransferRecord;
      unitsTraded: number;
      usdAmount: number;
      pricePerUnit: number;
    }
  | {
      ok: false;
      error: string;
    };

export function applyCryptoBuy(req: CryptoBuyRequest): CryptoTradeResult {
  const usdAmount = roundUsd(req.usdAmount);
  if (!Number.isFinite(usdAmount) || usdAmount < 1) {
    return { ok: false, error: 'Minimum crypto purchase is $1.00.' };
  }
  const availableBank = roundUsd(req.bankBalance);
  if (usdAmount > availableBank) {
    return {
      ok: false,
      error: `Not enough bank balance to buy $${usdAmount.toFixed(2)} of ${req.symbol} (available: $${Math.max(0, availableBank).toFixed(2)}).`,
    };
  }

  const crypto = req.devices.crypto ? normalizeCryptoState(req.devices.crypto) : emptyCryptoState();

  const units = roundCoinUnits(usdAmount / req.price);
  if (units <= 0) {
    return { ok: false, error: 'Purchase amount is too small for the current coin price.' };
  }

  let working = req.turnId ? beginTurnInventory(req.devices, req.turnId) : req.devices;
  const prevHolding = crypto.holdings[req.symbol] ?? { units: 0, totalCostUsd: 0 };
  const updatedHolding: CryptoHolding = {
    units: roundCoinUnits(prevHolding.units + units),
    totalCostUsd: roundUsd(prevHolding.totalCostUsd + usdAmount),
  };
  const trade: CryptoTradeRecord = {
    id: newTradeId(),
    kind: 'buy',
    symbol: req.symbol,
    units,
    pricePerUnit: req.price,
    usdAmount,
    at: new Date().toISOString(),
  };

  working = {
    ...working,
    crypto: {
      ...crypto,
      holdings: {
        ...crypto.holdings,
        [req.symbol]: updatedHolding,
      },
      trades: [...crypto.trades, trade].slice(-50),
    },
  };
  if (req.turnId) {
    working = withoutPanelUndo(applyDeviceTransition(working, { type: 'record-turn-id', turnId: req.turnId }).state);
  }

  return {
    ok: true,
    devices: working,
    bankTransfer: {
      from: req.characterName,
      to: cryptoCounterpartyName,
      amount: usdAmount,
      note: `Bought ${formatCoinUnits(units)} ${req.symbol} @ ${formatCryptoPrice(req.price)}`,
    },
    unitsTraded: units,
    usdAmount,
    pricePerUnit: req.price,
  };
}

export function applyCryptoSell(req: CryptoSellRequest): CryptoTradeResult {
  const crypto = req.devices.crypto ? normalizeCryptoState(req.devices.crypto) : emptyCryptoState();
  const prevHolding = crypto.holdings[req.symbol] ?? { units: 0, totalCostUsd: 0 };
  if (prevHolding.units <= 0) {
    return { ok: false, error: `You do not hold any ${req.symbol} to sell.` };
  }
  const requestedUnits = roundCoinUnits(req.units);
  if (!Number.isFinite(requestedUnits) || requestedUnits <= 0) {
    return { ok: false, error: `Enter an amount of ${req.symbol} greater than 0.` };
  }
  if (requestedUnits > prevHolding.units + 1e-6) {
    return {
      ok: false,
      error: `Cannot sell ${formatCoinUnits(requestedUnits)} ${req.symbol} (holding: ${formatCoinUnits(prevHolding.units)} ${req.symbol}).`,
    };
  }
  const unitsToSell = Math.min(prevHolding.units, requestedUnits);
  const payoutUsd = roundUsd(unitsToSell * req.price);
  if (payoutUsd < 0.01) {
    return { ok: false, error: 'Sale value must be at least $0.01.' };
  }

  let working = req.turnId ? beginTurnInventory(req.devices, req.turnId) : req.devices;
  const remainingUnits = roundCoinUnits(Math.max(0, prevHolding.units - unitsToSell));
  const remainingRatio = prevHolding.units > 0 ? remainingUnits / prevHolding.units : 0;
  const updatedHolding: CryptoHolding = {
    units: remainingUnits,
    totalCostUsd: remainingUnits > 0 ? roundUsd(prevHolding.totalCostUsd * remainingRatio) : 0,
  };
  const trade: CryptoTradeRecord = {
    id: newTradeId(),
    kind: 'sell',
    symbol: req.symbol,
    units: unitsToSell,
    pricePerUnit: req.price,
    usdAmount: payoutUsd,
    at: new Date().toISOString(),
  };

  working = {
    ...working,
    crypto: {
      ...crypto,
      holdings: {
        ...crypto.holdings,
        [req.symbol]: updatedHolding,
      },
      trades: [...crypto.trades, trade].slice(-50),
    },
  };
  if (req.turnId) {
    working = withoutPanelUndo(applyDeviceTransition(working, { type: 'record-turn-id', turnId: req.turnId }).state);
  }

  return {
    ok: true,
    devices: working,
    bankTransfer: {
      from: cryptoCounterpartyName,
      to: req.characterName,
      amount: payoutUsd,
      note: `Sold ${formatCoinUnits(unitsToSell)} ${req.symbol} @ ${formatCryptoPrice(req.price)}`,
    },
    unitsTraded: unitsToSell,
    usdAmount: payoutUsd,
    pricePerUnit: req.price,
  };
}

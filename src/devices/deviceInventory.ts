// Devices, inventory, physical wallet, and Nightshift access — per-character persisted state.
//
// Design notes:
// - The phone keeps its existing behavior (owned + carried by default). This
//   module only tracks its physical display condition for the overlay effect.
// - The laptop and every inventory item default to "no established possession":
//   a character never automatically gets one. Access is granted only through
//   validated transitions, each recorded in the event log.
// - The physical wallet is a tangible item containing physical cash and cards,
//   strictly separate from the digital Banking phone app and digital balances.
// - Nightshift OS is closed by default and requires an explicit, validated
//   grant before any Nightshift content is shown. There is no implicit access.
import { formatLaptopAppsForPrompt, stripLaptopTurn } from './laptopData';
import { normalizeMarketplaceState, type MarketplaceState } from './marketplaceData';
import { cryptoSymbols, formatCoinUnits, normalizeCryptoState, type CryptoState } from './cryptoData';

export type DeviceKind = 'phone' | 'laptop';

export type DisplayCondition =
  | 'normal'
  | 'scratched'
  | 'cracked'
  | 'shattered'
  | 'dead-pixels'
  | 'flickering'
  | 'black';

type DeviceOwnership = 'none' | 'owned' | 'borrowed';
type DevicePossession = 'carried' | 'stored' | 'placed' | 'lost' | 'none';
type DevicePower = 'on' | 'off' | 'dead';

interface DeviceState {
  ownership: DeviceOwnership;
  possession: DevicePossession;
  /** Container id when possession === 'stored'. */
  containerId: string | null;
  /** Place id when possession === 'placed'. */
  placeId: string | null;
  power: DevicePower;
  locked: boolean;
  display: DisplayCondition;
  label: string;
}

export type ItemKind =
  | 'credential'
  | 'document'
  | 'storage'
  | 'tool'
  | 'keepsake'
  | 'consumable'
  | 'other';

export type ItemLocation =
  | { type: 'carried' }
  | { type: 'container'; containerId: string }
  | { type: 'place'; placeId: string }
  | { type: 'lost' };

export interface InventoryItem {
  id: string;
  name: string;
  kind: ItemKind;
  tags: string[];
  location: ItemLocation;
  notes: string;
  quantity?: number;
}

interface DeviceContainer {
  id: string;
  name: string;
  /** False = the bag itself is stored elsewhere / left behind. */
  carried: boolean;
}

interface DevicePlace {
  id: string;
  name: string;
}

interface CharacterWhereabouts {
  /** Place id, or null when the character's location is on-person / unknown. */
  placeId: string | null;
  label: string;
}

interface NightshiftAccess {
  unlocked: boolean;
  handle: string | null;
  inviteId: string | null;
  grantedAt: string | null;
  grantReason: string | null;
}

interface DeviceEvent {
  at: string;
  kind: string;
  detail: string;
  confidence?: 'high' | 'medium';
  source?: 'manual' | 'llm' | 'heuristic';
}

interface CharacterDevicesSnapshot {
  devices: Record<DeviceKind, DeviceState>;
  wallet: PhysicalWallet;
  items: InventoryItem[];
  containers: DeviceContainer[];
  places: DevicePlace[];
  whereabouts: CharacterWhereabouts;
  nightshift: NightshiftAccess;
  marketplace?: MarketplaceState;
  crypto?: CryptoState;
}

// ---------------------------------------------------------------------------
// Physical Wallet: cash, cards, receipts, and possession
// ---------------------------------------------------------------------------

interface PhysicalCash {
  currency: string; // e.g. 'USD', 'IDR', 'EUR', 'GBP'
  amount: number; // must always be >= 0
  denominations?: Record<string, number>;
}

export type WalletCardKind =
  | 'debit'
  | 'credit'
  | 'id'
  | 'membership'
  | 'business'
  | 'transit'
  | 'other';

interface WalletCard {
  id: string;
  name: string;
  kind: WalletCardKind;
  issuer?: string;
  last4?: string;
  cardholder?: string;
  notes?: string;
}

interface WalletReceipt {
  id: string;
  title: string;
  amount?: number;
  currency?: string;
  date?: string;
  notes?: string;
}

export interface PhysicalWallet {
  id: string;
  label: string;
  possession: DevicePossession;
  containerId: string | null;
  placeId: string | null;
  cash: PhysicalCash[];
  cards: WalletCard[];
  receipts: WalletReceipt[];
  notes?: string;
}

export interface CharacterDevices {
  version: 1;
  devices: Record<DeviceKind, DeviceState>;
  wallet: PhysicalWallet;
  items: InventoryItem[];
  containers: DeviceContainer[];
  places: DevicePlace[];
  whereabouts: CharacterWhereabouts;
  nightshift: NightshiftAccess;
  /** Opaque per-app laptop data (browser, mail, docs, ...). Each app normalizes its own slice. */
  laptopApps: Record<string, unknown>;
  /** Marketplace listings and order history for this character. */
  marketplace?: MarketplaceState;
  /** Crypto holdings and trades for this character; coin prices are replayed from the story turns. */
  crypto?: CryptoState;
  log: DeviceEvent[];
  /** Processed turn IDs to guarantee idempotency on retries/restoration. */
  appliedTurnIds?: string[];
  /** Bounded stack of prior snapshots for one-click inventory undo (P2-8). */
  undoStack?: CharacterDevicesSnapshot[];
  /** State before each automatic turn update, so undoing or regenerating that turn can roll it back. */
  turnHistory?: TurnInventoryCheckpoint[];
}

interface TurnInventoryCheckpoint {
  turnId: string;
  before: CharacterDevicesSnapshot;
  /** undoStack length when the turn started; later undo entries belong to the turn. */
  undoDepth: number;
}

export type DevicesByCharacter = Record<string, CharacterDevices>;

function snapshotOf(dev: CharacterDevices): CharacterDevicesSnapshot {
  return {
    devices: dev.devices,
    wallet: dev.wallet,
    items: dev.items,
    containers: dev.containers,
    places: dev.places,
    whereabouts: dev.whereabouts,
    nightshift: dev.nightshift,
    marketplace: dev.marketplace,
    crypto: dev.crypto,
  };
}

function newDeviceId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffff).toString(36)}`;
}

function defaultDeviceState(kind: DeviceKind): DeviceState {
  // The phone preserves its long-standing behavior: owned and carried.
  // The laptop defaults to no established possession (never automatic).
  return kind === 'phone'
    ? { ownership: 'owned', possession: 'carried', containerId: null, placeId: null, power: 'on', locked: false, display: 'normal', label: 'Phone' }
    : { ownership: 'none', possession: 'none', containerId: null, placeId: null, power: 'off', locked: false, display: 'normal', label: 'Laptop' };
}

function defaultPhysicalWallet(): PhysicalWallet {
  return {
    id: 'wallet-primary',
    label: 'Leather Bifold Wallet',
    possession: 'carried',
    containerId: null,
    placeId: null,
    cash: [{ currency: 'USD', amount: 0 }],
    cards: [],
    receipts: [],
  };
}

export function emptyCharacterDevices(): CharacterDevices {
  return {
    version: 1,
    devices: { phone: defaultDeviceState('phone'), laptop: defaultDeviceState('laptop') },
    wallet: defaultPhysicalWallet(),
    items: [],
    containers: [],
    places: [],
    whereabouts: { placeId: null, label: 'On person' },
    nightshift: { unlocked: false, handle: null, inviteId: null, grantedAt: null, grantReason: null },
    laptopApps: {},
    log: [],
    appliedTurnIds: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function normalizeDeviceState(raw: unknown, kind: DeviceKind): DeviceState {
  const fallback = defaultDeviceState(kind);
  if (!isRecord(raw)) return fallback;
  const ownership: DeviceOwnership =
    raw.ownership === 'owned' || raw.ownership === 'borrowed' || raw.ownership === 'none'
      ? raw.ownership : fallback.ownership;
  const possession: DevicePossession =
    raw.possession === 'carried' || raw.possession === 'stored' || raw.possession === 'placed' ||
    raw.possession === 'lost' || raw.possession === 'none'
      ? raw.possession : fallback.possession;
  const power: DevicePower =
    raw.power === 'on' || raw.power === 'off' || raw.power === 'dead' ? raw.power : fallback.power;
  const display: DisplayCondition =
    raw.display === 'normal' || raw.display === 'scratched' || raw.display === 'cracked' ||
    raw.display === 'shattered' || raw.display === 'dead-pixels' ||
    raw.display === 'flickering' || raw.display === 'black'
      ? raw.display : fallback.display;
  return {
    ownership,
    possession,
    containerId: typeof raw.containerId === 'string' ? raw.containerId : null,
    placeId: typeof raw.placeId === 'string' ? raw.placeId : null,
    power,
    locked: typeof raw.locked === 'boolean' ? raw.locked : fallback.locked,
    display,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : fallback.label,
  };
}

function normalizePhysicalWallet(raw: unknown): PhysicalWallet {
  const fallback = defaultPhysicalWallet();
  if (!isRecord(raw)) return fallback;

  const possession: DevicePossession =
    raw.possession === 'carried' || raw.possession === 'stored' || raw.possession === 'placed' ||
    raw.possession === 'lost' || raw.possession === 'none'
      ? raw.possession
      : fallback.possession;

  const cashList: PhysicalCash[] = [];
  if (Array.isArray(raw.cash)) {
    for (const entry of raw.cash) {
      if (isRecord(entry) && typeof entry.currency === 'string' && typeof entry.amount === 'number') {
        const amount = Math.max(0, Math.round(entry.amount * 100) / 100);
        const curr = entry.currency.trim().toUpperCase() || 'USD';
        const existing = cashList.find((c) => c.currency === curr);
        if (existing) {
          existing.amount += amount;
        } else {
          cashList.push({
            currency: curr,
            amount,
            denominations: isRecord(entry.denominations) ? (entry.denominations as Record<string, number>) : undefined,
          });
        }
      }
    }
  }
  if (cashList.length === 0) {
    cashList.push({ currency: 'USD', amount: 0 });
  }

  const cards: WalletCard[] = [];
  if (Array.isArray(raw.cards)) {
    for (const entry of raw.cards) {
      if (isRecord(entry) && typeof entry.name === 'string' && entry.name.trim()) {
        const kind: WalletCardKind =
          entry.kind === 'debit' || entry.kind === 'credit' || entry.kind === 'id' ||
          entry.kind === 'membership' || entry.kind === 'business' || entry.kind === 'transit'
            ? entry.kind
            : 'other';
        cards.push({
          id: asString(entry.id, newDeviceId('card')),
          name: entry.name.trim(),
          kind,
          issuer: typeof entry.issuer === 'string' ? entry.issuer.trim() : undefined,
          last4: typeof entry.last4 === 'string' ? entry.last4.trim().slice(-4) : undefined,
          cardholder: typeof entry.cardholder === 'string' ? entry.cardholder.trim() : undefined,
          notes: typeof entry.notes === 'string' ? entry.notes.trim() : undefined,
        });
      }
    }
  }

  const receipts: WalletReceipt[] = [];
  if (Array.isArray(raw.receipts)) {
    for (const entry of raw.receipts) {
      if (isRecord(entry) && typeof entry.title === 'string' && entry.title.trim()) {
        receipts.push({
          id: asString(entry.id, newDeviceId('rcpt')),
          title: entry.title.trim(),
          amount: typeof entry.amount === 'number' ? Math.max(0, entry.amount) : undefined,
          currency: typeof entry.currency === 'string' ? entry.currency.trim().toUpperCase() : 'USD',
          date: typeof entry.date === 'string' ? entry.date.trim() : undefined,
          notes: typeof entry.notes === 'string' ? entry.notes.trim() : undefined,
        });
      }
    }
  }

  return {
    id: asString(raw.id, fallback.id),
    label: asString(raw.label, fallback.label),
    possession,
    containerId: typeof raw.containerId === 'string' ? raw.containerId : null,
    placeId: typeof raw.placeId === 'string' ? raw.placeId : null,
    cash: cashList,
    cards,
    receipts,
    notes: typeof raw.notes === 'string' ? raw.notes.trim() : undefined,
  };
}

/** Robust normalization for character devices, maintaining backwards compatibility. */
export function normalizeCharacterDevices(raw: unknown): CharacterDevices {
  const fallback = emptyCharacterDevices();
  if (!isRecord(raw)) return fallback;

  const devicesRaw = isRecord(raw.devices) ? raw.devices : {};
  const devices: Record<DeviceKind, DeviceState> = {
    phone: normalizeDeviceState(devicesRaw.phone, 'phone'),
    laptop: normalizeDeviceState(devicesRaw.laptop, 'laptop'),
  };

  const wallet = normalizePhysicalWallet(raw.wallet);

  const items: InventoryItem[] = [];
  if (Array.isArray(raw.items)) {
    for (const item of raw.items) {
      if (isRecord(item) && typeof item.name === 'string' && item.name.trim()) {
        const trimmedName = item.name.trim();
        // Scrub corrupted heuristic prepositional artifacts from earlier saves (e.g. "Paper with both hands")
        if (/\bwith (?:both|one|two|his|her|their|my) hands?\b/i.test(trimmedName)) {
          continue;
        }
        const kind: ItemKind =
          item.kind === 'credential' || item.kind === 'document' || item.kind === 'storage' ||
          item.kind === 'tool' || item.kind === 'keepsake' || item.kind === 'consumable'
            ? item.kind : 'other';
        let location: ItemLocation = { type: 'carried' };
        if (isRecord(item.location)) {
          if (item.location.type === 'container' && typeof item.location.containerId === 'string') {
            location = { type: 'container', containerId: item.location.containerId };
          } else if (item.location.type === 'place' && typeof item.location.placeId === 'string') {
            location = { type: 'place', placeId: item.location.placeId };
          } else if (item.location.type === 'lost') {
            location = { type: 'lost' };
          }
        }
        const quantity = typeof item.quantity === 'number' && item.quantity > 0 ? Math.floor(item.quantity) : 1;
        items.push({
          id: asString(item.id, newDeviceId('item')),
          name: item.name.trim(),
          kind,
          tags: Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string') : [],
          location,
          notes: asString(item.notes, ''),
          quantity,
        });
      }
    }
  }

  const containers: DeviceContainer[] = [];
  if (Array.isArray(raw.containers)) {
    for (const bag of raw.containers) {
      if (isRecord(bag) && typeof bag.name === 'string' && bag.name.trim()) {
        containers.push({
          id: asString(bag.id, newDeviceId('bag')),
          name: bag.name.trim(),
          carried: typeof bag.carried === 'boolean' ? bag.carried : true,
        });
      }
    }
  }

  const places: DevicePlace[] = [];
  if (Array.isArray(raw.places)) {
    for (const place of raw.places) {
      if (isRecord(place) && typeof place.name === 'string' && place.name.trim()) {
        places.push({
          id: asString(place.id, newDeviceId('place')),
          name: place.name.trim(),
        });
      }
    }
  }

  const whereaboutsRaw = isRecord(raw.whereabouts) ? raw.whereabouts : {};
  const whereabouts: CharacterWhereabouts = {
    placeId: typeof whereaboutsRaw.placeId === 'string' ? whereaboutsRaw.placeId : null,
    label: asString(whereaboutsRaw.label, 'On person'),
  };

  const nightshiftRaw = isRecord(raw.nightshift) ? raw.nightshift : {};
  const nightshift: NightshiftAccess = {
    unlocked: typeof nightshiftRaw.unlocked === 'boolean' ? nightshiftRaw.unlocked : false,
    handle: typeof nightshiftRaw.handle === 'string' ? nightshiftRaw.handle : null,
    inviteId: typeof nightshiftRaw.inviteId === 'string' ? nightshiftRaw.inviteId : null,
    grantedAt: typeof nightshiftRaw.grantedAt === 'string' ? nightshiftRaw.grantedAt : null,
    grantReason: typeof nightshiftRaw.grantReason === 'string' ? nightshiftRaw.grantReason : null,
  };

  const laptopApps = isRecord(raw.laptopApps) ? (raw.laptopApps as Record<string, unknown>) : {};
  const marketplace = isRecord(raw.marketplace) ? normalizeMarketplaceState(raw.marketplace) : undefined;
  const crypto = isRecord(raw.crypto) ? normalizeCryptoState(raw.crypto) : undefined;

  const log: DeviceEvent[] = [];
  if (Array.isArray(raw.log)) {
    for (const entry of raw.log) {
      if (isRecord(entry) && typeof entry.kind === 'string' && typeof entry.detail === 'string') {
        const confidence =
          entry.confidence === 'high' || entry.confidence === 'medium' ? entry.confidence : undefined;
        const source =
          entry.source === 'manual' || entry.source === 'llm' || entry.source === 'heuristic'
            ? entry.source
            : undefined;
        log.push({
          at: asString(entry.at, new Date().toISOString()),
          kind: entry.kind,
          detail: entry.detail,
          ...(confidence ? { confidence } : {}),
          ...(source ? { source } : {}),
        });
      }
    }
  }

  const appliedTurnIds: string[] = [];
  if (Array.isArray(raw.appliedTurnIds)) {
    for (const id of raw.appliedTurnIds) {
      if (typeof id === 'string' && id.trim()) appliedTurnIds.push(id.trim());
    }
  }

  const normalizeSnapshot = (snap: Record<string, unknown>) =>
    snapshotOf(normalizeCharacterDevices({ ...snap, undoStack: undefined, turnHistory: undefined }));

  const undoStack: CharacterDevicesSnapshot[] = [];
  if (Array.isArray(raw.undoStack)) {
    for (const snap of raw.undoStack.slice(-15)) {
      if (isRecord(snap)) undoStack.push(normalizeSnapshot(snap));
    }
  }

  const turnHistory: TurnInventoryCheckpoint[] = [];
  if (Array.isArray(raw.turnHistory)) {
    for (const entry of raw.turnHistory.slice(-turnHistoryLimit)) {
      if (isRecord(entry) && typeof entry.turnId === 'string' && isRecord(entry.before)) {
        turnHistory.push({
          turnId: entry.turnId,
          before: normalizeSnapshot(entry.before),
          undoDepth: typeof entry.undoDepth === 'number' ? Math.max(0, Math.floor(entry.undoDepth)) : 0,
        });
      }
    }
  }

  return {
    version: 1,
    devices,
    wallet,
    items,
    containers,
    places,
    whereabouts,
    nightshift,
    laptopApps,
    ...(marketplace ? { marketplace } : {}),
    ...(crypto ? { crypto } : {}),
    log: log.slice(-100),
    appliedTurnIds: appliedTurnIds.slice(-200),
    ...(undoStack.length > 0 ? { undoStack } : {}),
    ...(turnHistory.length > 0 ? { turnHistory } : {}),
  };
}

const turnHistoryLimit = 20;

/** Remember the state before an automatic turn update so the turn can be rolled back later. */
export function beginTurnInventory(dev: CharacterDevices, turnId: string): CharacterDevices {
  const checkpoint: TurnInventoryCheckpoint = { turnId, before: snapshotOf(dev), undoDepth: dev.undoStack?.length ?? 0 };
  const turnHistory = [...(dev.turnHistory ?? []).filter((entry) => entry.turnId !== turnId), checkpoint].slice(-turnHistoryLimit);
  return { ...dev, turnHistory };
}

/**
 * Money that also moved in the bank can only be taken back by undoing its turn: the
 * panel's own undo would reverse this half and leave the bank side standing.
 */
export function withoutPanelUndo(dev: CharacterDevices): CharacterDevices {
  const turnHistory = dev.turnHistory?.map((entry) => ({ ...entry, undoDepth: 0 }));
  return { ...dev, undoStack: undefined, ...(turnHistory ? { turnHistory } : {}) };
}

/**
 * Undo everything a turn's automatic update did (and any turn recorded after it),
 * and forget the turn id so a regenerated reply is extracted again.
 */
export function revertTurnInventory(dev: CharacterDevices, turnId: string): CharacterDevices {
  const history = dev.turnHistory ?? [];
  const index = history.findIndex((entry) => entry.turnId === turnId);
  const appliedTurnIds = (dev.appliedTurnIds ?? []).filter((id) => id !== turnId);
  const laptopApps = stripLaptopTurn(dev.laptopApps, turnId);
  if (index < 0) return { ...dev, appliedTurnIds, laptopApps };
  const { before, undoDepth } = history[index];
  const reverted: CharacterDevices = {
    ...dev,
    ...before,
    appliedTurnIds,
    laptopApps,
    undoStack: (dev.undoStack ?? []).slice(0, undoDepth),
    turnHistory: history.slice(0, index),
  };
  return logEvent(reverted, 'turn-revert', 'Rolled back the inventory changes of an undone or regenerated turn.', {
    source: 'manual',
    confidence: 'high',
  });
}

/** Roll back one turn for every character it touched. */
export function revertTurnInventoryForAll(all: DevicesByCharacter, turnId: string): DevicesByCharacter {
  let changed = false;
  const next: DevicesByCharacter = {};
  for (const [id, dev] of Object.entries(all)) {
    const touched = dev.turnHistory?.some((entry) => entry.turnId === turnId) || dev.appliedTurnIds?.includes(turnId);
    next[id] = touched ? revertTurnInventory(dev, turnId) : dev;
    changed ||= !!touched;
  }
  return changed ? next : all;
}

export function normalizeDevicesByCharacter(raw: unknown): DevicesByCharacter {
  if (!isRecord(raw)) return {};
  const out: DevicesByCharacter = {};
  for (const [key, value] of Object.entries(raw)) {
    const cleanKey = key.trim();
    if (cleanKey) {
      out[cleanKey] = normalizeCharacterDevices(value);
    }
  }
  return out;
}

export interface DeviceAccess {
  ok: boolean;
  reason: string;
}

function placeName(dev: CharacterDevices, placeId: string | null): string {
  if (!placeId) return 'unknown location';
  return dev.places.find((place) => place.id === placeId)?.name ?? 'unknown location';
}

/** Story-aware availability: can this character actually reach and use this device right now? */
export function resolveDeviceAccess(dev: CharacterDevices, kind: DeviceKind): DeviceAccess {
  const device = dev.devices[kind];
  const name = kind === 'laptop' ? 'laptop' : 'phone';
  if (device.ownership === 'none') {
    return kind === 'laptop'
      ? { ok: false, reason: 'No laptop has been established for this character yet.' }
      : { ok: false, reason: 'No phone has been established for this character yet.' };
  }
  if (device.possession === 'none' || device.possession === 'lost') {
    return { ok: false, reason: `The ${name} is ${device.possession === 'lost' ? 'lost' : 'not in this character’s possession'}.` };
  }
  if (device.possession === 'stored') {
    const bag = dev.containers.find((entry) => entry.id === device.containerId);
    if (!bag) return { ok: false, reason: `The ${name} is stored in an unknown container.` };
    if (!bag.carried) return { ok: false, reason: `The ${name} is inside “${bag.name}”, which this character is not carrying.` };
  }
  if (device.possession === 'placed') {
    if (device.placeId !== dev.whereabouts.placeId) {
      return {
        ok: false,
        reason: `The ${name} was left at ${placeName(dev, device.placeId)} while this character is at ${dev.whereabouts.label}.`,
      };
    }
  }
  if (device.power === 'dead') return { ok: false, reason: `The ${name}’s battery is dead.` };
  if (device.power === 'off') return { ok: false, reason: `The ${name} is powered off.` };
  if (device.locked) return { ok: false, reason: `The ${name} is locked.` };
  return { ok: true, reason: '' };
}

/** Story-aware wallet availability: can this character reach their physical wallet right now? */
export function resolveWalletAccess(dev: CharacterDevices): DeviceAccess {
  const wallet = dev.wallet;
  if (wallet.possession === 'lost') {
    return { ok: false, reason: 'The physical wallet is lost.' };
  }
  if (wallet.possession === 'none') {
    return { ok: false, reason: 'This character has no physical wallet in possession.' };
  }
  if (wallet.possession === 'stored') {
    const bag = dev.containers.find((entry) => entry.id === wallet.containerId);
    if (!bag) return { ok: false, reason: 'The wallet is stored in an unknown container.' };
    if (!bag.carried) return { ok: false, reason: `The wallet is inside “${bag.name}”, which is not being carried.` };
  }
  if (wallet.possession === 'placed') {
    if (wallet.placeId !== dev.whereabouts.placeId) {
      return {
        ok: false,
        reason: `The wallet was left at ${placeName(dev, wallet.placeId)} while this character is at ${dev.whereabouts.label}.`,
      };
    }
  }
  return { ok: true, reason: '' };
}

/** Get total physical cash in a specific currency. */
export function getWalletCashTotal(wallet: PhysicalWallet, currency = 'USD'): number {
  const curr = currency.trim().toUpperCase();
  const entry = wallet.cash.find((c) => c.currency.toUpperCase() === curr);
  return entry ? entry.amount : 0;
}

/** "$42.00", "IDR 125,000", or "12 XYZ" for codes Intl does not know. */
export function formatCash(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toLocaleString()} ${currency}`;
  }
}

/** Every non-zero currency in the wallet, e.g. "$42.00 · IDR 125,000"; "no cash" when empty. */
export function walletCashSummary(wallet: PhysicalWallet): string {
  const held = wallet.cash.filter((entry) => entry.amount > 0);
  return held.length > 0 ? held.map((entry) => formatCash(entry.amount, entry.currency)).join(' · ') : 'no cash';
}

/** Verify if physical wallet has at least `amount` in `currency`. */
export function hasSufficientCash(wallet: PhysicalWallet, currency: string, amount: number): boolean {
  if (amount <= 0) return true;
  return getWalletCashTotal(wallet, currency) >= amount;
}

/** Nightshift OS gate: laptop must be reachable AND access must have been explicitly granted. No implicit access. */
export function canEnterNightshift(dev: CharacterDevices): DeviceAccess {
  const laptop = resolveDeviceAccess(dev, 'laptop');
  if (!laptop.ok) return laptop;
  if (!dev.nightshift.unlocked) {
    return { ok: false, reason: 'Nightshift OS is not unlocked for this character. An invitation or explicit grant is required.' };
  }
  return { ok: true, reason: '' };
}

export type DeviceTransition =
  | { type: 'set-whereabouts'; placeId: string | null; label: string }
  | { type: 'add-container'; name: string }
  | { type: 'remove-container'; containerId: string }
  | { type: 'set-container-carried'; containerId: string; carried: boolean }
  | { type: 'add-place'; name: string }
  | { type: 'remove-place'; placeId: string }
  | { type: 'add-item'; name: string; kind: ItemKind; notes?: string; tags?: string[]; quantity?: number }
  | { type: 'update-item'; itemId: string; name?: string; kind?: ItemKind; quantity?: number; notes?: string }
  | { type: 'remove-item'; itemId: string }
  | { type: 'consume-item'; itemId: string; quantity?: number }
  | { type: 'move-item'; itemId: string; location: ItemLocation }
  | { type: 'drop-item'; itemId: string }
  | { type: 'set-device-ownership'; device: DeviceKind; ownership: DeviceOwnership }
  | { type: 'set-device-possession'; device: DeviceKind; possession: DevicePossession; containerId?: string | null; placeId?: string | null }
  | { type: 'set-device-power'; device: DeviceKind; power: DevicePower }
  | { type: 'set-device-lock'; device: DeviceKind; locked: boolean }
  | { type: 'set-device-display'; device: DeviceKind; display: DisplayCondition }
  | { type: 'set-device-label'; device: DeviceKind; label: string }
  | { type: 'acquire-device'; device: DeviceKind; label?: string }
  | { type: 'repair-device'; device: DeviceKind }
  | { type: 'grant-nightshift'; inviteItemId?: string; reason: string; handle?: string }
  | { type: 'revoke-nightshift'; reason: string }
  | { type: 'set-laptop-app'; app: string; data: unknown }
  | { type: 'set-marketplace-state'; marketplace: MarketplaceState }
  | { type: 'receive-cash'; currency: string; amount: number; denominations?: Record<string, number>; source?: string }
  | { type: 'spend-cash'; currency: string; amount: number; reason?: string }
  | { type: 'transfer-cash'; currency: string; amount: number; destination?: string }
  | { type: 'add-wallet-card'; card: Omit<WalletCard, 'id'> }
  | { type: 'remove-wallet-card'; cardId: string }
  | { type: 'add-wallet-receipt'; receipt: Omit<WalletReceipt, 'id'> }
  | { type: 'set-wallet-possession'; possession: DevicePossession; containerId?: string | null; placeId?: string | null }
  | { type: 'set-wallet-label'; label: string }
  | { type: 'record-turn-id'; turnId: string }
  | { type: 'undo-last-transition' };

export interface TransitionResult {
  state: CharacterDevices;
  error: string | null;
}

function logEvent(
  state: CharacterDevices,
  kind: string,
  detail: string,
  meta?: { confidence?: 'high' | 'medium'; source?: 'manual' | 'llm' | 'heuristic' },
): CharacterDevices {
  const entry: DeviceEvent = {
    at: new Date().toISOString(),
    kind,
    detail,
    ...(meta?.confidence ? { confidence: meta.confidence } : {}),
    ...(meta?.source ? { source: meta.source } : {}),
  };
  const log = [...state.log, entry].slice(-100);
  return { ...state, log };
}

/**
 * Validate and apply one inventory/device/wallet transition. Invalid transitions are
 * rejected with an error message and the state is returned unchanged.
 */
export function applyDeviceTransition(state: CharacterDevices, action: DeviceTransition): TransitionResult {
  if (action.type === 'undo-last-transition') {
    const stack = state.undoStack ?? [];
    if (stack.length === 0) {
      return { state, error: 'No previous inventory change to undo.' };
    }
    const prev = stack[stack.length - 1];
    const nextUndoStack = stack.slice(0, -1);
    const restored: CharacterDevices = { ...state, ...prev, undoStack: nextUndoStack };
    return {
      state: logEvent(restored, 'undo', 'Reverted last inventory/device state change.', {
        source: 'manual',
        confidence: 'high',
      }),
      error: null,
    };
  }

  const res = applyDeviceTransitionCore(state, action);
  if (
    !res.error &&
    res.state !== state &&
    action.type !== 'set-laptop-app' &&
    action.type !== 'set-marketplace-state' &&
    action.type !== 'record-turn-id'
  ) {
    const undoStack = [...(state.undoStack ?? []), snapshotOf(state)].slice(-15);
    return { state: { ...res.state, undoStack }, error: null };
  }
  return res;
}

function applyDeviceTransitionCore(state: CharacterDevices, action: Exclude<DeviceTransition, { type: 'undo-last-transition' }>): TransitionResult {
  const fail = (error: string): TransitionResult => ({ state, error });
  switch (action.type) {
    case 'set-whereabouts': {
      if (action.placeId) {
        const place = state.places.find((entry) => entry.id === action.placeId);
        if (!place) return fail('Unknown place.');
        const next: CharacterDevices = { ...state, whereabouts: { placeId: place.id, label: place.name } };
        return { state: logEvent(next, 'whereabouts', `Character is now at ${place.name}.`), error: null };
      }
      const next: CharacterDevices = { ...state, whereabouts: { placeId: null, label: action.label.trim() || 'On person' } };
      return { state: logEvent(next, 'whereabouts', `Character is now at ${next.whereabouts.label}.`), error: null };
    }
    case 'add-container': {
      const name = action.name.trim();
      if (!name) return fail('Container name is required.');
      const container: DeviceContainer = { id: newDeviceId('bag'), name, carried: true };
      const next: CharacterDevices = { ...state, containers: [...state.containers, container] };
      return { state: logEvent(next, 'container-add', `Added container “${name}”.`), error: null };
    }
    case 'remove-container': {
      const bag = state.containers.find((entry) => entry.id === action.containerId);
      if (!bag) return fail('Unknown container.');
      if (Object.values(state.devices).some((device) => device.possession === 'stored' && device.containerId === bag.id)) {
        return fail(`Cannot remove “${bag.name}” while a device is stored inside it.`);
      }
      if (state.wallet.possession === 'stored' && state.wallet.containerId === bag.id) {
        return fail(`Cannot remove “${bag.name}” while the wallet is stored inside it.`);
      }
      if (state.items.some((item) => item.location.type === 'container' && item.location.containerId === bag.id)) {
        return fail(`Cannot remove “${bag.name}” while it still holds items.`);
      }
      const next: CharacterDevices = { ...state, containers: state.containers.filter((entry) => entry.id !== bag.id) };
      return { state: logEvent(next, 'container-remove', `Removed container “${bag.name}”.`), error: null };
    }
    case 'set-container-carried': {
      const bag = state.containers.find((entry) => entry.id === action.containerId);
      if (!bag) return fail('Unknown container.');
      const next: CharacterDevices = {
        ...state,
        containers: state.containers.map((entry) => (entry.id === bag.id ? { ...entry, carried: action.carried } : entry)),
      };
      return { state: logEvent(next, 'container-carry', `“${bag.name}” is now ${action.carried ? 'carried' : 'left behind'}.`), error: null };
    }
    case 'add-place': {
      const name = action.name.trim();
      if (!name) return fail('Place name is required.');
      const place: DevicePlace = { id: newDeviceId('place'), name };
      const next: CharacterDevices = { ...state, places: [...state.places, place] };
      return { state: logEvent(next, 'place-add', `Added place “${name}”.`), error: null };
    }
    case 'remove-place': {
      const place = state.places.find((entry) => entry.id === action.placeId);
      if (!place) return fail('Unknown place.');
      if (Object.values(state.devices).some((device) => device.possession === 'placed' && device.placeId === place.id)) {
        return fail(`Cannot remove “${place.name}” while a device is left there.`);
      }
      if (state.wallet.possession === 'placed' && state.wallet.placeId === place.id) {
        return fail(`Cannot remove “${place.name}” while the wallet is left there.`);
      }
      if (state.items.some((item) => item.location.type === 'place' && item.location.placeId === place.id)) {
        return fail(`Cannot remove “${place.name}” while items are stored there.`);
      }
      const next: CharacterDevices = { ...state, places: state.places.filter((entry) => entry.id !== place.id) };
      return { state: logEvent(next, 'place-remove', `Removed place “${place.name}”.`), error: null };
    }
    case 'add-item': {
      const name = action.name.trim();
      if (!name) return fail('Item name is required.');
      const quantity = typeof action.quantity === 'number' && action.quantity > 0 ? Math.floor(action.quantity) : 1;
      // Picking up more of something already carried stacks it instead of listing it twice.
      const same = state.items.find((entry) => entry.location.type === 'carried' && entry.name.toLowerCase() === name.toLowerCase());
      if (same) {
        const total = (same.quantity ?? 1) + quantity;
        const next: CharacterDevices = {
          ...state,
          items: state.items.map((entry) => (entry.id === same.id ? { ...entry, quantity: total } : entry)),
        };
        return { state: logEvent(next, 'item-add', `Picked up ${quantity} more “${same.name}” (now ×${total}).`), error: null };
      }
      const item: InventoryItem = {
        id: newDeviceId('item'),
        name,
        kind: action.kind,
        tags: action.tags ? [...action.tags] : [],
        location: { type: 'carried' },
        notes: action.notes?.trim() ?? '',
        quantity,
      };
      const next: CharacterDevices = { ...state, items: [...state.items, item] };
      return { state: logEvent(next, 'item-add', `Picked up “${name}”${quantity > 1 ? ` (×${quantity})` : ''}.`), error: null };
    }
    case 'update-item': {
      const item = state.items.find((entry) => entry.id === action.itemId);
      if (!item) return fail('Unknown item.');
      const name = action.name === undefined ? item.name : action.name.trim();
      if (!name) return fail('Item name is required.');
      const quantity =
        action.quantity === undefined ? (item.quantity ?? 1) : Math.floor(action.quantity);
      if (!(quantity >= 1)) return fail('Quantity must be at least 1.');
      const updated: InventoryItem = {
        ...item,
        name,
        kind: action.kind ?? item.kind,
        quantity,
        notes: action.notes === undefined ? item.notes : action.notes.trim(),
      };
      const next: CharacterDevices = {
        ...state,
        items: state.items.map((entry) => (entry.id === item.id ? updated : entry)),
      };
      return { state: logEvent(next, 'item-edit', `Edited “${name}”${quantity > 1 ? ` (×${quantity})` : ''}.`), error: null };
    }
    case 'drop-item': {
      // Dropped items stay where the character is; without a known place they are left behind somewhere.
      const item = state.items.find((entry) => entry.id === action.itemId);
      if (!item) return fail('Unknown item.');
      const here = state.whereabouts.placeId;
      const location: ItemLocation = here ? { type: 'place', placeId: here } : { type: 'lost' };
      const next: CharacterDevices = {
        ...state,
        items: state.items.map((entry) => (entry.id === item.id ? { ...entry, location } : entry)),
      };
      const where = here ? `at ${placeName(state, here)}` : 'behind (location not tracked)';
      return { state: logEvent(next, 'item-drop', `Dropped “${item.name}” ${where}.`), error: null };
    }
    case 'remove-item': {
      const item = state.items.find((entry) => entry.id === action.itemId);
      if (!item) return fail('Unknown item.');
      const next: CharacterDevices = { ...state, items: state.items.filter((entry) => entry.id !== item.id) };
      return { state: logEvent(next, 'item-remove', `Discarded “${item.name}”.`), error: null };
    }
    case 'consume-item': {
      const item = state.items.find((entry) => entry.id === action.itemId);
      if (!item) return fail('Unknown item.');
      const consumeQty = typeof action.quantity === 'number' && action.quantity > 0 ? Math.floor(action.quantity) : 1;
      const curQty = item.quantity ?? 1;
      if (curQty <= consumeQty) {
        const next: CharacterDevices = { ...state, items: state.items.filter((entry) => entry.id !== item.id) };
        return { state: logEvent(next, 'item-consume', `Consumed/used “${item.name}”.`), error: null };
      }
      const next: CharacterDevices = {
        ...state,
        items: state.items.map((entry) => (entry.id === item.id ? { ...entry, quantity: curQty - consumeQty } : entry)),
      };
      return { state: logEvent(next, 'item-consume', `Used ${consumeQty} of “${item.name}” (${curQty - consumeQty} remaining).`), error: null };
    }
    case 'move-item': {
      const item = state.items.find((entry) => entry.id === action.itemId);
      if (!item) return fail('Unknown item.');
      const dest = action.location;
      if (dest.type === 'container') {
        const bag = state.containers.find((entry) => entry.id === dest.containerId);
        if (!bag) return fail('Unknown container.');
        if (!bag.carried) return fail(`“${bag.name}” is not being carried.`);
      }
      if (dest.type === 'place') {
        const place = state.places.find((entry) => entry.id === dest.placeId);
        if (!place) return fail('Unknown place.');
      }
      const next: CharacterDevices = {
        ...state,
        items: state.items.map((entry) => (entry.id === item.id ? { ...entry, location: dest } : entry)),
      };
      const where =
        dest.type === 'carried' ? 'carried' :
        dest.type === 'lost' ? 'lost' :
        dest.type === 'container'
          ? `into “${state.containers.find((entry) => entry.id === dest.containerId)?.name ?? 'container'}”`
          : `at ${placeName(state, dest.type === 'place' ? dest.placeId : null)}`;
      return { state: logEvent(next, 'item-move', `Moved “${item.name}” to ${where}.`), error: null };
    }
    case 'set-device-ownership': {
      if (action.ownership === 'none') {
        const next: CharacterDevices = {
          ...state,
          devices: {
            ...state.devices,
            [action.device]: { ...state.devices[action.device], ownership: 'none', possession: 'none', containerId: null, placeId: null },
          },
        };
        return { state: logEvent(next, 'device-ownership', `The ${action.device} is no longer established for this character.`), error: null };
      }
      const next: CharacterDevices = {
        ...state,
        devices: {
          ...state.devices,
          [action.device]: {
            ...state.devices[action.device],
            ownership: action.ownership,
            possession: state.devices[action.device].possession === 'none' ? 'carried' : state.devices[action.device].possession,
          },
        },
      };
      return { state: logEvent(next, 'device-ownership', `The ${action.device} is now ${action.ownership}.`), error: null };
    }
    case 'acquire-device': {
      const devState = state.devices[action.device];
      const label = action.label?.trim() || devState.label;
      const next: CharacterDevices = {
        ...state,
        devices: {
          ...state.devices,
          [action.device]: {
            ...devState,
            label,
            ownership: 'owned',
            possession: 'carried',
            containerId: null,
            placeId: null,
            power: 'on',
          },
        },
      };
      return { state: logEvent(next, 'device-acquire', `Acquired ${label} (owned, carried).`), error: null };
    }
    case 'repair-device': {
      const device = state.devices[action.device];
      if (device.ownership === 'none') return fail(`No ${action.device} has been established.`);
      const next: CharacterDevices = {
        ...state,
        devices: {
          ...state.devices,
          [action.device]: { ...device, display: 'normal' },
        },
      };
      return { state: logEvent(next, 'device-repair', `Repaired ${device.label} display (now normal).`), error: null };
    }
    case 'set-device-possession': {
      const device = state.devices[action.device];
      if (device.ownership === 'none') return fail(`No ${action.device} has been established for this character yet.`);
      if (action.possession === 'stored') {
        const bag = state.containers.find((entry) => entry.id === action.containerId);
        if (!bag) return fail('Choose a container to store the device in.');
        if (!bag.carried) return fail(`“${bag.name}” is not being carried.`);
      }
      if (action.possession === 'placed') {
        const place = state.places.find((entry) => entry.id === action.placeId);
        if (!place) return fail('Choose a place to leave the device at.');
      }
      const next: CharacterDevices = {
        ...state,
        devices: {
          ...state.devices,
          [action.device]: {
            ...device,
            possession: action.possession,
            containerId: action.possession === 'stored' ? (action.containerId ?? null) : null,
            placeId: action.possession === 'placed' ? (action.placeId ?? null) : null,
          },
        },
      };
      return { state: logEvent(next, 'device-possession', `The ${action.device} is now ${action.possession}.`), error: null };
    }
    case 'set-device-power': {
      if (state.devices[action.device].ownership === 'none') return fail(`No ${action.device} has been established for this character yet.`);
      const next: CharacterDevices = {
        ...state,
        devices: { ...state.devices, [action.device]: { ...state.devices[action.device], power: action.power } },
      };
      return { state: logEvent(next, 'device-power', `The ${action.device} is now ${action.power}.`), error: null };
    }
    case 'set-device-lock': {
      if (state.devices[action.device].ownership === 'none') return fail(`No ${action.device} has been established for this character yet.`);
      const next: CharacterDevices = {
        ...state,
        devices: { ...state.devices, [action.device]: { ...state.devices[action.device], locked: action.locked } },
      };
      return { state: logEvent(next, 'device-lock', `The ${action.device} is now ${action.locked ? 'locked' : 'unlocked'}.`), error: null };
    }
    case 'set-device-display': {
      const device = state.devices[action.device];
      if (device.ownership === 'none') return fail(`No ${action.device} has been established for this character yet.`);
      const next: CharacterDevices = {
        ...state,
        devices: { ...state.devices, [action.device]: { ...device, display: action.display } },
      };
      return { state: logEvent(next, 'device-display', `The ${action.device} display is now ${action.display}.`), error: null };
    }
    case 'set-device-label': {
      const label = action.label.trim() || (action.device === 'laptop' ? 'Laptop' : 'Phone');
      const next: CharacterDevices = {
        ...state,
        devices: { ...state.devices, [action.device]: { ...state.devices[action.device], label } },
      };
      return { state: { ...next, log: next.log }, error: null };
    }
    case 'grant-nightshift': {
      if (state.nightshift.unlocked) return fail('Nightshift OS is already unlocked for this character.');
      const laptop = resolveDeviceAccess(state, 'laptop');
      if (!laptop.ok) return fail(`Cannot unlock Nightshift OS: ${laptop.reason}`);
      let inviteId: string | null = null;
      if (action.inviteItemId) {
        const invite = state.items.find((entry) => entry.id === action.inviteItemId);
        if (!invite) return fail('Unknown invitation item.');
        if (!invite.tags.includes('nightshift-invite')) return fail(`“${invite.name}” is not a Nightshift invitation.`);
        if (invite.location.type !== 'carried') return fail(`“${invite.name}” must be carried to redeem it.`);
        inviteId = invite.id;
      } else if (!action.reason.trim()) {
        return fail('An invitation item or an explicit grant reason is required. Nightshift access is never implicit.');
      }
      const handle = action.handle?.trim() || `ghost-${Math.floor(1000 + Math.random() * 9000)}`;
      const next: CharacterDevices = {
        ...state,
        nightshift: {
          unlocked: true,
          handle,
          inviteId,
          grantedAt: new Date().toISOString(),
          grantReason: inviteId ? `Redeemed invitation “${state.items.find((entry) => entry.id === inviteId)?.name ?? 'invite'}”.` : action.reason.trim(),
        },
      };
      return { state: logEvent(next, 'nightshift-grant', `Nightshift OS unlocked for handle “${handle}”.`), error: null };
    }
    case 'revoke-nightshift': {
      if (!state.nightshift.unlocked) return fail('Nightshift OS is not unlocked for this character.');
      if (!action.reason.trim()) return fail('A reason is required to revoke Nightshift access.');
      const next: CharacterDevices = {
        ...state,
        nightshift: { unlocked: false, handle: null, inviteId: null, grantedAt: null, grantReason: null },
      };
      return { state: logEvent(next, 'nightshift-revoke', `Nightshift OS access revoked: ${action.reason.trim()}`), error: null };
    }
    case 'set-laptop-app': {
      const next: CharacterDevices = {
        ...state,
        laptopApps: { ...state.laptopApps, [action.app]: action.data },
      };
      return { state: next, error: null };
    }
    case 'set-marketplace-state': {
      return { state: { ...state, marketplace: normalizeMarketplaceState(action.marketplace) }, error: null };
    }

    // -----------------------------------------------------------------------
    // Physical Wallet transitions: cash, cards, receipts
    // -----------------------------------------------------------------------

    case 'receive-cash': {
      const amount = Math.max(0, Math.round(action.amount * 100) / 100);
      if (amount <= 0) return fail('Cash amount must be greater than zero.');
      const currency = action.currency.trim().toUpperCase() || 'USD';
      const existing = state.wallet.cash.find((c) => c.currency.toUpperCase() === currency);
      let updatedCash: PhysicalCash[];
      if (existing) {
        updatedCash = state.wallet.cash.map((c) =>
          c.currency.toUpperCase() === currency ? { ...c, amount: Math.round((c.amount + amount) * 100) / 100 } : c,
        );
      } else {
        updatedCash = [...state.wallet.cash, { currency, amount }];
      }
      const next: CharacterDevices = {
        ...state,
        wallet: { ...state.wallet, cash: updatedCash },
      };
      const detail = `Received physical cash: +${amount} ${currency}${action.source ? ` (${action.source})` : ''}.`;
      return { state: logEvent(next, 'cash-receive', detail), error: null };
    }
    case 'spend-cash': {
      const amount = Math.max(0, Math.round(action.amount * 100) / 100);
      if (amount <= 0) return fail('Cash amount must be greater than zero.');
      const currency = action.currency.trim().toUpperCase() || 'USD';

      // Check physical accessibility
      const walletAccess = resolveWalletAccess(state);
      if (!walletAccess.ok) {
        return fail(`Cannot spend physical cash: ${walletAccess.reason}`);
      }

      // Check balance
      const current = getWalletCashTotal(state.wallet, currency);
      if (current < amount) {
        return fail(`Insufficient physical cash: only ${current} ${currency} available, cannot spend ${amount} ${currency}.`);
      }

      const updatedCash = state.wallet.cash.map((c) =>
        c.currency.toUpperCase() === currency ? { ...c, amount: Math.round((c.amount - amount) * 100) / 100 } : c,
      );

      // Auto-add receipt if reason provided
      let receipts = state.wallet.receipts;
      if (action.reason?.trim()) {
        receipts = [
          ...receipts,
          {
            id: newDeviceId('rcpt'),
            title: action.reason.trim(),
            amount,
            currency,
            date: new Date().toISOString().slice(0, 10),
          },
        ].slice(-50);
      }

      const next: CharacterDevices = {
        ...state,
        wallet: { ...state.wallet, cash: updatedCash, receipts },
      };
      const detail = `Spent physical cash: -${amount} ${currency}${action.reason ? ` for ${action.reason}` : ''}.`;
      return { state: logEvent(next, 'cash-spend', detail), error: null };
    }
    case 'transfer-cash': {
      const amount = Math.max(0, Math.round(action.amount * 100) / 100);
      if (amount <= 0) return fail('Cash amount must be greater than zero.');
      const currency = action.currency.trim().toUpperCase() || 'USD';

      const walletAccess = resolveWalletAccess(state);
      if (!walletAccess.ok) return fail(`Cannot transfer cash: ${walletAccess.reason}`);

      const current = getWalletCashTotal(state.wallet, currency);
      if (current < amount) {
        return fail(`Insufficient physical cash: only ${current} ${currency} available.`);
      }

      const updatedCash = state.wallet.cash.map((c) =>
        c.currency.toUpperCase() === currency ? { ...c, amount: Math.round((c.amount - amount) * 100) / 100 } : c,
      );
      const next: CharacterDevices = {
        ...state,
        wallet: { ...state.wallet, cash: updatedCash },
      };
      const detail = `Transferred ${amount} ${currency}${action.destination ? ` to ${action.destination}` : ''}.`;
      return { state: logEvent(next, 'cash-transfer', detail), error: null };
    }
    case 'add-wallet-card': {
      const name = action.card.name.trim();
      if (!name) return fail('Card name is required.');
      const card: WalletCard = {
        id: newDeviceId('card'),
        name,
        kind: action.card.kind,
        issuer: action.card.issuer?.trim(),
        last4: action.card.last4?.trim().slice(-4),
        cardholder: action.card.cardholder?.trim(),
        notes: action.card.notes?.trim(),
      };
      const next: CharacterDevices = {
        ...state,
        wallet: { ...state.wallet, cards: [...state.wallet.cards, card] },
      };
      return { state: logEvent(next, 'card-add', `Added card “${name}” to wallet.`), error: null };
    }
    case 'remove-wallet-card': {
      const card = state.wallet.cards.find((c) => c.id === action.cardId);
      if (!card) return fail('Card not found in wallet.');
      const next: CharacterDevices = {
        ...state,
        wallet: { ...state.wallet, cards: state.wallet.cards.filter((c) => c.id !== card.id) },
      };
      return { state: logEvent(next, 'card-remove', `Removed card “${card.name}” from wallet.`), error: null };
    }
    case 'add-wallet-receipt': {
      const title = action.receipt.title.trim();
      if (!title) return fail('Receipt title is required.');
      const receipt: WalletReceipt = {
        id: newDeviceId('rcpt'),
        title,
        amount: action.receipt.amount,
        currency: action.receipt.currency?.trim().toUpperCase() || 'USD',
        date: action.receipt.date || new Date().toISOString().slice(0, 10),
        notes: action.receipt.notes?.trim(),
      };
      const next: CharacterDevices = {
        ...state,
        wallet: { ...state.wallet, receipts: [...state.wallet.receipts, receipt].slice(-50) },
      };
      return { state: logEvent(next, 'receipt-add', `Added receipt “${title}”.`), error: null };
    }
    case 'set-wallet-possession': {
      if (action.possession === 'stored') {
        const bag = state.containers.find((b) => b.id === action.containerId);
        if (!bag) return fail('Select a container for the wallet.');
        if (!bag.carried) return fail(`“${bag.name}” is not being carried.`);
      }
      if (action.possession === 'placed') {
        const place = state.places.find((p) => p.id === action.placeId);
        if (!place) return fail('Select a place for the wallet.');
      }
      const next: CharacterDevices = {
        ...state,
        wallet: {
          ...state.wallet,
          possession: action.possession,
          containerId: action.possession === 'stored' ? (action.containerId ?? null) : null,
          placeId: action.possession === 'placed' ? (action.placeId ?? null) : null,
        },
      };
      return { state: logEvent(next, 'wallet-possession', `Wallet is now ${action.possession}.`), error: null };
    }
    case 'set-wallet-label': {
      const label = action.label.trim() || 'Physical Wallet';
      const next: CharacterDevices = {
        ...state,
        wallet: { ...state.wallet, label },
      };
      return { state: next, error: null };
    }
    case 'record-turn-id': {
      const turnId = action.turnId.trim();
      if (!turnId || state.appliedTurnIds?.includes(turnId)) return { state, error: null };
      const appliedTurnIds = [...(state.appliedTurnIds ?? []), turnId].slice(-200);
      return { state: { ...state, appliedTurnIds }, error: null };
    }
  }
}

const deviceStateSectionLabel = '[Physical Inventory & Device State]';

/**
 * Formats established physical device, wallet, inventory, and whereabouts state
 * for one character into a concise prompt block for the LLM (P1-8).
 * Returns '' when everything is at baseline default so uninitialized saves incur
 * zero extra prompt tokens.
 */
export function formatCharacterDevicesForPrompt(
  characterName: string,
  dev: CharacterDevices | undefined,
): string {
  if (!dev) return '';
  const lines: string[] = [];

  // 1. Whereabouts (when non-default)
  if (dev.whereabouts.placeId !== null || (dev.whereabouts.label && dev.whereabouts.label !== 'On person')) {
    lines.push(`- Current whereabouts: ${dev.whereabouts.label}`);
  }

  // 2. Phone status (only emit when non-default: damaged screen, unavailable, locked, off/dead, stored/placed/lost)
  const phone = dev.devices.phone;
  const phoneAccess = resolveDeviceAccess(dev, 'phone');
  if (
    !phoneAccess.ok ||
    phone.display !== 'normal' ||
    phone.power !== 'on' ||
    phone.locked ||
    phone.possession !== 'carried'
  ) {
    const statusParts: string[] = [
      phoneAccess.ok ? 'accessible' : `UNAVAILABLE (${phoneAccess.reason})`,
      `possession: ${phone.possession}`,
      `power: ${phone.power}`,
    ];
    if (phone.locked) statusParts.push('locked');
    if (phone.display !== 'normal') statusParts.push(`screen condition: ${phone.display.toUpperCase()}`);
    lines.push(`- Phone (${phone.label}): ${statusParts.join(', ')}`);
  }

  // 3. Laptop & Nightshift status (emit whenever a laptop has been established or Nightshift unlocked)
  const laptop = dev.devices.laptop;
  if (laptop.ownership !== 'none' || dev.nightshift.unlocked) {
    const laptopAccess = resolveDeviceAccess(dev, 'laptop');
    const statusParts: string[] = [
      laptopAccess.ok ? 'accessible' : `UNAVAILABLE (${laptopAccess.reason})`,
      `possession: ${laptop.possession}`,
      `power: ${laptop.power}`,
    ];
    if (laptop.locked) statusParts.push('locked');
    if (laptop.display !== 'normal') statusParts.push(`screen condition: ${laptop.display.toUpperCase()}`);
    if (dev.nightshift.unlocked) {
      statusParts.push(`Nightshift OS UNLOCKED (handle: ${dev.nightshift.handle || 'ghost'})`);
    }
    lines.push(`- Laptop (${laptop.label}): ${statusParts.join(', ')}`);
    if (laptopAccess.ok) lines.push(...formatLaptopAppsForPrompt(dev.laptopApps, dev.nightshift.unlocked));
  }

  // 4. Physical Wallet (emit when non-default: cash > 0, cards present, or wallet not carried)
  const wallet = dev.wallet;
  const walletAccess = resolveWalletAccess(dev);
  const nonZeroCash = wallet.cash.filter((c) => c.amount > 0);
  if (!walletAccess.ok || wallet.possession !== 'carried' || nonZeroCash.length > 0 || wallet.cards.length > 0) {
    const cashSummary =
      nonZeroCash.length > 0
        ? nonZeroCash.map((c) => `${c.amount} ${c.currency}`).join(', ')
        : '0 USD (no paper cash)';
    const cardSummary =
      wallet.cards.length > 0
        ? wallet.cards.map((c) => `${c.name} (${c.kind})`).join(', ')
        : 'none';
    lines.push(
      `- Physical Wallet (${wallet.label}): ${walletAccess.ok ? `accessible (${wallet.possession})` : `UNAVAILABLE (${walletAccess.reason})`}; physical cash: ${cashSummary}; cards: ${cardSummary}`,
    );
  }

  // 5. Carried items
  const carriedItems = dev.items.filter(
    (i) => i.location.type === 'carried' && !/\bwith (?:both|one|two|his|her|their|my) hands?\b/i.test(i.name),
  );
  if (carriedItems.length > 0) {
    const itemList = carriedItems
      .map((i) => `${i.name}${i.quantity && i.quantity > 1 ? ` (×${i.quantity})` : ''}`)
      .join(', ');
    lines.push(`- Items carried on person: ${itemList}`);
  }

  // 6. Bags & Containers
  if (dev.containers.length > 0) {
    const bagSummaries = dev.containers.map((bag) => {
      const inside = dev.items
        .filter((i) => i.location.type === 'container' && i.location.containerId === bag.id)
        .map((i) => `${i.name}${i.quantity && i.quantity > 1 ? ` (×${i.quantity})` : ''}`);
      return `${bag.name} [${bag.carried ? 'carried' : 'LEFT BEHIND'}]${inside.length > 0 ? `: ${inside.join(', ')}` : ''}`;
    });
    lines.push(`- Bags/containers: ${bagSummaries.join('; ')}`);
  }

  // 7. Stored at locations or lost items
  const placedItems = dev.items.filter((i) => i.location.type === 'place');
  if (placedItems.length > 0) {
    const byPlace = placedItems.map((i) => {
      const loc = i.location.type === 'place' ? placeName(dev, i.location.placeId) : 'storage';
      return `${i.name} (at ${loc})`;
    });
    lines.push(`- Items stored at locations: ${byPlace.join(', ')}`);
  }

  const lostItems = dev.items.filter((i) => i.location.type === 'lost');
  if (lostItems.length > 0) {
    lines.push(`- Lost/misplaced items: ${lostItems.map((i) => i.name).join(', ')}`);
  }

  if (dev.crypto) {
    const { holdings } = dev.crypto;
    const heldCoins = cryptoSymbols
      .filter((sym) => holdings[sym].units > 0)
      .map((sym) => `${formatCoinUnits(holdings[sym].units)} ${sym} (bought for $${holdings[sym].totalCostUsd.toFixed(2)})`);
    if (heldCoins.length > 0) {
      lines.push(`- Crypto holdings: ${heldCoins.join(', ')}`);
    }
  }

  if (lines.length === 0) return '';
  return [`${deviceStateSectionLabel} — ${characterName}`, ...lines].join('\n');
}

/**
 * Formats established physical device & inventory state across all present characters.
 */
export function formatAllCharactersDeviceStateForPrompt(
  devicesByCharacter: DevicesByCharacter | undefined,
  characters: ReadonlyArray<{ id: string; name: string }>,
): string {
  if (!devicesByCharacter) return '';
  const sections: string[] = [];
  for (const character of characters) {
    const dev = devicesByCharacter[character.id];
    const block = formatCharacterDevicesForPrompt(character.name, dev);
    if (block) {
      sections.push(block);
    }
  }
  return sections.join('\n\n');
}


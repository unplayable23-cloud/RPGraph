import type { BankTransferRecord } from '../types';
import { marketplaceCounterpartyName } from './bankCashLink';
import {
  applyDeviceTransition,
  beginTurnInventory,
  withoutPanelUndo,
  getWalletCashTotal,
  hasSufficientCash,
  resolveWalletAccess,
  type CharacterDevices,
  type DeviceKind,
  type InventoryItem,
  type ItemKind,
} from './deviceInventory';

export type MarketplacePaymentMethod = 'bank' | 'cash';

export type MarketplaceCategory =
  | 'electronics'
  | 'everyday'
  | 'fashion'
  | 'tools'
  | 'collectibles'
  | 'consumables';

export interface MarketplaceListing {
  id: string;
  title: string;
  description: string;
  price: number;
  category: MarketplaceCategory;
  seller: string;
  condition: 'New' | 'Like New' | 'Used' | 'Refurbished';
  itemKind: ItemKind;
  /** When set, buying this listing also grants & powers on the functional device (e.g. Laptop). */
  deviceKind?: DeviceKind;
  tags?: string[];
}

interface MarketplaceOrderRecord {
  id: string;
  kind: 'buy' | 'sell';
  title: string;
  price: number;
  paymentMethod: MarketplacePaymentMethod;
  at: string;
}

export interface MarketplaceState {
  listings: MarketplaceListing[];
  orders: MarketplaceOrderRecord[];
  lastQuery?: string;
}

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

function newMarketId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffff).toString(36)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const validCategories = new Set<MarketplaceCategory>([
  'electronics',
  'everyday',
  'fashion',
  'tools',
  'collectibles',
  'consumables',
]);

const validItemKinds = new Set<ItemKind>([
  'credential',
  'document',
  'storage',
  'tool',
  'keepsake',
  'consumable',
  'other',
]);

export function defaultMarketplaceListings(): MarketplaceListing[] {
  return [
    {
      id: 'mkt-starter-laptop',
      title: 'Refurbished FeatherBook 14 Laptop',
      description: 'Slim aluminum notebook with fresh battery and charger included. Ready to use.',
      price: 420,
      category: 'electronics',
      seller: 'Northside Tech',
      condition: 'Refurbished',
      itemKind: 'tool',
      deviceKind: 'laptop',
    },
    {
      id: 'mkt-starter-headphones',
      title: 'Studio Noise-Canceling Headphones',
      description: 'Over-ear wireless headphones with carrying pouch and aux cable.',
      price: 95,
      category: 'electronics',
      seller: 'AudioVault',
      condition: 'Like New',
      itemKind: 'other',
    },
    {
      id: 'mkt-starter-jacket',
      title: 'Vintage Distressed Leather Jacket',
      description: 'Supple dark-brown leather jacket, broken in with clean lining.',
      price: 110,
      category: 'fashion',
      seller: 'Mira_Thrift',
      condition: 'Used',
      itemKind: 'keepsake',
    },
    {
      id: 'mkt-starter-multitool',
      title: 'Precision Pocket Multi-Tool',
      description: 'Stainless steel folding pliers, driver bits, and small flashlight.',
      price: 38,
      category: 'tools',
      seller: 'HarborGear',
      condition: 'New',
      itemKind: 'tool',
    },
    {
      id: 'mkt-starter-coffee',
      title: 'Artisan Cold-Brew Six-Pack',
      description: 'Small-batch dark roast cans from the corner roastery.',
      price: 22,
      category: 'consumables',
      seller: 'RoastWorks',
      condition: 'New',
      itemKind: 'consumable',
    },
    {
      id: 'mkt-starter-watch',
      title: 'Automatic Field Wristwatch',
      description: 'Mechanical steel field watch on a canvas strap. Keeps solid time.',
      price: 165,
      category: 'collectibles',
      seller: 'ChronoLocal',
      condition: 'Like New',
      itemKind: 'keepsake',
    },
  ];
}

export function emptyMarketplaceState(): MarketplaceState {
  return {
    listings: defaultMarketplaceListings(),
    orders: [],
  };
}

function inferDeviceKind(rawDeviceKind: unknown, title: string, category: MarketplaceCategory): DeviceKind | undefined {
  if (rawDeviceKind === 'laptop' || rawDeviceKind === 'phone') {
    return rawDeviceKind;
  }
  if (
    category === 'electronics' &&
    /\b(?:laptop|notebook|ultrabook|macbook|thinkpad|chromebook|featherbook)\b/i.test(title) &&
    !/\b(?:sleeve|bag|case|stand|charger|sticker|cover)\b/i.test(title)
  ) {
    return 'laptop';
  }
  return undefined;
}

function normalizeMarketplaceListing(raw: unknown, fallbackIndex = 0): MarketplaceListing | null {
  if (!isRecord(raw)) return null;
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 80) : '';
  const priceNum = typeof raw.price === 'number' ? roundUsd(raw.price) : Number.NaN;
  if (!title || !Number.isFinite(priceNum) || priceNum <= 0) return null;
  const category: MarketplaceCategory =
    typeof raw.category === 'string' && validCategories.has(raw.category as MarketplaceCategory)
      ? (raw.category as MarketplaceCategory)
      : 'everyday';
  const itemKind: ItemKind =
    typeof raw.itemKind === 'string' && validItemKinds.has(raw.itemKind as ItemKind)
      ? (raw.itemKind as ItemKind)
      : category === 'consumables'
        ? 'consumable'
        : category === 'tools' || category === 'electronics'
          ? 'tool'
          : category === 'collectibles'
            ? 'keepsake'
            : 'other';
  const condition: MarketplaceListing['condition'] =
    raw.condition === 'New' || raw.condition === 'Like New' || raw.condition === 'Used' || raw.condition === 'Refurbished'
      ? raw.condition
      : 'Used';
  const deviceKind = inferDeviceKind(raw.deviceKind, title, category);
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.trim())
    : undefined;

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : newMarketId(`mkt-${fallbackIndex}`),
    title,
    description: typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 220)
      : 'Local marketplace listing.',
    price: Math.min(500000, Math.max(0.5, priceNum)),
    category,
    seller: typeof raw.seller === 'string' && raw.seller.trim() ? raw.seller.trim().slice(0, 40) : 'LocalSeller',
    condition,
    itemKind,
    ...(deviceKind ? { deviceKind } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
  };
}

export function normalizeMarketplaceState(raw: unknown): MarketplaceState {
  if (!isRecord(raw)) return emptyMarketplaceState();
  const listings: MarketplaceListing[] = Array.isArray(raw.listings)
    ? raw.listings
        .map((entry, idx) => normalizeMarketplaceListing(entry, idx))
        .filter((entry): entry is MarketplaceListing => entry !== null)
        .slice(0, 24)
    : defaultMarketplaceListings();
  const orders: MarketplaceOrderRecord[] = Array.isArray(raw.orders)
    ? raw.orders
        .filter(isRecord)
        .flatMap((entry): MarketplaceOrderRecord[] => {
          const kind = entry.kind === 'buy' || entry.kind === 'sell' ? entry.kind : null;
          const title = typeof entry.title === 'string' ? entry.title.trim() : '';
          const price = typeof entry.price === 'number' ? roundUsd(entry.price) : Number.NaN;
          const paymentMethod =
            entry.paymentMethod === 'bank' || entry.paymentMethod === 'cash' ? entry.paymentMethod : null;
          if (!kind || !title || !Number.isFinite(price) || price <= 0 || !paymentMethod) return [];
          return [{
            id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : newMarketId('ord'),
            kind,
            title,
            price,
            paymentMethod,
            at: typeof entry.at === 'string' && entry.at.trim() ? entry.at : new Date().toISOString(),
          }];
        })
        .slice(-40)
    : [];
  return {
    listings,
    orders,
    ...(typeof raw.lastQuery === 'string' && raw.lastQuery.trim() ? { lastQuery: raw.lastQuery.trim() } : {}),
  };
}

export function suggestedResalePrice(item: InventoryItem, marketplace: MarketplaceState): number {
  const previousBuy = [...marketplace.orders]
    .reverse()
    .find((order) => order.kind === 'buy' && order.title.toLowerCase() === item.name.toLowerCase());
  if (previousBuy) {
    return Math.max(1, roundUsd(previousBuy.price * 0.65));
  }
  const baseByKind: Record<ItemKind, number> = {
    tool: 45,
    keepsake: 60,
    consumable: 12,
    storage: 30,
    document: 15,
    credential: 25,
    other: 28,
  };
  return baseByKind[item.kind] ?? 25;
}

export function sellableInventoryItems(devices: CharacterDevices): InventoryItem[] {
  const carriedContainerIds = new Set(
    devices.containers.filter((bag) => bag.carried).map((bag) => bag.id),
  );
  return devices.items.filter(
    (item) =>
      item.location.type === 'carried' ||
      (item.location.type === 'container' && carriedContainerIds.has(item.location.containerId)),
  );
}

export interface MarketplaceBuyRequest {
  characterName: string;
  listingId: string;
  paymentMethod: MarketplacePaymentMethod;
  bankBalance: number;
  devices: CharacterDevices;
  turnId?: string;
}

export interface MarketplaceSellRequest {
  characterName: string;
  itemId: string;
  price: number;
  paymentMethod: MarketplacePaymentMethod;
  devices: CharacterDevices;
  turnId?: string;
}

export type MarketplaceOperationResult =
  | {
      ok: true;
      devices: CharacterDevices;
      bankTransfer?: BankTransferRecord;
      historyText: string;
      infoTitle: string;
      infoText: string;
    }
  | {
      ok: false;
      error: string;
    };

export function applyMarketplaceBuy(req: MarketplaceBuyRequest): MarketplaceOperationResult {
  const market = req.devices.marketplace ?? emptyMarketplaceState();
  const listing = market.listings.find((entry) => entry.id === req.listingId);
  if (!listing) {
    return { ok: false, error: 'That listing is no longer available.' };
  }
  const price = roundUsd(listing.price);
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: 'Invalid listing price.' };
  }

  if (req.paymentMethod === 'bank') {
    const available = roundUsd(req.bankBalance);
    if (price > available) {
      return {
        ok: false,
        error: `Not enough bank balance for "${listing.title}" ($${price.toFixed(2)} needed, $${Math.max(0, available).toFixed(2)} available).`,
      };
    }
  } else {
    const walletAccess = resolveWalletAccess(req.devices);
    if (!walletAccess.ok) {
      return { ok: false, error: walletAccess.reason };
    }
    if (!hasSufficientCash(req.devices.wallet, 'USD', price)) {
      const have = getWalletCashTotal(req.devices.wallet, 'USD');
      return {
        ok: false,
        error: `Not enough physical cash for "${listing.title}" ($${price.toFixed(2)} needed, carrying $${have.toFixed(2)}).`,
      };
    }
  }

  let working = req.turnId ? beginTurnInventory(req.devices, req.turnId) : req.devices;

  if (req.paymentMethod === 'cash') {
    const spendRes = applyDeviceTransition(working, {
      type: 'spend-cash',
      currency: 'USD',
      amount: price,
      reason: `Marketplace: ${listing.title}`,
    });
    if (spendRes.error) {
      return { ok: false, error: spendRes.error };
    }
    working = spendRes.state;
  }

  // Instant arrival: add item to carried inventory AND activate device if it is a laptop/phone.
  const addItemRes = applyDeviceTransition(working, {
    type: 'add-item',
    name: listing.title,
    kind: listing.itemKind,
    notes: listing.description,
    tags: listing.tags,
    quantity: 1,
  });
  if (addItemRes.error) {
    return { ok: false, error: addItemRes.error };
  }
  working = addItemRes.state;

  if (listing.deviceKind === 'laptop' || listing.deviceKind === 'phone') {
    const device = listing.deviceKind;
    // A bought device arrives ready to use, even when the old one was locked or broken.
    for (const action of [
      { type: 'acquire-device', device, label: listing.title },
      { type: 'set-device-lock', device, locked: false },
      { type: 'repair-device', device },
    ] as const) {
      const res = applyDeviceTransition(working, action);
      if (!res.error) working = res.state;
    }
  }

  const order: MarketplaceOrderRecord = {
    id: newMarketId('ord'),
    kind: 'buy',
    title: listing.title,
    price,
    paymentMethod: req.paymentMethod,
    at: new Date().toISOString(),
  };
  const updatedMarket: MarketplaceState = {
    ...market,
    listings: market.listings.filter((entry) => entry.id !== listing.id),
    orders: [...market.orders, order].slice(-40),
  };
  working = { ...working, marketplace: updatedMarket };
  if (req.turnId) {
    working = withoutPanelUndo(applyDeviceTransition(working, { type: 'record-turn-id', turnId: req.turnId }).state);
  }

  const formattedPrice = `$${price.toFixed(2)}`;
  const bankTransfer: BankTransferRecord | undefined =
    req.paymentMethod === 'bank'
      ? {
          from: req.characterName,
          to: marketplaceCounterpartyName,
          amount: price,
          note: `Bought ${listing.title}`,
        }
      : undefined;

  const infoText = `${req.characterName} bought "${listing.title}" on Marketplace for ${formattedPrice} (${req.paymentMethod === 'bank' ? 'Bank Account' : 'Physical Cash'}). Delivered immediately to inventory.`;
  return {
    ok: true,
    devices: working,
    bankTransfer,
    historyText: `[Marketplace] ${infoText}`,
    infoTitle: 'Marketplace Purchase',
    infoText,
  };
}

export function applyMarketplaceSell(req: MarketplaceSellRequest): MarketplaceOperationResult {
  const market = req.devices.marketplace ?? emptyMarketplaceState();
  const sellable = sellableInventoryItems(req.devices);
  const item = sellable.find((entry) => entry.id === req.itemId);
  if (!item) {
    return { ok: false, error: 'Only items currently carried can be sold on Marketplace.' };
  }
  const price = roundUsd(req.price);
  if (!Number.isFinite(price) || price <= 0 || price > 500000) {
    return { ok: false, error: 'Enter a valid sale price between $0.01 and $500,000.00.' };
  }

  if (req.paymentMethod === 'cash') {
    const walletAccess = resolveWalletAccess(req.devices);
    if (!walletAccess.ok) {
      return { ok: false, error: walletAccess.reason };
    }
  }

  let working = req.turnId ? beginTurnInventory(req.devices, req.turnId) : req.devices;

  const consumeRes = applyDeviceTransition(working, {
    type: 'consume-item',
    itemId: item.id,
    quantity: 1,
  });
  if (consumeRes.error) {
    return { ok: false, error: consumeRes.error };
  }
  working = consumeRes.state;
  // The laptop itself goes with its inventory item.
  if (working.devices.laptop.ownership !== 'none' && working.devices.laptop.label === item.name &&
      !working.items.some((entry) => entry.name === item.name)) {
    working = applyDeviceTransition(working, { type: 'set-device-ownership', device: 'laptop', ownership: 'none' }).state;
  }

  if (req.paymentMethod === 'cash') {
    const cashRes = applyDeviceTransition(working, {
      type: 'receive-cash',
      currency: 'USD',
      amount: price,
      source: `Marketplace sale: ${item.name}`,
    });
    if (cashRes.error) {
      return { ok: false, error: cashRes.error };
    }
    working = cashRes.state;
  }

  const order: MarketplaceOrderRecord = {
    id: newMarketId('ord'),
    kind: 'sell',
    title: item.name,
    price,
    paymentMethod: req.paymentMethod,
    at: new Date().toISOString(),
  };
  working = {
    ...working,
    marketplace: {
      ...market,
      orders: [...market.orders, order].slice(-40),
    },
  };
  if (req.turnId) {
    working = withoutPanelUndo(applyDeviceTransition(working, { type: 'record-turn-id', turnId: req.turnId }).state);
  }

  const formattedPrice = `$${price.toFixed(2)}`;
  const bankTransfer: BankTransferRecord | undefined =
    req.paymentMethod === 'bank'
      ? {
          from: marketplaceCounterpartyName,
          to: req.characterName,
          amount: price,
          note: `Sold ${item.name}`,
        }
      : undefined;
  const infoText = `${req.characterName} sold "${item.name}" on Marketplace for ${formattedPrice} (${req.paymentMethod === 'bank' ? 'Bank Account' : 'Physical Cash'}).`;
  return {
    ok: true,
    devices: working,
    bankTransfer,
    historyText: `[Marketplace] ${infoText}`,
    infoTitle: 'Marketplace Sale',
    infoText,
  };
}

export function buildMarketplaceListingsPrompt(options: {
  characterName: string;
  characterInfo: string;
  storySnippet?: string;
  query?: string;
  ownsLaptop: boolean;
}): string {
  const searchDirective = options.query?.trim()
    ? `Focus the listings on the player's search request: "${options.query.trim()}".`
    : `Include a varied mix of believable everyday, hobby, fashion, electronics, and story-relevant listings${options.ownsLaptop ? '' : ' (include at least one affordable laptop computer with "deviceKind": "laptop")'}.`;

  return `Generate 6 believable local online Marketplace listings for the world of "${options.characterName}".

Character context:
${options.characterInfo || '(everyday contemporary setting)'}
${options.storySnippet ? `\nRecent story context:\n${options.storySnippet.slice(-900)}\n` : ''}
${searchDirective}

Rules:
- Fictional sellers and brand names only (no real trademarks or real people).
- Realistic USD prices (number > 0).
- Set "deviceKind": "laptop" ONLY when the item itself is a functional laptop/notebook computer (never for bags, stands, or accessories).
- Return ONLY valid JSON in this exact structure:
{
  "listings": [
    {
      "title": "Short item title",
      "description": "1-2 vivid sentences describing condition and details.",
      "price": 85,
      "category": "electronics" | "everyday" | "fashion" | "tools" | "collectibles" | "consumables",
      "seller": "SellerHandle",
      "condition": "New" | "Like New" | "Used" | "Refurbished",
      "itemKind": "tool" | "document" | "credential" | "storage" | "keepsake" | "consumable" | "other",
      "deviceKind": "laptop"
    }
  ]
}`;
}

export function parseMarketplaceListingsResponse(reply: string): MarketplaceListing[] {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  const arrStart = reply.indexOf('[');
  const arrEnd = reply.lastIndexOf(']');

  let rawList: unknown[] = [];
  try {
    if (start >= 0 && end > start) {
      const parsed = JSON.parse(reply.slice(start, end + 1)) as { listings?: unknown };
      if (Array.isArray(parsed.listings)) rawList = parsed.listings;
    } else if (arrStart >= 0 && arrEnd > arrStart) {
      const parsed = JSON.parse(reply.slice(arrStart, arrEnd + 1)) as unknown;
      if (Array.isArray(parsed)) rawList = parsed;
    }
  } catch {
    return [];
  }

  return rawList
    .map((entry, idx) => normalizeMarketplaceListing(entry, idx))
    .filter((entry): entry is MarketplaceListing => entry !== null)
    .slice(0, 12);
}

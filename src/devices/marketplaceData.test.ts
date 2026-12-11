import { describe, expect, it } from 'vitest';
import {
  applyMarketplaceBuy,
  applyMarketplaceSell,
  defaultMarketplaceListings,
  parseMarketplaceListingsResponse,
} from './marketplaceData';
import {
  applyDeviceTransition,
  emptyCharacterDevices,
  getWalletCashTotal,
  normalizeCharacterDevices,
  resolveDeviceAccess,
  revertTurnInventory,
} from './deviceInventory';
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

describe('Marketplace (Instant Arrival)', () => {
  it('buys a laptop listing with bank money, unlocks the laptop immediately, and reverses everything on undo', () => {
    const alex = makeCharacter('Alex', 600);
    const dev0 = emptyCharacterDevices();
    expect(resolveDeviceAccess(dev0, 'laptop').ok).toBe(false);

    const laptopListing = defaultMarketplaceListings().find((l) => l.deviceKind === 'laptop')!;
    expect(laptopListing).toBeDefined();

    const buyRes = applyMarketplaceBuy({
      characterName: alex.name,
      listingId: laptopListing.id,
      paymentMethod: 'bank',
      bankBalance: 600,
      devices: dev0,
      turnId: 'turn-mkt-1',
    });

    expect(buyRes.ok).toBe(true);
    if (!buyRes.ok) return;
    expect(buyRes.bankTransfer).toEqual({
      from: 'Alex',
      to: 'Marketplace',
      amount: laptopListing.price,
      note: `Bought ${laptopListing.title}`,
    });
    expect(resolveDeviceAccess(buyRes.devices, 'laptop').ok).toBe(true);
    expect(buyRes.devices.items.some((i) => i.name === laptopListing.title)).toBe(true);
    expect(buyRes.devices.marketplace?.listings.some((l) => l.id === laptopListing.id)).toBe(false);

    let messages: MessageRecord[] = [
      { id: 1, role: 'output', originalText: '', includeInHistory: true, bankTransfer: buyRes.bankTransfer, turnId: 'turn-mkt-1' },
    ];
    expect(bankingBalanceForCharacter(alex, messages)).toBe(600 - laptopListing.price);

    // Undo restores listing, removes item & laptop ownership, and refunds bank
    messages = messages.filter((m) => m.turnId !== 'turn-mkt-1');
    const undone = revertTurnInventory(buyRes.devices, 'turn-mkt-1');
    expect(resolveDeviceAccess(undone, 'laptop').ok).toBe(false);
    expect(undone.items).toHaveLength(0);
    expect(bankingBalanceForCharacter(alex, messages)).toBe(600);
  });

  it('takes the laptop away when it is sold and leaves no panel undo that would hand it back for free', () => {
    const listing = defaultMarketplaceListings().find((l) => l.deviceKind === 'laptop')!;
    const broken = applyDeviceTransition(applyDeviceTransition(emptyCharacterDevices(), { type: 'acquire-device', device: 'laptop', label: 'Old laptop' }).state,
      { type: 'set-device-display', device: 'laptop', display: 'shattered' }).state;
    const bought = applyMarketplaceBuy({ characterName: 'Alex', listingId: listing.id, paymentMethod: 'bank', bankBalance: 900, devices: broken, turnId: 'app-1' });
    if (!bought.ok) throw new Error(bought.error);
    expect(bought.devices.devices.laptop.display).toBe('normal');
    expect(applyDeviceTransition(bought.devices, { type: 'undo-last-transition' }).error).toBeTruthy();

    const item = bought.devices.items.find((entry) => entry.name === listing.title)!;
    const sold = applyMarketplaceSell({ characterName: 'Alex', itemId: item.id, price: 200, paymentMethod: 'bank', devices: bought.devices, turnId: 'app-2' });
    if (!sold.ok) throw new Error(sold.error);
    expect(resolveDeviceAccess(sold.devices, 'laptop').ok).toBe(false);
    expect(applyDeviceTransition(sold.devices, { type: 'undo-last-transition' }).error).toBeTruthy();

    // A later manual edit stays undoable, but never across an undone sale.
    const edited = applyDeviceTransition(sold.devices, { type: 'receive-cash', currency: 'USD', amount: 5 }).state;
    const undone = revertTurnInventory(edited, 'app-2');
    expect(resolveDeviceAccess(undone, 'laptop').ok).toBe(true);
    expect(undone.undoStack ?? []).toHaveLength(0);
  });

  it('buys and sells items using physical wallet cash and enforces wallet access and sufficient funds', () => {
    const withCash = applyDeviceTransition(emptyCharacterDevices(), {
      type: 'receive-cash',
      currency: 'USD',
      amount: 50,
    }).state;
    const multitool = defaultMarketplaceListings().find((l) => l.price <= 50)!;

    // Insufficient bank balance rejected
    const poorBank = applyMarketplaceBuy({
      characterName: 'Alex',
      listingId: multitool.id,
      paymentMethod: 'bank',
      bankBalance: 5,
      devices: withCash,
    });
    expect(poorBank.ok).toBe(false);

    // Cash buy succeeds immediately
    const cashBuy = applyMarketplaceBuy({
      characterName: 'Alex',
      listingId: multitool.id,
      paymentMethod: 'cash',
      bankBalance: 5,
      devices: withCash,
      turnId: 'turn-mkt-cash-buy',
    });
    expect(cashBuy.ok).toBe(true);
    if (!cashBuy.ok) return;
    expect(cashBuy.bankTransfer).toBeUndefined();
    expect(getWalletCashTotal(cashBuy.devices.wallet, 'USD')).toBe(50 - multitool.price);
    const boughtItem = cashBuy.devices.items.find((i) => i.name === multitool.title)!;
    expect(boughtItem).toBeDefined();

    // Sell the carried item for physical cash
    const cashSell = applyMarketplaceSell({
      characterName: 'Alex',
      itemId: boughtItem.id,
      price: 25,
      paymentMethod: 'cash',
      devices: cashBuy.devices,
      turnId: 'turn-mkt-cash-sell',
    });
    expect(cashSell.ok).toBe(true);
    if (!cashSell.ok) return;
    expect(cashSell.devices.items.find((i) => i.id === boughtItem.id)).toBeUndefined();
    expect(getWalletCashTotal(cashSell.devices.wallet, 'USD')).toBe(50 - multitool.price + 25);

    // Undo the sale restores the item and reverts the sale cash
    const revertedSell = revertTurnInventory(cashSell.devices, 'turn-mkt-cash-sell');
    expect(revertedSell.items.find((i) => i.id === boughtItem.id)).toBeDefined();
    expect(getWalletCashTotal(revertedSell.wallet, 'USD')).toBe(50 - multitool.price);
  });

  it('parses AI-generated marketplace listings and round-trips through normalizeCharacterDevices', () => {
    const parsed = parseMarketplaceListingsResponse(`Here are your listings:
    {
      "listings": [
        {
          "title": "Used ThinkBook Pro Ultrabook",
          "description": "Fast work laptop.",
          "price": 310,
          "category": "electronics",
          "seller": "ByteShop",
          "condition": "Refurbished",
          "itemKind": "tool"
        },
        {
          "title": "Laptop Sleeve Case",
          "description": "Neoprene pouch only.",
          "price": 18,
          "category": "electronics",
          "seller": "CaseCorner",
          "condition": "New",
          "itemKind": "storage"
        }
      ]
    }`);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].deviceKind).toBe('laptop');
    // A sleeve/case must not unlock a functional laptop device
    expect(parsed[1].deviceKind).toBeUndefined();

    const saved = normalizeCharacterDevices({
      ...emptyCharacterDevices(),
      marketplace: { listings: parsed, orders: [], lastQuery: 'laptop' },
    });
    expect(saved.marketplace?.listings).toHaveLength(2);
    expect(saved.marketplace?.lastQuery).toBe('laptop');
  });
});

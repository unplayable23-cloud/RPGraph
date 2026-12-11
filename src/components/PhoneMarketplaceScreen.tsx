import { useEffect, useState } from 'react';
import type { MessageRecord } from '../types';
import type { StorybookCharacter } from '../storybook/runtime';
import { bankingBalanceForCharacter, formatBankingAmount } from '../chat/bankTransfers';
import {
  getWalletCashTotal,
  resolveWalletAccess,
  type CharacterDevices,
} from '../devices/deviceInventory';
import {
  emptyMarketplaceState,
  sellableInventoryItems,
  suggestedResalePrice,
  type MarketplaceCategory,
  type MarketplacePaymentMethod,
} from '../devices/marketplaceData';
import { CharacterName } from './CharacterName';
import { appDialogCoversPhone } from './phoneEscape';

type PhoneMarketplaceScreenProps = {
  owner?: StorybookCharacter;
  ownerDevices: CharacterDevices;
  characterColors: Map<string, string>;
  bankTransferMessages: MessageRecord[];
  sendLocked?: boolean;
  isRunning: boolean;
  onBack: () => void;
  onBuyListing: (request: {
    owner: StorybookCharacter;
    listingId: string;
    paymentMethod: MarketplacePaymentMethod;
  }) => boolean;
  onSellItem: (request: {
    owner: StorybookCharacter;
    itemId: string;
    price: number;
    paymentMethod: MarketplacePaymentMethod;
  }) => boolean;
  onRefreshListings?: (query: string) => Promise<void>;
};

const categoryOptions: ReadonlyArray<{ value: 'all' | MarketplaceCategory; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'electronics', label: 'Electronics' },
  { value: 'fashion', label: 'Fashion' },
  { value: 'tools', label: 'Tools' },
  { value: 'collectibles', label: 'Collectibles' },
  { value: 'consumables', label: 'Consumables' },
  { value: 'everyday', label: 'Everyday' },
];

export function PhoneMarketplaceScreen({
  owner,
  ownerDevices,
  characterColors,
  bankTransferMessages,
  sendLocked = false,
  isRunning,
  onBack,
  onBuyListing,
  onSellItem,
  onRefreshListings,
}: PhoneMarketplaceScreenProps) {
  const marketplace = ownerDevices.marketplace ?? emptyMarketplaceState();
  const [tab, setTab] = useState<'buy' | 'sell' | 'orders'>('buy');
  const [paymentMethod, setPaymentMethod] = useState<MarketplacePaymentMethod>('bank');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MarketplaceCategory>('all');
  const [query, setQuery] = useState(marketplace.lastQuery ?? '');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [customSellPrices, setCustomSellPrices] = useState<Record<string, string>>({});

  const bankBalance = owner ? bankingBalanceForCharacter(owner, bankTransferMessages) : 0;
  const walletUsdCash = getWalletCashTotal(ownerDevices.wallet, 'USD');
  const walletAccess = resolveWalletAccess(ownerDevices);
  const sellable = sellableInventoryItems(ownerDevices);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !appDialogCoversPhone()) {
        onBack();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);

  const filteredListings = marketplace.listings.filter((listing) => {
    if (categoryFilter !== 'all' && listing.category !== categoryFilter) return false;
    return true;
  });

  async function handleRefresh(customQuery?: string) {
    if (!onRefreshListings || refreshing) return;
    setRefreshing(true);
    setRefreshError('');
    try {
      await onRefreshListings((customQuery ?? query).trim());
    } catch (err) {
      setRefreshError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="phone-banking-screen phone-marketplace-screen" aria-label="Marketplace">
      <header className="phone-gallery-header phone-banking-header">
        <button type="button" onClick={onBack} aria-label="Back" title="Back" className="phone-banking-back-button">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="phone-banking-header-title">
          <span>Local Marketplace · Instant Delivery</span>
          <strong>
            <CharacterName color={owner ? characterColors.get(owner.name) : undefined}>
              {owner?.name ?? 'No Character'}
            </CharacterName>
          </strong>
        </div>
      </header>

      <div className="phone-banking-scroll">
        {/* Balances & Payment Method Switcher */}
        <section className="phone-banking-section phone-market-wallet-bar" aria-label="Payment method">
          <div className="phone-market-method-label">
            <span>{tab === 'sell' ? 'Payout destination' : 'Pay with'}</span>
            {!walletAccess.ok && paymentMethod === 'cash' && (
              <small className="phone-market-warn">{walletAccess.reason}</small>
            )}
          </div>
          <div className="phone-market-method-grid" role="radiogroup" aria-label="Payment method">
            <button
              type="button"
              role="radio"
              aria-checked={paymentMethod === 'bank'}
              className={`phone-market-method-btn${paymentMethod === 'bank' ? ' active' : ''}`}
              onClick={() => setPaymentMethod('bank')}
            >
              <small>Bank Account</small>
              <strong>{formatBankingAmount(bankBalance)}</strong>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={paymentMethod === 'cash'}
              className={`phone-market-method-btn${paymentMethod === 'cash' ? ' active' : ''}${!walletAccess.ok ? ' unavailable' : ''}`}
              onClick={() => setPaymentMethod('cash')}
              title={walletAccess.ok ? 'Pay or receive physical USD cash' : walletAccess.reason}
            >
              <small>Physical Wallet Cash</small>
              <strong>{walletAccess.ok ? formatBankingAmount(walletUsdCash) : 'Unavailable'}</strong>
            </button>
          </div>

          <div className="phone-banking-tx-filters" role="tablist" aria-label="Marketplace sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'buy'}
              className={`phone-banking-tx-filter-btn${tab === 'buy' ? ' active' : ''}`}
              onClick={() => setTab('buy')}
            >
              Buy ({marketplace.listings.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'sell'}
              className={`phone-banking-tx-filter-btn${tab === 'sell' ? ' active' : ''}`}
              onClick={() => setTab('sell')}
            >
              Sell Carried ({sellable.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'orders'}
              className={`phone-banking-tx-filter-btn${tab === 'orders' ? ' active' : ''}`}
              onClick={() => setTab('orders')}
            >
              Orders ({marketplace.orders.length})
            </button>
          </div>
        </section>

        {tab === 'buy' && (
          <section className="phone-banking-section" aria-label="Marketplace listings">
            {onRefreshListings && (
              <form
                className="phone-market-search-bar"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleRefresh();
                }}
              >
                <input
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Ask AI for listings (e.g. camera, laptop, gifts)…"
                  aria-label="Search or generate marketplace listings"
                />
                <button
                  type="submit"
                  className="phone-banking-tx-filter-btn active"
                  disabled={refreshing}
                >
                  {refreshing ? 'Loading…' : query.trim() ? 'Find' : 'AI Refresh'}
                </button>
              </form>
            )}
            {refreshError && <span className="phone-banking-hint send-hint">{refreshError}</span>}

            <div className="phone-market-categories">
              {categoryOptions.map((cat) => (
                <button
                  type="button"
                  key={cat.value}
                  className={`phone-banking-quick-chip${categoryFilter === cat.value ? ' active' : ''}`}
                  onClick={() => setCategoryFilter(cat.value)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {filteredListings.length === 0 ? (
              <span className="phone-banking-empty">
                No listings in this category right now. Use AI Refresh above to load fresh listings.
              </span>
            ) : (
              <div className="phone-market-list">
                {filteredListings.map((listing) => {
                  const canAfford =
                    paymentMethod === 'bank'
                      ? listing.price <= bankBalance
                      : walletAccess.ok && listing.price <= walletUsdCash;
                  const buyDisabled = !owner || sendLocked || isRunning || !canAfford;
                  const reason = sendLocked
                    ? 'Select a character to buy items'
                    : !canAfford
                      ? paymentMethod === 'bank'
                        ? 'Insufficient bank balance'
                        : !walletAccess.ok
                          ? walletAccess.reason
                          : 'Insufficient physical cash'
                      : undefined;

                  return (
                    <article key={listing.id} className="phone-market-card">
                      <div className="phone-market-card-top">
                        <div>
                          <strong className="phone-market-title">{listing.title}</strong>
                          <div className="phone-market-badges">
                            <span className="phone-market-tag">{listing.condition}</span>
                            <span className="phone-market-tag">{listing.category}</span>
                            <span className="phone-market-seller">@{listing.seller}</span>
                            {listing.deviceKind === 'laptop' && (
                              <span className="phone-market-tag device">Unlocks Laptop</span>
                            )}
                          </div>
                        </div>
                        <span className="phone-market-price">{formatBankingAmount(listing.price)}</span>
                      </div>
                      <p className="phone-market-desc">{listing.description}</p>
                      <div className="phone-market-card-footer">
                        {reason ? (
                          <small className="phone-market-warn">{reason}</small>
                        ) : (
                          <small className="phone-market-instant">Instant delivery to inventory</small>
                        )}
                        <button
                          type="button"
                          className="phone-market-action-btn"
                          disabled={buyDisabled}
                          onClick={() => {
                            if (!owner) return;
                            onBuyListing({ owner, listingId: listing.id, paymentMethod });
                          }}
                        >
                          Buy ({paymentMethod === 'bank' ? 'Bank' : 'Cash'})
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'sell' && (
          <section className="phone-banking-section" aria-label="Sell inventory items">
            {sellable.length === 0 ? (
              <span className="phone-banking-empty">
                No carried items in {owner?.name ?? 'this character'}&apos;s inventory to sell.
              </span>
            ) : (
              <div className="phone-market-list">
                {sellable.map((item) => {
                  const defaultPrice = suggestedResalePrice(item, marketplace);
                  const rawPrice = customSellPrices[item.id] ?? String(defaultPrice);
                  const price = Math.round(Number(rawPrice) * 100) / 100;
                  const priceValid = Number.isFinite(price) && price > 0 && price <= 500000;
                  const payoutBlocked = paymentMethod === 'cash' && !walletAccess.ok;
                  const sellDisabled = !owner || sendLocked || isRunning || !priceValid || payoutBlocked;

                  return (
                    <article key={item.id} className="phone-market-card">
                      <div className="phone-market-card-top">
                        <div>
                          <strong className="phone-market-title">
                            {item.name}
                            {(item.quantity ?? 1) > 1 ? ` (×${item.quantity})` : ''}
                          </strong>
                          <div className="phone-market-badges">
                            <span className="phone-market-tag">{item.kind}</span>
                          </div>
                        </div>
                      </div>
                      {item.notes && <p className="phone-market-desc">{item.notes}</p>}
                      <div className="phone-market-sell-row">
                        <label className="phone-market-price-input">
                          <span>Ask $</span>
                          <input
                            type="number"
                            min="0.5"
                            step="0.5"
                            aria-label={`Sale price for ${item.name}`}
                            value={rawPrice}
                            onChange={(event) =>
                              setCustomSellPrices((prev) => ({ ...prev, [item.id]: event.target.value }))
                            }
                          />
                        </label>
                        <button
                          type="button"
                          className="phone-market-action-btn sell"
                          disabled={sellDisabled}
                          onClick={() => {
                            if (!owner || !priceValid) return;
                            onSellItem({ owner, itemId: item.id, price, paymentMethod });
                          }}
                        >
                          Sell 1 ({paymentMethod === 'bank' ? '+Bank' : '+Cash'})
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'orders' && (
          <section className="phone-banking-section" aria-label="Order history">
            {marketplace.orders.length === 0 ? (
              <span className="phone-banking-empty">No Marketplace purchases or sales yet.</span>
            ) : (
              <ul className="phone-banking-transactions">
                {[...marketplace.orders].reverse().map((order) => (
                  <li key={order.id} className="phone-banking-transaction">
                    <div className="phone-banking-transaction-info">
                      <strong className="phone-banking-transaction-title">
                        {order.kind === 'buy' ? 'Bought' : 'Sold'} {order.title}
                      </strong>
                      <small className="phone-banking-transaction-time">
                        {order.paymentMethod === 'bank' ? 'Bank Account' : 'Physical Cash'}
                      </small>
                    </div>
                    <div className="phone-banking-transaction-values">
                      <span
                        className={`phone-banking-transaction-amount ${order.kind === 'sell' ? 'received' : 'sent'}`}
                      >
                        {order.kind === 'sell' ? '+' : '-'}
                        {formatBankingAmount(order.price)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

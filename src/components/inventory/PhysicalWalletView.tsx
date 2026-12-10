import { useState } from 'react';
import {
  formatCash,
  resolveWalletAccess,
  type CharacterDevices,
  type DeviceTransition,
  type WalletCardKind,
} from '../../devices/deviceInventory';
import { WhereSelect } from './InventoryItemCard';

interface PhysicalWalletViewProps {
  characterName: string;
  dev: CharacterDevices;
  onTransition: (action: DeviceTransition) => string | null;
}

export function PhysicalWalletView({ characterName, dev, onTransition }: PhysicalWalletViewProps) {
  const wallet = dev.wallet;
  const access = resolveWalletAccess(dev);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Manual adjustment form states
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustCurrency, setAdjustCurrency] = useState('USD');
  const [adjustReason, setAdjustReason] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardKind, setCardKind] = useState<WalletCardKind>('debit');
  const [cardIssuer, setCardIssuer] = useState('');
  const [cardLast4, setCardLast4] = useState('');

  // The first currency held leads (amounts in different currencies can't be ranked); the rest sit beside it.
  const held = wallet.cash.filter((c) => c.amount > 0);
  const main = held[0] ?? wallet.cash[0] ?? { currency: 'USD', amount: 0 };
  const otherCurrencies = held.filter((c) => c !== main);
  const currencyChoices = [...new Set(['USD', 'EUR', 'GBP', 'IDR', ...wallet.cash.map((c) => c.currency)])];
  const walletWhere =
    wallet.possession === 'stored' ? `bag:${wallet.containerId}` :
    wallet.possession === 'placed' ? `place:${wallet.placeId}` :
    wallet.possession;

  const handleSpendCash = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(adjustAmount);
    if (!amount || amount <= 0) return;
    const err = onTransition({
      type: 'spend-cash',
      currency: adjustCurrency,
      amount,
      reason: adjustReason.trim() || 'Manual adjustment',
    });
    if (!err) {
      setAdjustAmount('');
      setAdjustReason('');
    }
  };

  const handleReceiveCash = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(adjustAmount);
    if (!amount || amount <= 0) return;
    const err = onTransition({
      type: 'receive-cash',
      currency: adjustCurrency,
      amount,
      source: adjustReason.trim() || 'Manual addition',
    });
    if (!err) {
      setAdjustAmount('');
      setAdjustReason('');
    }
  };

  const handleAddCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardName.trim()) return;
    const err = onTransition({
      type: 'add-wallet-card',
      card: {
        name: cardName.trim(),
        kind: cardKind,
        issuer: cardIssuer.trim() || undefined,
        last4: cardLast4.trim() || undefined,
        cardholder: characterName,
      },
    });
    if (!err) {
      setCardName('');
      setCardIssuer('');
      setCardLast4('');
    }
  };

  return (
    <div className="wallet-view">
      {/* Wallet Possession Banner */}
      <div className={`wallet-status-bar ${access.ok ? 'is-accessible' : 'is-inaccessible'}`}>
        <div className="wallet-status-left">
          <span className="wallet-status-icon" aria-hidden="true">
            {access.ok ? '💳' : '⚠️'}
          </span>
          <div>
            <strong>{wallet.label}</strong>
            <div className="wallet-possession-label">
              {wallet.possession === 'carried' && 'Carried on person (in pocket / accessible)'}
              {wallet.possession === 'stored' && 'Stored inside container'}
              {wallet.possession === 'placed' && 'Placed at specific location'}
              {wallet.possession === 'lost' && 'LOST — cannot be accessed until found'}
              {wallet.possession === 'none' && 'Not in possession'}
            </div>
          </div>
        </div>
        <div className="wallet-status-right">
          <WhereSelect
            dev={dev}
            value={walletWhere}
            label="Where the wallet is"
            onChange={(location) =>
              onTransition({
                type: 'set-wallet-possession',
                possession: location.type === 'container' ? 'stored' : location.type === 'place' ? 'placed' : location.type,
                containerId: location.type === 'container' ? location.containerId : null,
                placeId: location.type === 'place' ? location.placeId : null,
              })
            }
          />
        </div>
      </div>

      {!access.ok && (
        <div className="wallet-warning-box" role="alert">
          <span aria-hidden="true">⚠️</span> {access.reason} Physical cash and cards cannot be used while inaccessible.
        </div>
      )}

      {/* Physical Cash Section */}
      <section className="wallet-cash-section">
        <div className="wallet-cash-header">
          <div>
            <h4 className="wallet-section-title">Physical Cash</h4>
            <span className="wallet-cash-subtitle">
              Tangible currency in wallet — separate from phone Banking app digital balance
            </span>
          </div>
          <div className="wallet-cash-main">
            <span className="wallet-cash-amount">{formatCash(main.amount, main.currency)}</span>
          </div>
        </div>

        {otherCurrencies.length > 0 && (
          <div className="wallet-other-currencies">
            {otherCurrencies.map((entry) => (
              <div key={entry.currency} className="wallet-currency-pill">
                <strong>{formatCash(entry.amount, entry.currency)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Cards Section */}
      <section className="wallet-cards-section">
        <h4 className="wallet-section-title">Cards & IDs ({wallet.cards.length})</h4>
        {wallet.cards.length === 0 ? (
          <div className="wallet-empty-cards">
            No cards in wallet. Cards picked up or established in the story will appear here.
          </div>
        ) : (
          <div className="wallet-cards-grid">
            {wallet.cards.map((card) => (
              <div key={card.id} className={`wallet-card-item is-${card.kind}`}>
                <div className="wallet-card-top">
                  <span className="wallet-card-kind-badge">{card.kind.toUpperCase()}</span>
                  {card.issuer && <span className="wallet-card-issuer">{card.issuer}</span>}
                </div>
                <div className="wallet-card-chip" aria-hidden="true">
                  <div className="wallet-card-chip-lines" />
                </div>
                <div className="wallet-card-name">{card.name}</div>
                <div className="wallet-card-bottom">
                  <span className="wallet-card-number">
                    {card.last4 ? `•••• •••• •••• ${card.last4}` : '•••• •••• •••• ••••'}
                  </span>
                  {card.cardholder && <span className="wallet-card-holder">{card.cardholder}</span>}
                </div>
                <button
                  type="button"
                  className="wallet-card-remove"
                  onClick={() => onTransition({ type: 'remove-wallet-card', cardId: card.id })}
                  title="Remove card from wallet"
                  aria-label={`Remove ${card.name}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Receipts Section */}
      {wallet.receipts.length > 0 && (
        <section className="wallet-receipts-section">
          <h4 className="wallet-section-title">Physical Receipts & Tickets</h4>
          <ul className="wallet-receipts-list">
            {wallet.receipts.slice(-6).reverse().map((rcpt) => (
              <li key={rcpt.id} className="wallet-receipt-item">
                <div className="wallet-receipt-info">
                  <strong>{rcpt.title}</strong>
                  {rcpt.date && <span className="wallet-receipt-date">{rcpt.date}</span>}
                </div>
                {typeof rcpt.amount === 'number' && (
                  <span className="wallet-receipt-amount">
                    −{formatCash(rcpt.amount, rcpt.currency || 'USD')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Advanced / Manual State Correction Area */}
      <div className="wallet-advanced-toggle">
        <button
          type="button"
          className="advanced-toggle-btn"
          onClick={() => setShowAdvanced((prev) => !prev)}
        >
          {showAdvanced ? '▼ Hide Manual Wallet Corrections' : '▶ Advanced / Manual Wallet Corrections'}
        </button>
      </div>

      {showAdvanced && (
        <div className="wallet-advanced-box">
          <p className="advanced-help-text">
            Automatic RP turn processing manages cash and cards from the story. Use these tools only to fix mistakes or test scenarios.
          </p>

          <div className="wallet-correction-grid">
            <form onSubmit={handleSpendCash} className="wallet-correction-card">
              <div className="wallet-correction-heading">
                <h5>Cash Correction</h5>
                <span>Physical cash only</span>
              </div>
              <div className="wallet-cash-fields">
                <label>
                  Amount
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    aria-label="Amount"
                  />
                </label>
                <label>
                  Currency
                  <select
                    value={adjustCurrency}
                    onChange={(e) => setAdjustCurrency(e.target.value)}
                    aria-label="Currency"
                  >
                    {currencyChoices.map((code) => (
                      <option key={code} value={code}>{code}</option>
                    ))}
                  </select>
                </label>
                <label className="wallet-field-wide">
                  Reason
                  <input
                    type="text"
                    placeholder="Coffee, taxi, payment…"
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    aria-label="Reason for cash correction"
                  />
                </label>
              </div>
              <div className="wallet-correction-actions">
                <button type="submit" className="inventory-action-btn danger" disabled={!adjustAmount || Number(adjustAmount) <= 0}>
                  Spend Cash
                </button>
                <button
                  type="button"
                  className="inventory-action-btn primary"
                  disabled={!adjustAmount || Number(adjustAmount) <= 0}
                  onClick={handleReceiveCash}
                >
                  Receive Cash
                </button>
              </div>
            </form>

            <form onSubmit={handleAddCard} className="wallet-correction-card">
              <div className="wallet-correction-heading">
                <h5>Add Card or ID</h5>
                <span>Physical wallet contents</span>
              </div>
              <div className="wallet-card-fields">
                <label className="wallet-field-wide">
                  Name
                  <input
                    type="text"
                    placeholder="Metro Pass, Driver License…"
                    value={cardName}
                    onChange={(e) => setCardName(e.target.value)}
                    aria-label="Card name"
                  />
                </label>
                <label>
                  Type
                  <select
                    value={cardKind}
                    onChange={(e) => setCardKind(e.target.value as WalletCardKind)}
                    aria-label="Card kind"
                  >
                    <option value="debit">Debit Card</option>
                    <option value="credit">Credit Card</option>
                    <option value="id">ID / License</option>
                    <option value="transit">Transit Card</option>
                    <option value="membership">Membership</option>
                    <option value="business">Business Card</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label>
                  Issuer
                  <input
                    type="text"
                    placeholder="Bank or agency"
                    value={cardIssuer}
                    onChange={(e) => setCardIssuer(e.target.value)}
                    aria-label="Card issuer"
                  />
                </label>
                <label>
                  Last 4
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="1234"
                    value={cardLast4}
                    onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))}
                    aria-label="Last four digits"
                  />
                </label>
              </div>
              <div className="wallet-correction-actions">
                <button type="submit" className="inventory-action-btn primary" disabled={!cardName.trim()}>
                  Add Card
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

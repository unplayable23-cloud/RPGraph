import { useEffect, useState } from 'react';
import type { MessageRecord } from '../types';
import type { StorybookCharacter } from '../storybook/runtime';
import { bankingBalanceForCharacter, formatBankingAmount } from '../chat/bankTransfers';
import type { CharacterDevices } from '../devices/deviceInventory';
import {
  cryptoCoinCatalog,
  cryptoPortfolioSummary,
  emptyCryptoState,
  formatCoinUnits,
  formatCryptoPrice,
  roundCoinUnits,
  type CryptoMarket,
  type CryptoSymbol,
} from '../devices/cryptoData';
import { CharacterName } from './CharacterName';
import { appDialogCoversPhone } from './phoneEscape';

type PhoneCryptoScreenProps = {
  owner?: StorybookCharacter;
  ownerDevices: CharacterDevices;
  market: CryptoMarket;
  characterColors: Map<string, string>;
  bankTransferMessages: MessageRecord[];
  sendLocked?: boolean;
  isRunning: boolean;
  onBack: () => void;
  onBuyCrypto: (request: {
    owner: StorybookCharacter;
    symbol: CryptoSymbol;
    usdAmount: number;
  }) => boolean;
  onSellCrypto: (request: {
    owner: StorybookCharacter;
    symbol: CryptoSymbol;
    units: number;
  }) => boolean;
};

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 68;
  const height = 22;
  const points = values
    .map((val, idx) => {
      const x = (idx / (values.length - 1)) * width;
      const y = height - 2 - ((val - min) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="phone-crypto-sparkline">
      <polyline fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  );
}

export function PhoneCryptoScreen({
  owner,
  ownerDevices,
  market,
  characterColors,
  bankTransferMessages,
  sendLocked = false,
  isRunning,
  onBack,
  onBuyCrypto,
  onSellCrypto,
}: PhoneCryptoScreenProps) {
  const crypto = ownerDevices.crypto ?? emptyCryptoState();
  const [selectedSymbol, setSelectedSymbol] = useState<CryptoSymbol>('GHOST');
  const [tradeMode, setTradeMode] = useState<'buy' | 'sell'>('buy');
  const [buyUsdText, setBuyUsdText] = useState('');
  const [sellUnitsText, setSellUnitsText] = useState('');

  const bankBalance = owner ? bankingBalanceForCharacter(owner, bankTransferMessages) : 0;
  const portfolio = cryptoPortfolioSummary(crypto, market);
  const selectedDef = cryptoCoinCatalog.find((c) => c.symbol === selectedSymbol) ?? cryptoCoinCatalog[0];
  const selectedMarket = market[selectedSymbol];
  const selectedHolding = crypto.holdings[selectedSymbol] ?? { units: 0, totalCostUsd: 0 };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !appDialogCoversPhone()) {
        onBack();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);

  const buyUsd = Math.round(Number(buyUsdText) * 100) / 100;
  const buyValid = Number.isFinite(buyUsd) && buyUsd >= 1;
  const buyInsufficient = buyValid && buyUsd > bankBalance;
  const estBuyUnits = buyValid && selectedMarket.price > 0 ? roundCoinUnits(buyUsd / selectedMarket.price) : 0;
  const canBuy = !!owner && !sendLocked && !isRunning && buyValid && !buyInsufficient && estBuyUnits > 0;

  const sellUnits = roundCoinUnits(Number(sellUnitsText));
  const sellValid = Number.isFinite(sellUnits) && sellUnits > 0;
  const sellInsufficient = sellValid && sellUnits > selectedHolding.units + 1e-6;
  const estSellUsd =
    sellValid && selectedMarket.price > 0
      ? Math.round(Math.min(sellUnits, selectedHolding.units) * selectedMarket.price * 100) / 100
      : 0;
  const canSell =
    !!owner && !sendLocked && !isRunning && sellValid && !sellInsufficient && estSellUsd >= 0.01;

  const tradeHint = sendLocked
    ? 'Trading is locked for the Narrator. Select a character first.'
    : tradeMode === 'buy'
      ? buyInsufficient
        ? 'Not enough bank balance for this purchase.'
        : buyUsdText.trim() && buyUsd > 0 && buyUsd < 1
          ? 'Minimum crypto purchase is $1.00.'
          : undefined
      : sellInsufficient
        ? `You only hold ${formatCoinUnits(selectedHolding.units)} ${selectedSymbol}.`
        : undefined;

  return (
    <div className="phone-banking-screen phone-crypto-screen" aria-label="Crypto Exchange">
      <header className="phone-gallery-header phone-banking-header">
        <button type="button" onClick={onBack} aria-label="Back" title="Back" className="phone-banking-back-button">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="phone-banking-header-title">
          <span>NovaEx · Fictional Crypto</span>
          <strong>
            <CharacterName color={owner ? characterColors.get(owner.name) : undefined}>
              {owner?.name ?? 'No Account'}
            </CharacterName>
          </strong>
        </div>
      </header>

      <div className="phone-banking-scroll">
        {/* Portfolio Summary Card */}
        <section className="phone-banking-section phone-crypto-portfolio" aria-label="Crypto portfolio">
          <div className="phone-crypto-portfolio-grid">
            <div>
              <small>Crypto Holdings</small>
              <strong className="phone-crypto-big-val">{formatBankingAmount(portfolio.totalValueUsd)}</strong>
              {portfolio.totalCostUsd > 0 && (
                <span className={`phone-crypto-pnl ${portfolio.pnlUsd >= 0 ? 'up' : 'down'}`}>
                  {portfolio.pnlUsd >= 0 ? '+' : ''}
                  {formatBankingAmount(portfolio.pnlUsd)}
                </span>
              )}
            </div>
            <div>
              <small>Bank Buying Power</small>
              <strong className="phone-crypto-bank-val">{formatBankingAmount(bankBalance)}</strong>
              <span className="phone-crypto-note">Prices move each RP turn</span>
            </div>
          </div>
        </section>

        {/* Fictional Coin Market List */}
        <section className="phone-banking-section" aria-label="Fictional coins">
          <div className="phone-banking-section-heading">
            <h4>Market</h4>
          </div>
          <div className="phone-crypto-coin-list" role="listbox" aria-label="Coins">
            {cryptoCoinCatalog.map((def) => {
              const coin = market[def.symbol];
              const holding = crypto.holdings[def.symbol];
              const pct =
                coin.previousPrice > 0
                  ? ((coin.price - coin.previousPrice) / coin.previousPrice) * 100
                  : 0;
              const isUp = pct >= 0;
              const active = def.symbol === selectedSymbol;

              return (
                <button
                  type="button"
                  key={def.symbol}
                  role="option"
                  aria-selected={active}
                  className={`phone-crypto-coin-row${active ? ' active' : ''}`}
                  onClick={() => {
                    setSelectedSymbol(def.symbol);
                    setSellUnitsText('');
                  }}
                >
                  <div className="phone-crypto-coin-id">
                    <span className="phone-crypto-badge" style={{ borderColor: def.accent, color: def.accent }}>
                      {def.symbol}
                    </span>
                    <div className="phone-crypto-coin-meta">
                      <strong>{def.name}</strong>
                      <small>
                        {holding.units > 0
                          ? `Held: ${formatCoinUnits(holding.units)} (${formatBankingAmount(holding.units * coin.price)})`
                          : def.tagline}
                      </small>
                    </div>
                  </div>
                  <Sparkline values={coin.history} color={isUp ? '#34d399' : '#f87171'} />
                  <div className="phone-crypto-coin-price">
                    <strong>{formatCryptoPrice(coin.price)}</strong>
                    <small className={isUp ? 'up' : 'down'}>
                      {isUp ? '+' : ''}
                      {pct.toFixed(1)}%
                    </small>
                  </div>
                </button>
              );
            })}
          </div>
          {selectedMarket.lastHeadline && (
            <div className="phone-crypto-headline">
              Market Pulse: {selectedMarket.lastHeadline}
            </div>
          )}
        </section>

        {/* Trade Ticket */}
        <section className="phone-banking-section" aria-label={`Trade ${selectedSymbol}`}>
          <div className="phone-banking-section-heading">
            <h4>
              Trade {selectedDef.name} ({selectedSymbol}) · {formatCryptoPrice(selectedMarket.price)}
            </h4>
          </div>

          <div className="phone-banking-tx-filters" role="tablist" aria-label="Trade direction">
            <button
              type="button"
              role="tab"
              aria-selected={tradeMode === 'buy'}
              className={`phone-banking-tx-filter-btn${tradeMode === 'buy' ? ' active' : ''}`}
              onClick={() => setTradeMode('buy')}
            >
              Buy with Bank
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tradeMode === 'sell'}
              className={`phone-banking-tx-filter-btn${tradeMode === 'sell' ? ' active' : ''}`}
              onClick={() => setTradeMode('sell')}
            >
              Sell ({formatCoinUnits(selectedHolding.units)} {selectedSymbol})
            </button>
          </div>

          {tradeMode === 'buy' ? (
            <>
              <div className="phone-banking-field">
                <span>Spend from Bank ($)</span>
                <div className="phone-banking-amount-row">
                  <div className="phone-banking-amount-input-box">
                    <span className="phone-banking-amount-prefix">$</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      inputMode="decimal"
                      placeholder="0.00"
                      aria-label={`USD amount to buy ${selectedSymbol}`}
                      value={buyUsdText}
                      onChange={(event) => setBuyUsdText(event.target.value)}
                      className="phone-banking-amount-input"
                    />
                  </div>
                  <div className="phone-banking-quick-chips">
                    {[25, 100, 500].map((preset) => (
                      <button
                        type="button"
                        key={preset}
                        className="phone-banking-quick-chip"
                        onClick={() => {
                          const cur = Number(buyUsdText) || 0;
                          setBuyUsdText(String(Math.round((cur + preset) * 100) / 100));
                        }}
                      >
                        +{preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="phone-banking-quick-chip"
                      disabled={bankBalance < 1}
                      onClick={() => setBuyUsdText(String(Math.max(0, Math.floor(bankBalance * 100) / 100)))}
                    >
                      Max
                    </button>
                  </div>
                </div>
              </div>
              {estBuyUnits > 0 && (
                <small className="phone-banking-subtle-hint">
                  Estimated receive: {formatCoinUnits(estBuyUnits)} {selectedSymbol}
                </small>
              )}
              <button
                type="button"
                className="phone-banking-send-button"
                disabled={!canBuy}
                onClick={() => {
                  if (!owner || !canBuy) return;
                  if (onBuyCrypto({ owner, symbol: selectedSymbol, usdAmount: buyUsd })) {
                    setBuyUsdText('');
                  }
                }}
              >
                <span>
                  {buyValid
                    ? `Buy ${formatCoinUnits(estBuyUnits)} ${selectedSymbol} for ${formatBankingAmount(buyUsd)}`
                    : `Buy ${selectedSymbol}`}
                </span>
              </button>
            </>
          ) : (
            <>
              <div className="phone-banking-field">
                <span>Units of {selectedSymbol} to Sell</span>
                <div className="phone-banking-amount-row">
                  <div className="phone-banking-amount-input-box">
                    <input
                      type="number"
                      min="0.000001"
                      step="any"
                      inputMode="decimal"
                      placeholder="0"
                      aria-label={`Units of ${selectedSymbol} to sell`}
                      value={sellUnitsText}
                      onChange={(event) => setSellUnitsText(event.target.value)}
                      className="phone-banking-amount-input"
                    />
                  </div>
                  <div className="phone-banking-quick-chips">
                    {[
                      { label: '25%', ratio: 0.25 },
                      { label: '50%', ratio: 0.5 },
                      { label: 'All', ratio: 1 },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.label}
                        className="phone-banking-quick-chip"
                        disabled={selectedHolding.units <= 0}
                        onClick={() =>
                          setSellUnitsText(
                            String(
                              opt.ratio === 1
                                ? selectedHolding.units
                                : roundCoinUnits(selectedHolding.units * opt.ratio),
                            ),
                          )
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {estSellUsd > 0 && (
                <small className="phone-banking-subtle-hint">
                  Bank payout: {formatBankingAmount(estSellUsd)}
                </small>
              )}
              <button
                type="button"
                className="phone-banking-send-button"
                disabled={!canSell}
                onClick={() => {
                  if (!owner || !canSell) return;
                  if (onSellCrypto({ owner, symbol: selectedSymbol, units: sellUnits })) {
                    setSellUnitsText('');
                  }
                }}
              >
                <span>
                  {sellValid
                    ? `Sell ${formatCoinUnits(Math.min(sellUnits, selectedHolding.units))} ${selectedSymbol} (+${formatBankingAmount(estSellUsd)})`
                    : `Sell ${selectedSymbol}`}
                </span>
              </button>
            </>
          )}
          {tradeHint && <span className="phone-banking-hint send-hint">{tradeHint}</span>}
        </section>

        {/* Trade History */}
        {crypto.trades.length > 0 && (
          <section className="phone-banking-section" aria-label="Recent crypto trades">
            <div className="phone-banking-section-heading">
              <h4>Recent Trades</h4>
            </div>
            <ul className="phone-banking-transactions">
              {[...crypto.trades].reverse().slice(0, 12).map((trade) => (
                <li key={trade.id} className="phone-banking-transaction">
                  <div className="phone-banking-transaction-info">
                    <strong className="phone-banking-transaction-title">
                      {trade.kind === 'buy' ? 'Bought' : 'Sold'} {formatCoinUnits(trade.units)} {trade.symbol}
                    </strong>
                    <small className="phone-banking-transaction-time">
                      @ {formatCryptoPrice(trade.pricePerUnit)}
                    </small>
                  </div>
                  <div className="phone-banking-transaction-values">
                    <span
                      className={`phone-banking-transaction-amount ${trade.kind === 'sell' ? 'received' : 'sent'}`}
                    >
                      {trade.kind === 'sell' ? '+' : '-'}
                      {formatBankingAmount(trade.usdAmount)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

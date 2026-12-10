import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InventoryIcon, WalletIcon } from '../components/BigScreenIcons';
import { InventoryPanel } from '../components/InventoryPanel';
import {
  applyDeviceTransition,
  emptyCharacterDevices,
  formatCash,
} from './deviceInventory';

describe('Inventory & Wallet UI rendering', () => {
  it('renders WalletIcon and InventoryIcon with 1.8-stroke SVG conventions', () => {
    const walletHtml = renderToStaticMarkup(<WalletIcon />);
    expect(walletHtml).toContain('<svg');
    expect(walletHtml).toContain('stroke-width="1.8"');

    const invHtml = renderToStaticMarkup(<InventoryIcon />);
    expect(invHtml).toContain('<svg');
    expect(invHtml).toContain('stroke-width="1.8"');
  });

  it('renders the Inventory Overview tab with carried items, devices, and containers', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Apartment Key', kind: 'tool', quantity: 2 }).state;
    dev = applyDeviceTransition(dev, { type: 'add-container', name: 'Leather Satchel' }).state;

    const html = renderToStaticMarkup(
      <InventoryPanel
        characterId="helga"
        characterName="Helga Harper"
        dev={dev}
        defaultTab="inventory"
        onTransition={() => null}
      />,
    );

    expect(html).toContain('Apartment Key');
    expect(html).toContain('(×2)');
    expect(html).toContain('Leather Satchel');
    expect(html).toContain('Phone');
    expect(html).toContain('Laptop');
    expect(html).toContain('Current Whereabouts');
    // Ensure no raw escaped Unicode
    expect(html).not.toContain('\\u2014');
    expect(html).not.toContain('\\u2026');
  });

  it('renders the Physical Wallet tab with cash, cards, and distinct separation from banking', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 140 }).state;
    dev = applyDeviceTransition(dev, {
      type: 'add-wallet-card',
      card: { name: 'Metro Pass', kind: 'transit', issuer: 'Transit Authority', last4: '8812' },
    }).state;

    const html = renderToStaticMarkup(
      <InventoryPanel
        characterId="helga"
        characterName="Helga Harper"
        dev={dev}
        defaultTab="wallet"
        onTransition={() => null}
      />,
    );

    expect(html).toContain('Physical Cash');
    // Formatting follows the system locale, so compare against the same formatter.
    expect(html).toContain(formatCash(140, 'USD'));
    expect(html).toContain('Metro Pass');
    expect(html).toContain('8812');
    expect(html).toContain('separate from phone Banking app');
    expect(html).toContain('Advanced / Manual Wallet Corrections');
    expect(html).not.toContain('wallet-correction-grid'); // closed until explicitly requested
    expect(html).not.toContain('Spend Cash');
    expect(html).not.toContain('Add Card');
    // No raw escaped Unicode
    expect(html).not.toContain('\\u2014');
    expect(html).not.toContain('\\u2026');
  });

  it('renders the Devices & Screen Conditions tab with phone, laptop, and repair controls', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'cracked' }).state;

    const html = renderToStaticMarkup(
      <InventoryPanel
        characterName="Helga Harper"
        dev={dev}
        defaultTab="devices"
        onTransition={() => null}
      />,
    );

    expect(html).toContain('Phone');
    expect(html).toContain('Laptop');
    expect(html).toContain('Nightshift OS');
    expect(html).toContain('CRACKED');
    expect(html).toContain('Repair Phone Screen');
  });

  it('renders warning when wallet is marked lost', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-wallet-possession', possession: 'lost' }).state;

    const html = renderToStaticMarkup(
      <InventoryPanel
        characterId="helga"
        characterName="Helga Harper"
        dev={dev}
        defaultTab="wallet"
        onTransition={() => null}
      />,
    );

    expect(html).toContain('LOST');
    expect(html).toContain('cannot be accessed until found');
  });
});

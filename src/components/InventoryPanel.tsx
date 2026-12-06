import { useState } from 'react';
import {
  getWalletCashTotal,
  resolveDeviceAccess,
  resolveWalletAccess,
  type CharacterDevices,
  type DeviceKind,
  type DeviceTransition,
  type DisplayCondition,
  type ItemKind,
} from '../devices/deviceInventory';
import { PhysicalWalletView } from './inventory/PhysicalWalletView';

export type InventoryPanelProps = {
  characterId?: string;
  characterName: string;
  dev: CharacterDevices;
  defaultTab?: 'inventory' | 'wallet' | 'devices';
  onTransition: (action: DeviceTransition) => string | null;
};

const itemKinds: ItemKind[] = ['credential', 'document', 'storage', 'tool', 'keepsake', 'consumable', 'other'];
const displays: DisplayCondition[] = ['normal', 'scratched', 'cracked', 'shattered', 'dead-pixels', 'flickering', 'black'];

export function InventoryPanel({
  characterName,
  dev,
  defaultTab = 'inventory',
  onTransition,
}: InventoryPanelProps) {
  const [activeTab, setActiveTab] = useState<'inventory' | 'wallet' | 'devices'>(defaultTab);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Advanced / manual creation states
  const [itemName, setItemName] = useState('');
  const [itemKind, setItemKind] = useState<ItemKind>('other');
  const [itemQuantity, setItemQuantity] = useState('1');
  const [itemNotes, setItemNotes] = useState('');
  const [containerName, setContainerName] = useState('');
  const [placeName, setPlaceName] = useState('');

  const phoneAccess = resolveDeviceAccess(dev, 'phone');
  const laptopAccess = resolveDeviceAccess(dev, 'laptop');
  const walletAccess = resolveWalletAccess(dev);

  const carriedItems = dev.items.filter((i) => i.location.type === 'carried');
  const lostItems = dev.items.filter((i) => i.location.type === 'lost');

  const containersWithItems = dev.containers.map((container) => ({
    container,
    items: dev.items.filter((i) => i.location.type === 'container' && i.location.containerId === container.id),
    devices: (['phone', 'laptop'] as DeviceKind[]).filter(
      (k) => dev.devices[k].possession === 'stored' && dev.devices[k].containerId === container.id,
    ),
    holdsWallet: dev.wallet.possession === 'stored' && dev.wallet.containerId === container.id,
  }));

  const placesWithItems = dev.places.map((place) => ({
    place,
    items: dev.items.filter((i) => i.location.type === 'place' && i.location.placeId === place.id),
    devices: (['phone', 'laptop'] as DeviceKind[]).filter(
      (k) => dev.devices[k].possession === 'placed' && dev.devices[k].placeId === place.id,
    ),
    holdsWallet: dev.wallet.possession === 'placed' && dev.wallet.placeId === place.id,
  }));

  const carriedInvite = dev.items.find(
    (item) => item.tags.includes('nightshift-invite') && item.location.type === 'carried',
  );

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) return;
    const qty = parseInt(itemQuantity, 10);
    const err = onTransition({
      type: 'add-item',
      name: itemName.trim(),
      kind: itemKind,
      quantity: Number.isNaN(qty) ? 1 : qty,
      notes: itemNotes.trim() || undefined,
    });
    if (!err) {
      setItemName('');
      setItemNotes('');
      setItemQuantity('1');
    }
  };

  const handleAddContainer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!containerName.trim()) return;
    const err = onTransition({ type: 'add-container', name: containerName.trim() });
    if (!err) setContainerName('');
  };

  const handleAddPlace = (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeName.trim()) return;
    const err = onTransition({ type: 'add-place', name: placeName.trim() });
    if (!err) setPlaceName('');
  };

  return (
    <div className="inventory-root">
      {/* Top Header / View Switcher */}
      <div className="inventory-header-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'inventory'}
          className={`inv-tab-btn ${activeTab === 'inventory' ? 'active' : ''}`}
          onClick={() => setActiveTab('inventory')}
        >
          🎒 Inventory & Items ({dev.items.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'wallet'}
          className={`inv-tab-btn ${activeTab === 'wallet' ? 'active' : ''}`}
          onClick={() => setActiveTab('wallet')}
        >
          💳 Physical Wallet (${getWalletCashTotal(dev.wallet, 'USD').toFixed(2)})
          {dev.wallet.possession === 'lost' && <span className="tab-badge danger" style={{ marginLeft: '6px' }}>LOST</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'devices'}
          className={`inv-tab-btn ${activeTab === 'devices' ? 'active' : ''}`}
          onClick={() => setActiveTab('devices')}
        >
          📱 Devices & Conditions
          {(dev.devices.phone.display !== 'normal' || dev.devices.laptop.display !== 'normal') && (
            <span className="tab-badge danger" style={{ marginLeft: '6px' }}>DAMAGE</span>
          )}
        </button>
        {(dev.undoStack?.length ?? 0) > 0 && (
          <button
            type="button"
            className="inv-tab-btn"
            style={{
              marginLeft: 'auto',
              borderColor: 'rgba(250, 204, 21, 0.45)',
              color: '#fde047',
              background: 'rgba(250, 204, 21, 0.1)',
            }}
            onClick={() => onTransition({ type: 'undo-last-transition' })}
            title="Revert the most recent inventory, wallet, or device transition"
          >
            ↩ Undo ({dev.undoStack?.length})
          </button>
        )}
      </div>

      {activeTab === 'wallet' ? (
        <PhysicalWalletView characterName={characterName} dev={dev} onTransition={onTransition} />
      ) : activeTab === 'devices' ? (
        <div className="inventory-devices-management-view">
          {/* Phone Management Card */}
          <div className="device-mgmt-card">
            <div className="device-mgmt-header">
              <span className="device-mgmt-icon" aria-hidden="true">📱</span>
              <div>
                <h4>{dev.devices.phone.label} (Phone)</h4>
                <div className="device-mgmt-sub">
                  {dev.devices.phone.ownership} • {dev.devices.phone.possession} • {dev.devices.phone.power}
                </div>
              </div>
              <span className={`device-display-tag is-${dev.devices.phone.display}`}>
                Screen: {dev.devices.phone.display.toUpperCase()}
              </span>
            </div>

            <div className="device-mgmt-body">
              <p className="device-mgmt-desc">
                The phone is the primary communication device. When damaged in a story event, physical screen damage overlays appear additively.
              </p>

              {dev.devices.phone.display !== 'normal' ? (
                <div className="device-repair-box">
                  <span className="device-damage-notice">
                    ⚠️ Phone display is currently <strong>{dev.devices.phone.display}</strong>.
                  </span>
                  <button
                    type="button"
                    className="inventory-action-btn primary"
                    onClick={() => onTransition({ type: 'repair-device', device: 'phone' })}
                  >
                    ✨ Repair Phone Screen (Restore Normal)
                  </button>
                </div>
              ) : (
                <div className="device-undamaged-box">
                  <span className="status-badge-ok">✓ Display glass is undamaged and clear.</span>
                </div>
              )}

              <div className="device-controls-row">
                <label>
                  Simulate / Set Screen Condition:
                  <select
                    value={dev.devices.phone.display}
                    onChange={(e) =>
                      onTransition({
                        type: 'set-device-display',
                        device: 'phone',
                        display: e.target.value as DisplayCondition,
                      })
                    }
                  >
                    {displays.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </div>

          {/* Laptop Management Card */}
          <div className="device-mgmt-card">
            <div className="device-mgmt-header">
              <span className="device-mgmt-icon" aria-hidden="true">💻</span>
              <div>
                <h4>{dev.devices.laptop.label} (Laptop)</h4>
                <div className="device-mgmt-sub">
                  {dev.devices.laptop.ownership === 'none'
                    ? 'No laptop established for this character'
                    : `${dev.devices.laptop.ownership} • ${dev.devices.laptop.possession} • ${dev.devices.laptop.power}`}
                </div>
              </div>
              <span className={`device-display-tag is-${dev.devices.laptop.display}`}>
                Screen: {dev.devices.laptop.display.toUpperCase()}
              </span>
            </div>

            <div className="device-mgmt-body">
              <p className="device-mgmt-desc">
                Separate standalone workstation with Browser, Mail, Documents, Files, Notes, and Nightshift OS. Story-gated by actual possession.
              </p>

              {dev.devices.laptop.ownership === 'none' ? (
                <div className="device-unowned-prompt">
                  <p>Character does not currently own or carry a laptop.</p>
                  <button
                    type="button"
                    className="inventory-action-btn primary"
                    onClick={() => onTransition({ type: 'acquire-device', device: 'laptop' })}
                  >
                    + Establish / Acquire Laptop
                  </button>
                </div>
              ) : (
                <>
                  {dev.devices.laptop.display !== 'normal' ? (
                    <div className="device-repair-box">
                      <span className="device-damage-notice">
                        ⚠️ Laptop screen is currently <strong>{dev.devices.laptop.display}</strong>.
                      </span>
                      <button
                        type="button"
                        className="inventory-action-btn primary"
                        onClick={() => onTransition({ type: 'repair-device', device: 'laptop' })}
                      >
                        ✨ Repair Laptop Screen
                      </button>
                    </div>
                  ) : (
                    <div className="device-undamaged-box">
                      <span className="status-badge-ok">✓ Display glass is undamaged.</span>
                    </div>
                  )}

                  <div className="device-controls-row">
                    <button
                      type="button"
                      className="item-btn"
                      onClick={() =>
                        onTransition({
                          type: 'set-device-power',
                          device: 'laptop',
                          power: dev.devices.laptop.power === 'on' ? 'off' : 'on',
                        })
                      }
                    >
                      Power: {dev.devices.laptop.power === 'on' ? 'Turn Off' : 'Turn On'}
                    </button>
                    <button
                      type="button"
                      className="item-btn"
                      onClick={() =>
                        onTransition({
                          type: 'set-device-lock',
                          device: 'laptop',
                          locked: !dev.devices.laptop.locked,
                        })
                      }
                    >
                      Lock: {dev.devices.laptop.locked ? 'Unlock' : 'Lock'}
                    </button>
                    <label>
                      Condition:
                      <select
                        value={dev.devices.laptop.display}
                        onChange={(e) =>
                          onTransition({
                            type: 'set-device-display',
                            device: 'laptop',
                            display: e.target.value as DisplayCondition,
                          })
                        }
                      >
                        {displays.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Nightshift OS Card */}
          <div className="device-mgmt-card is-nightshift">
            <div className="device-mgmt-header">
              <span className="device-mgmt-icon" aria-hidden="true">◐</span>
              <div>
                <h4>Nightshift OS (Underground Terminal)</h4>
                <div className="device-mgmt-sub">
                  {dev.nightshift.unlocked
                    ? `Unlocked (Handle: ${dev.nightshift.handle})`
                    : 'Access Restricted — Valid invitation or credential required'}
                </div>
              </div>
              <span className={`device-display-tag ${dev.nightshift.unlocked ? 'is-unlocked' : 'is-locked'}`}>
                {dev.nightshift.unlocked ? 'UNLOCKED' : 'LOCKED'}
              </span>
            </div>

            <div className="device-mgmt-body">
              <p className="device-mgmt-desc">
                Laptop-only simulated underground network with anonymous forums, NullSignal encrypted messenger, leaked archives, and fictional crypto ledger. Access is never automatic.
              </p>

              {dev.nightshift.unlocked ? (
                <div className="device-undamaged-box">
                  <span className="status-badge-ok">
                    ✓ Access granted: {dev.nightshift.grantReason || 'Invitation verified'}
                  </span>
                </div>
              ) : carriedInvite ? (
                <div className="device-repair-box">
                  <span>Found invitation in pocket: <strong>{carriedInvite.name}</strong></span>
                  <button
                    type="button"
                    className="inventory-action-btn primary"
                    onClick={() =>
                      onTransition({
                        type: 'grant-nightshift',
                        inviteItemId: carriedInvite.id,
                        reason: `Redeemed ${carriedInvite.name}`,
                      })
                    }
                  >
                    Redeem Invitation Key
                  </button>
                </div>
              ) : (
                <div className="device-unowned-prompt">
                  <p>Locked. Obtain an invite key or redeem credentials through story events.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="inventory-main-content">
          {/* Whereabouts Header Banner */}
          <div className="inventory-whereabouts-banner">
            <span className="whereabouts-pin" aria-hidden="true">📍</span>
            <div className="whereabouts-info">
              <span className="whereabouts-label">Current Whereabouts:</span>
              <strong>{dev.whereabouts.label}</strong>
            </div>
            <div className="whereabouts-changer">
              <select
                value={dev.whereabouts.placeId ?? ''}
                onChange={(e) =>
                  onTransition({
                    type: 'set-whereabouts',
                    placeId: e.target.value || null,
                    label: e.target.value ? '' : dev.whereabouts.label,
                  })
                }
                aria-label="Change current location"
              >
                <option value="">On person / Out in the world</option>
                {dev.places.map((place) => (
                  <option key={place.id} value={place.id}>
                    {place.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Primary Devices Status Card */}
          <div className="inventory-devices-row">
            {/* Phone Card */}
            <div
              className={`inventory-device-card is-clickable ${phoneAccess.ok ? 'is-ok' : 'is-unavailable'}`}
              onClick={() => setActiveTab('devices')}
              title="Click to manage Phone & Screen Condition"
            >
              <div className="device-card-header">
                <span className="device-icon-badge" aria-hidden="true">📱</span>
                <div>
                  <strong>{dev.devices.phone.label}</strong>
                  <div className="device-card-sub">
                    {dev.devices.phone.possession} • {dev.devices.phone.power}
                    {dev.devices.phone.locked ? ' • locked' : ''}
                  </div>
                </div>
                {dev.devices.phone.display !== 'normal' && (
                  <span className={`device-damage-badge is-${dev.devices.phone.display}`}>
                    {dev.devices.phone.display.toUpperCase()}
                  </span>
                )}
              </div>
              <div className="device-card-status">
                {phoneAccess.ok ? (
                  <span className="status-badge-ok">Ready & Accessible</span>
                ) : (
                  <span className="status-badge-err">{phoneAccess.reason}</span>
                )}
              </div>
            </div>

            {/* Laptop Card */}
            <div
              className={`inventory-device-card is-clickable ${laptopAccess.ok ? 'is-ok' : 'is-unavailable'}`}
              onClick={() => setActiveTab('devices')}
              title="Click to manage Laptop & Nightshift"
            >
              <div className="device-card-header">
                <span className="device-icon-badge" aria-hidden="true">💻</span>
                <div>
                  <strong>{dev.devices.laptop.label}</strong>
                  <div className="device-card-sub">
                    {dev.devices.laptop.ownership === 'none'
                      ? 'No laptop established'
                      : `${dev.devices.laptop.ownership} • ${dev.devices.laptop.possession} • ${dev.devices.laptop.power}`}
                  </div>
                </div>
                {dev.devices.laptop.display !== 'normal' && (
                  <span className={`device-damage-badge is-${dev.devices.laptop.display}`}>
                    {dev.devices.laptop.display.toUpperCase()}
                  </span>
                )}
              </div>
              <div className="device-card-status">
                {laptopAccess.ok ? (
                  <span className="status-badge-ok">Ready & Accessible</span>
                ) : (
                  <span className="status-badge-err">{laptopAccess.reason}</span>
                )}
              </div>
            </div>

            {/* Physical Wallet Quick Preview Card */}
            <div
              className={`inventory-device-card is-clickable ${walletAccess.ok ? 'is-ok' : 'is-unavailable'}`}
              onClick={() => setActiveTab('wallet')}
              title="Click to open physical wallet"
            >
              <div className="device-card-header">
                <span className="device-icon-badge" aria-hidden="true">💳</span>
                <div>
                  <strong>{dev.wallet.label}</strong>
                  <div className="device-card-sub">
                    {walletAccess.ok ? 'Accessible' : walletAccess.reason}
                  </div>
                </div>
              </div>
              <div className="device-card-status">
                <span className="wallet-cash-chip">
                  ${getWalletCashTotal(dev.wallet, 'USD').toFixed(2)} USD • {dev.wallet.cards.length} Card(s)
                </span>
              </div>
            </div>
          </div>

          {/* Carried Items Section */}
          <section className="inventory-section-box">
            <h4 className="inventory-section-heading">
              <span>Items Carried On Person ({carriedItems.length})</span>
            </h4>
            {carriedItems.length === 0 ? (
              <div className="inventory-empty-hint">
                No individual loose items carried on person. Story events automatically add items picked up or received.
              </div>
            ) : (
              <div className="inventory-items-grid">
                {carriedItems.map((item) => (
                  <div key={item.id} className="inventory-item-card">
                    <div className="item-card-main">
                      <span className="item-kind-tag">{item.kind}</span>
                      <strong className="item-name">
                        {item.name}
                        {typeof item.quantity === 'number' && item.quantity > 1 ? ` (×${item.quantity})` : ''}
                      </strong>
                      {item.notes && <p className="item-notes">{item.notes}</p>}
                    </div>
                    <div className="item-card-actions">
                      {item.kind === 'consumable' && (
                        <button
                          type="button"
                          className="item-btn use"
                          onClick={() => onTransition({ type: 'consume-item', itemId: item.id, quantity: 1 })}
                          title="Use / consume 1"
                        >
                          Use
                        </button>
                      )}
                      {dev.containers.length > 0 && (
                        <select
                          className="item-store-select"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) {
                              onTransition({
                                type: 'move-item',
                                itemId: item.id,
                                location: { type: 'container', containerId: e.target.value },
                              });
                            }
                          }}
                          aria-label={`Put ${item.name} in container`}
                        >
                          <option value="">Put in bag…</option>
                          {dev.containers.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="item-btn drop"
                        onClick={() => onTransition({ type: 'remove-item', itemId: item.id })}
                        title="Discard / drop item"
                      >
                        Drop
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Bags & Containers Section */}
          <section className="inventory-section-box">
            <h4 className="inventory-section-heading">
              <span>Bags & Carried Containers ({dev.containers.length})</span>
            </h4>
            {dev.containers.length === 0 ? (
              <div className="inventory-empty-hint">
                No bags or containers (e.g. backpack, purse, suitcase). Add one below or via story events.
              </div>
            ) : (
              <div className="containers-grid">
                {containersWithItems.map(({ container, items, devices, holdsWallet }) => (
                  <div
                    key={container.id}
                    className={`container-box ${container.carried ? 'is-carried' : 'is-left-behind'}`}
                  >
                    <div className="container-header">
                      <div>
                        <strong>{container.name}</strong>
                        <div className="container-status-sub">
                          {container.carried ? '✅ Carried with you' : '❌ Left behind / Not carried'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="container-toggle-carry-btn"
                        onClick={() =>
                          onTransition({
                            type: 'set-container-carried',
                            containerId: container.id,
                            carried: !container.carried,
                          })
                        }
                      >
                        {container.carried ? 'Leave Behind' : 'Pick Up'}
                      </button>
                    </div>
                    <div className="container-contents">
                      {holdsWallet && (
                        <div className="contained-item-row is-device">
                          <span>💳 {dev.wallet.label} (Physical Wallet)</span>
                        </div>
                      )}
                      {devices.map((k) => (
                        <div key={k} className="contained-item-row is-device">
                          <span>{k === 'laptop' ? '💻' : '📱'} {dev.devices[k].label}</span>
                        </div>
                      ))}
                      {items.map((i) => (
                        <div key={i.id} className="contained-item-row">
                          <span>{i.name}{i.quantity && i.quantity > 1 ? ` (×${i.quantity})` : ''}</span>
                          <button
                            type="button"
                            className="item-take-out-btn"
                            onClick={() =>
                              onTransition({
                                type: 'move-item',
                                itemId: i.id,
                                location: { type: 'carried' },
                              })
                            }
                            title="Take out of container into hands/pocket"
                          >
                            Take out
                          </button>
                        </div>
                      ))}
                      {!holdsWallet && devices.length === 0 && items.length === 0 && (
                        <span className="container-empty-msg">Container is empty</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Stored at Places / Home Section */}
          {placesWithItems.length > 0 && (
            <section className="inventory-section-box">
              <h4 className="inventory-section-heading">
                <span>Stored at Locations & Home</span>
              </h4>
              <div className="places-grid">
                {placesWithItems.map(({ place, items, devices, holdsWallet }) => (
                  <div key={place.id} className="place-storage-card">
                    <div className="place-storage-header">
                      <strong>🏢 {place.name}</strong>
                      {dev.whereabouts.placeId === place.id && (
                        <span className="place-current-badge">You are here</span>
                      )}
                    </div>
                    <div className="place-contents">
                      {holdsWallet && <div>💳 {dev.wallet.label}</div>}
                      {devices.map((k) => (
                        <div key={k}>{k === 'laptop' ? '💻' : '📱'} {dev.devices[k].label}</div>
                      ))}
                      {items.map((i) => (
                        <div key={i.id}>{i.name}</div>
                      ))}
                      {!holdsWallet && devices.length === 0 && items.length === 0 && (
                        <span className="laptop-muted">No items stored here</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Lost Items Warning */}
          {lostItems.length > 0 && (
            <section className="inventory-section-box is-lost-box">
              <h4 className="inventory-section-heading">
                <span>⚠️ Lost or Misplaced Items ({lostItems.length})</span>
              </h4>
              <div className="inventory-items-grid">
                {lostItems.map((item) => (
                  <div key={item.id} className="inventory-item-card is-lost">
                    <strong>{item.name}</strong>
                    <button
                      type="button"
                      className="item-btn"
                      onClick={() =>
                        onTransition({
                          type: 'move-item',
                          itemId: item.id,
                          location: { type: 'carried' },
                        })
                      }
                    >
                      Recover / Found
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Advanced / Manual Corrections Area */}
          <div className="inventory-advanced-wrapper">
            <button
              type="button"
              className="advanced-toggle-btn"
              onClick={() => setShowAdvanced((prev) => !prev)}
            >
              {showAdvanced ? '▼ Hide Manual State Correction Panel' : '▶ Advanced / Manual State Correction'}
            </button>

            {showAdvanced && (
              <div className="inventory-advanced-panel">
                <p className="advanced-help-text">
                  Automatic RP turn processing manages acquisitions, spending, and device changes from narrative events. Use these forms only to manually adjust state or test scenarios.
                </p>

                <div className="advanced-grid-forms">
                  {/* Add Item Form */}
                  <form onSubmit={handleAddItem} className="advanced-form-block">
                    <h5>Manually Add Item</h5>
                    <input
                      type="text"
                      placeholder="Item name (e.g. Brass key)"
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      aria-label="Item name"
                    />
                    <div className="advanced-row">
                      <select
                        value={itemKind}
                        onChange={(e) => setItemKind(e.target.value as ItemKind)}
                        aria-label="Item kind"
                      >
                        {itemKinds.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={itemQuantity}
                        onChange={(e) => setItemQuantity(e.target.value)}
                        style={{ width: '60px' }}
                        aria-label="Quantity"
                      />
                    </div>
                    <button type="submit" className="inventory-action-btn primary">
                      Add to Inventory
                    </button>
                  </form>

                  {/* Add Bag Form */}
                  <form onSubmit={handleAddContainer} className="advanced-form-block">
                    <h5>Add Bag / Container</h5>
                    <input
                      type="text"
                      placeholder="Bag name (e.g. Leather Satchel)"
                      value={containerName}
                      onChange={(e) => setContainerName(e.target.value)}
                      aria-label="Container name"
                    />
                    <button type="submit" className="inventory-action-btn primary">
                      Add Bag
                    </button>
                  </form>

                  {/* Add Location Form */}
                  <form onSubmit={handleAddPlace} className="advanced-form-block">
                    <h5>Add Known Location</h5>
                    <input
                      type="text"
                      placeholder="Place name (e.g. Apartment, Desk)"
                      value={placeName}
                      onChange={(e) => setPlaceName(e.target.value)}
                      aria-label="Place name"
                    />
                    <button type="submit" className="inventory-action-btn primary">
                      Add Location
                    </button>
                  </form>
                </div>

                {/* Event Log */}
                {dev.log.length > 0 && (
                  <div className="inventory-event-log-box">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <h5 style={{ margin: 0 }}>Recent State Transitions ({dev.log.length})</h5>
                      {(dev.undoStack?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          className="item-btn"
                          onClick={() => onTransition({ type: 'undo-last-transition' })}
                        >
                          ↩ Undo Last Change
                        </button>
                      )}
                    </div>
                    <ul className="inventory-event-log-list">
                      {dev.log.slice(-10).reverse().map((entry, idx) => (
                        <li key={idx}>
                          <span className="log-time">{entry.at.slice(11, 19)}</span>
                          <span className="log-kind">[{entry.kind}]</span>
                          {(entry.source || entry.confidence) && (
                            <span
                              className="item-kind-tag"
                              style={{
                                marginLeft: '4px',
                                marginRight: '6px',
                                fontSize: '10px',
                                background:
                                  entry.confidence === 'medium'
                                    ? 'rgba(245, 158, 11, 0.18)'
                                    : 'rgba(56, 189, 248, 0.15)',
                                color: entry.confidence === 'medium' ? '#fcd34d' : '#7dd3fc',
                              }}
                              title={`Extraction source: ${entry.source ?? 'manual'}, confidence: ${entry.confidence ?? 'high'}`}
                            >
                              {entry.source === 'llm'
                                ? 'LLM'
                                : entry.source === 'heuristic'
                                  ? 'Heuristic'
                                  : 'Manual'}
                              {entry.confidence ? ` · ${entry.confidence}` : ''}
                            </span>
                          )}
                          <span className="log-detail">{entry.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

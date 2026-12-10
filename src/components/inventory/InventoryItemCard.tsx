import { useState } from 'react';
import type {
  CharacterDevices,
  DeviceTransition,
  InventoryItem,
  ItemKind,
  ItemLocation,
} from '../../devices/deviceInventory';

const itemKinds: ItemKind[] = ['credential', 'document', 'storage', 'tool', 'keepsake', 'consumable', 'other'];

/** Where something is, as one select value: carried, lost, bag:<id> or place:<id>. */
function whereValue(location: ItemLocation): string {
  if (location.type === 'container') return `bag:${location.containerId}`;
  if (location.type === 'place') return `place:${location.placeId}`;
  return location.type;
}

function parseWhere(value: string): ItemLocation | null {
  if (value === 'carried' || value === 'lost') return { type: value };
  if (value.startsWith('bag:')) return { type: 'container', containerId: value.slice(4) };
  if (value.startsWith('place:')) return { type: 'place', placeId: value.slice(6) };
  return null;
}

/** One select listing everywhere a thing can be: on person, each bag, each known place, lost. */
export function WhereSelect({
  dev,
  value,
  label,
  onChange,
}: {
  dev: CharacterDevices;
  value: string;
  label: string;
  onChange: (location: ItemLocation) => void;
}) {
  return (
    <select
      className="item-store-select inventory-where-select"
      value={value}
      aria-label={label}
      title={label}
      onChange={(event) => {
        const location = parseWhere(event.target.value);
        if (location) onChange(location);
      }}
    >
      {!parseWhere(value) && <option value={value}>Not in possession</option>}
      <option value="carried">On person</option>
      {dev.containers.map((bag) => (
        <option key={bag.id} value={`bag:${bag.id}`} disabled={!bag.carried && value !== `bag:${bag.id}`}>
          In {bag.name}{bag.carried ? '' : ' (left behind)'}
        </option>
      ))}
      {dev.places.map((place) => (
        <option key={place.id} value={`place:${place.id}`}>
          At {place.name}
        </option>
      ))}
      <option value="lost">Lost / left somewhere</option>
    </select>
  );
}

export function InventoryItemCard({
  item,
  dev,
  onTransition,
}: {
  item: InventoryItem;
  dev: CharacterDevices;
  onTransition: (action: DeviceTransition) => string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [kind, setKind] = useState<ItemKind>(item.kind);
  const [quantity, setQuantity] = useState(String(item.quantity ?? 1));
  const [notes, setNotes] = useState(item.notes);
  const qty = item.quantity ?? 1;
  const inHand = item.location.type === 'carried' || item.location.type === 'container';
  const herePlace = dev.places.find((place) => place.id === dev.whereabouts.placeId);

  const startEditing = () => {
    setName(item.name);
    setKind(item.kind);
    setQuantity(String(qty));
    setNotes(item.notes);
    setEditing(true);
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseInt(quantity, 10);
    const err = onTransition({
      type: 'update-item',
      itemId: item.id,
      name,
      kind,
      quantity: Number.isNaN(parsed) ? qty : parsed,
      notes,
    });
    if (!err) setEditing(false);
  };

  if (editing) {
    return (
      <form className={`inventory-item-card is-editing ${item.location.type === 'lost' ? 'is-lost' : ''}`} onSubmit={save}>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Item name" placeholder="Item name" />
        <div className="item-edit-row">
          <select value={kind} onChange={(e) => setKind(e.target.value as ItemKind)} aria-label="Item kind">
            {itemKinds.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          <input
            type="number"
            min="1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            aria-label="Quantity"
            className="item-edit-qty"
          />
        </div>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Item notes" placeholder="Notes" rows={2} />
        <div className="item-card-actions">
          <button type="submit" className="item-btn use">Save</button>
          <button type="button" className="item-btn" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </form>
    );
  }

  return (
    <div className={`inventory-item-card ${item.location.type === 'lost' ? 'is-lost' : ''}`}>
      <div className="item-card-main">
        <span className="item-kind-tag">{item.kind}</span>
        <strong className="item-name">
          {item.name}
          {qty > 1 ? ` (×${qty})` : ''}
        </strong>
        {item.notes && <p className="item-notes">{item.notes}</p>}
      </div>
      <div className="item-card-actions">
        <span className="item-stepper" role="group" aria-label={`${item.name} quantity`}>
          <button
            type="button"
            className="item-btn"
            disabled={qty <= 1}
            onClick={() => onTransition({ type: 'update-item', itemId: item.id, quantity: qty - 1 })}
            aria-label={`One fewer ${item.name}`}
          >
            −
          </button>
          <span className="item-stepper-count">{qty}</span>
          <button
            type="button"
            className="item-btn"
            onClick={() => onTransition({ type: 'update-item', itemId: item.id, quantity: qty + 1 })}
            aria-label={`One more ${item.name}`}
          >
            +
          </button>
        </span>
        <button
          type="button"
          className="item-btn use"
          onClick={() => onTransition({ type: 'consume-item', itemId: item.id, quantity: 1 })}
          title={qty > 1 ? 'Use up one' : 'Use up (removes it)'}
        >
          Use
        </button>
        <button type="button" className="item-btn" onClick={startEditing}>Edit</button>
      </div>
      <div className="item-card-actions">
        <WhereSelect
          dev={dev}
          value={whereValue(item.location)}
          label={`Move ${item.name}`}
          onChange={(location) => onTransition({ type: 'move-item', itemId: item.id, location })}
        />
        {inHand ? (
          <button
            type="button"
            className="item-btn"
            onClick={() => onTransition({ type: 'drop-item', itemId: item.id })}
            title={herePlace ? `Leave it at ${herePlace.name}` : 'Leave it behind here (no known place, so it is listed as lost)'}
          >
            Drop
          </button>
        ) : (
          <button
            type="button"
            className="item-btn"
            onClick={() => onTransition({ type: 'move-item', itemId: item.id, location: { type: 'carried' } })}
          >
            Pick up
          </button>
        )}
        <button
          type="button"
          className="item-btn drop"
          onClick={() => onTransition({ type: 'remove-item', itemId: item.id })}
          title="Delete from the inventory (Undo brings it back)"
        >
          Discard
        </button>
      </div>
    </div>
  );
}

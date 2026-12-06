import { InventoryPanel } from '../components/InventoryPanel';
import type { CharacterDevices, DeviceTransition } from '../devices/deviceInventory';

export type InventoryDialogCharacter = {
  id: string;
  name: string;
};

export function InventoryDialog({
  characters,
  characterId,
  characterName,
  dev,
  initialTab = 'inventory',
  onSelectCharacter,
  onTransition,
  onClose,
}: {
  characters: InventoryDialogCharacter[];
  characterId: string;
  characterName: string;
  dev: CharacterDevices;
  initialTab?: 'inventory' | 'wallet';
  onSelectCharacter: (characterId: string) => void;
  onTransition: (action: DeviceTransition) => string | null;
  onClose: () => void;
}) {
  return (
    <div className="dialog-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="text-dialog node-text-dialog inventory-dialog" role="dialog" aria-label="Character inventory & physical wallet">
        <div className="dialog-header">
          <div>
            <h2>Inventory & Physical Wallet</h2>
            <p>Story-aware inventory, cash, cards, and device conditions. Automatically updated on each RP turn.</p>
          </div>
          <button type="button" className="close-button" onClick={onClose} aria-label="Close dialog">
            ✕
          </button>
        </div>
        <div className="text-form inventory-dialog-body">
          <div className="inventory-character-selector-row">
            <label className="node-field-label">
              ACTIVE CHARACTER
              <select
                value={characterId}
                onChange={(event) => onSelectCharacter(event.target.value)}
                style={{ marginLeft: '10px' }}
                aria-label="Select character"
              >
                {characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {character.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <InventoryPanel
            characterId={characterId}
            characterName={characterName}
            dev={dev}
            defaultTab={initialTab}
            onTransition={onTransition}
          />
        </div>
        <div className="dialog-footer" style={{ display: 'flex', justifyContent: 'flex-end', padding: '12px 20px', borderTop: '1px solid rgba(148, 163, 184, 0.12)' }}>
          <button type="button" className="connection-button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

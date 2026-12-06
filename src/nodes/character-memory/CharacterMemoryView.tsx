import type { WorkflowNode } from '../../types';
import { normalizeCharacterMemoryState } from '../../lorebook/characterMemory';

export type CharacterMemoryActions = {
  removeCharacterMemory: (nodeId: string, characterId: string, memoryId: string) => void;
  addCharacterMemory: (nodeId: string, characterId: string, text: string) => void;
  resetCharacterMemory: (nodeId: string, characterId: string | null) => Promise<void>;
};

/** Character Memory editor: per-character lists with add/remove and per-character reset. */
export function CharacterMemoryView({ node, actions, characters }: {
  node: WorkflowNode;
  actions: CharacterMemoryActions;
  characters: Array<{ id: string; name: string }>;
}) {
  const state = normalizeCharacterMemoryState(node.data.characterMemoryState);
  return (
    <div className="character-memory-editor">
      {characters.map((character) => {
        const memories = state.memories[character.id] ?? [];
        return (
          <div className="character-memory-section" key={character.id}>
            <span className="node-field-label">{character.name} ({memories.length})</span>
            {memories.length === 0 ? (
              <span className="run-note">No memories yet.</span>
            ) : (
              <ul className="character-memory-list nowheel">
                {memories.map((memory) => (
                  <li key={memory.id} className={memory.origin === 'user' ? 'user-memory' : 'auto-memory'}>
                    <span title={`${memory.origin} · ${memory.createdAt}`}>{memory.text}</span>
                    <button type="button" onClick={() => actions.removeCharacterMemory(node.id, character.id, memory.id)} title="Delete memory">×</button>
                  </li>
                ))}
              </ul>
            )}
            <CharacterMemoryAdd actions={actions} nodeId={node.id} characterId={character.id} />
            <button type="button" className="story-memory-danger" onClick={() => void actions.resetCharacterMemory(node.id, character.id)}>
              Reset {character.name}
            </button>
          </div>
        );
      })}
      <div className="node-actions">
        <button type="button" className="story-memory-danger" onClick={() => void actions.resetCharacterMemory(node.id, null)}>
          Reset All Character Memories
        </button>
      </div>
      <p className="run-note">
        User-added memories are marked and kept during automatic updates; automatic extraction only appends.
        Resetting one character never touches another character's memories.
      </p>
    </div>
  );
}

function CharacterMemoryAdd({ actions, nodeId, characterId }: {
  actions: CharacterMemoryActions;
  nodeId: string;
  characterId: string;
}) {
  return (
    <form
      className="character-memory-add"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const input = form.elements.namedItem('memory-text') as HTMLInputElement | null;
        const text = input?.value.trim() ?? '';
        if (text) {
          actions.addCharacterMemory(nodeId, characterId, text);
          if (input) {
            input.value = '';
          }
        }
      }}
    >
      <input type="text" name="memory-text" placeholder="Add a memory for this character ..." />
      <button type="submit">Add</button>
    </form>
  );
}

import { useState } from 'react';
import {
  applyLaptopSetup,
  buildLaptopSetupPrompt,
  emptyNotes,
  laptopId,
  parseJsonObject,
  type LaptopNote,
  type NotesData,
} from '../../devices/laptopData';
import { useLaptopAppData, type LaptopContext } from './laptopFramework';
import { DraftField } from './laptopWidgets';

// ---------- Files ----------

type FileNode = { id: string; parentId: string | null; name: string; kind: 'folder' | 'file'; sizeKb: number };
type FilesData = { nodes: FileNode[] };

const emptyFiles = (): FilesData => ({
  nodes: [
    { id: 'f-root-docs', parentId: null, name: 'Documents', kind: 'folder', sizeKb: 0 },
    { id: 'f-root-pics', parentId: null, name: 'Pictures', kind: 'folder', sizeKb: 0 },
    { id: 'f-root-dl', parentId: null, name: 'Downloads', kind: 'folder', sizeKb: 0 },
  ],
});

export function FilesApp({ ctx }: { ctx: LaptopContext }) {
  const [data, update] = useLaptopAppData<FilesData>(ctx, 'files', emptyFiles);
  const [cwd, setCwd] = useState<string | null>(null);
  const [name, setName] = useState('');
  const here = data.nodes.filter((node) => node.parentId === cwd);
  const crumbs: FileNode[] = [];
  for (let cursor = cwd; cursor;) {
    const folder = data.nodes.find((node) => node.id === cursor);
    if (!folder) break;
    crumbs.unshift(folder);
    cursor = folder.parentId;
  }
  const create = (kind: 'folder' | 'file') => {
    const trimmed = name.trim();
    if (!trimmed) return;
    update((current) => ({ nodes: [...current.nodes, { id: laptopId('f'), parentId: cwd, name: trimmed, kind, sizeKb: kind === 'file' ? 1 : 0 }] }));
    setName('');
  };
  return (
    <div className="laptop-app">
      <div className="laptop-row laptop-crumbs">
        <button type="button" onClick={() => setCwd(null)}>Home</button>
        {crumbs.map((folder) => (
          <span key={folder.id}>
            {' / '}
            <button type="button" onClick={() => setCwd(folder.id)}>{folder.name}</button>
          </span>
        ))}
      </div>
      <ul className="laptop-list">
        {here.map((node) => (
          <li key={node.id}>
            {node.kind === 'folder' ? (
              <button type="button" onClick={() => setCwd(node.id)}>▤ {node.name}</button>
            ) : (
              <span>▢ {node.name} <span className="laptop-muted">({node.sizeKb} KB)</span></span>
            )}
            <button
              type="button"
              className="laptop-danger"
              aria-label={`Delete ${node.name}`}
              onClick={() => update((current) => {
                const removeIds = new Set<string>([node.id]);
                for (let grew = true; grew;) {
                  grew = false;
                  for (const entry of current.nodes) {
                    if (entry.parentId && removeIds.has(entry.parentId) && !removeIds.has(entry.id)) {
                      removeIds.add(entry.id);
                      grew = true;
                    }
                  }
                }
                return { nodes: current.nodes.filter((entry) => !removeIds.has(entry.id)) };
              })}
            >
              ×
            </button>
          </li>
        ))}
        {here.length === 0 && <li className="laptop-muted">Empty folder.</li>}
      </ul>
      <form className="laptop-row" onSubmit={(event) => { event.preventDefault(); create('file'); }}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New file or folder…" aria-label="Name" />
        <button type="submit">+ File</button>
        <button type="button" onClick={() => create('folder')}>+ Folder</button>
      </form>
    </div>
  );
}

// ---------- Photos: the character's Storybook gallery ----------

export function PhotosApp({ ctx }: { ctx: LaptopContext }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = ctx.galleryImages.find((image) => image.id === openId) ?? null;
  if (open) {
    return (
      <div className="laptop-app laptop-photo-view">
        <img className="laptop-photo-large" src={open.dataUrl} alt={open.description || open.name} />
        {open.description && <p>{open.description}</p>}
        <div className="laptop-row">
          <button type="button" onClick={() => setOpenId(null)}>Back</button>
        </div>
      </div>
    );
  }
  return (
    <div className="laptop-app">
      <p className="laptop-muted">{ctx.characterName}&apos;s pictures. Images generated or saved to this character&apos;s gallery appear here.</p>
      <div className="laptop-photo-grid">
        {ctx.galleryImages.map((image) => (
          <button key={image.id} type="button" className="laptop-photo" onClick={() => setOpenId(image.id)} title={image.description || image.name}>
            <img className="laptop-photo-thumb" src={image.dataUrl} alt="" loading="lazy" />
            <span className="laptop-photo-title">{image.description || image.name}</span>
          </button>
        ))}
        {ctx.galleryImages.length === 0 && <p className="laptop-muted">No pictures yet.</p>}
      </div>
    </div>
  );
}

// ---------- Notes ----------

export function NotesApp({ ctx }: { ctx: LaptopContext }) {
  const [data, update] = useLaptopAppData<NotesData>(ctx, 'notes', emptyNotes);
  const [openId, setOpenId] = useState<string | null>(data.notes[0]?.id ?? null);
  const open = data.notes.find((note) => note.id === openId) ?? null;
  const edit = (id: string, change: Partial<LaptopNote>) =>
    update((current) => ({ notes: current.notes.map((note) => (note.id === id ? { ...note, ...change } : note)) }));
  return (
    <div className="laptop-app laptop-mail">
      <div className="laptop-mail-list">
        <button
          type="button"
          className="laptop-primary"
          onClick={() => {
            const note: LaptopNote = { id: laptopId('n'), title: 'Untitled', body: '' };
            update((current) => ({ notes: [...current.notes, note] }));
            setOpenId(note.id);
          }}
        >
          New note
        </button>
        {data.notes.map((note) => (
          <button key={note.id} type="button" className={`laptop-mail-row${note.id === openId ? ' active' : ''}`} onClick={() => setOpenId(note.id)}>
            <span className="laptop-mail-subject">{note.title || 'Untitled'}</span>
          </button>
        ))}
      </div>
      <div className="laptop-mail-read">
        {open ? (
          <>
            <DraftField key={`${open.id}-title`} value={open.title} aria-label="Note title" onCommit={(title) => edit(open.id, { title })} />
            <DraftField key={`${open.id}-body`} multiline value={open.body} rows={12} aria-label="Note body" onCommit={(body) => edit(open.id, { body })} />
            <div className="laptop-row">
              <button
                type="button"
                className="laptop-danger"
                onClick={() => { update((current) => ({ notes: current.notes.filter((note) => note.id !== open.id) })); setOpenId(null); }}
              >
                Delete
              </button>
            </div>
          </>
        ) : (
          <p className="laptop-muted">Select a note.</p>
        )}
      </div>
    </div>
  );
}

// ---------- Settings ----------

type SettingsData = { wallpaper: number };
const emptySettings = (): SettingsData => ({ wallpaper: 0 });

const wallpapers = [
  'linear-gradient(135deg, #1b2a4a, #3b1f4d)',
  'linear-gradient(135deg, #0d3b2e, #123a5c)',
  'linear-gradient(135deg, #4a1b2a, #5c3a12)',
];

/** Fill the laptop with starter mail, docs, notes and bookmarks written for this character. */
function StorySetupButton({ ctx }: { ctx: LaptopContext }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState('');
  if (!ctx.complete) return <p className="laptop-muted">Connect a text model to set the laptop up from the story.</p>;
  const run = async () => {
    setState('busy');
    setError('');
    try {
      const reply = await ctx.complete!('Laptop setup from story', buildLaptopSetupPrompt(ctx.characterName, ctx.characterInfo, ctx.dev.nightshift.unlocked));
      const parsed = parseJsonObject(reply);
      if (!parsed) throw new Error('The model did not return readable content.');
      const apps = applyLaptopSetup(ctx.dev.laptopApps, parsed);
      for (const [app, data] of Object.entries(apps)) {
        if (data !== ctx.dev.laptopApps[app]) ctx.onTransition({ type: 'set-laptop-app', app, data });
      }
      setState('done');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setState('idle');
    }
  };
  return (
    <div>
      <button type="button" className="laptop-primary" disabled={state === 'busy'} onClick={() => { void run(); }}>
        {state === 'busy' ? 'Setting up…' : 'Set up from story'}
      </button>
      {state === 'done' && <span className="laptop-muted"> Added starter mail, documents, notes and bookmarks.</span>}
      {error && <p className="laptop-error" role="alert">{error}</p>}
    </div>
  );
}

export function SettingsApp({ ctx }: { ctx: LaptopContext }) {
  const [data, update] = useLaptopAppData<SettingsData>(ctx, 'settings', emptySettings);
  const laptop = ctx.dev.devices.laptop;
  const storageUsedMb = 1800 + JSON.stringify(ctx.dev.laptopApps).length / 1024;
  return (
    <div className="laptop-app">
      <h4>Device information</h4>
      <ul className="laptop-list">
        <li><span className="laptop-muted">Name</span> — {laptop.label}</li>
        <li><span className="laptop-muted">Ownership</span> — {laptop.ownership}</li>
        <li><span className="laptop-muted">Power</span> — {laptop.power}</li>
        <li><span className="laptop-muted">Display</span> — {laptop.display}</li>
        <li><span className="laptop-muted">Storage</span> — {(storageUsedMb / 1024).toFixed(2)} GB of 256 GB used</li>
      </ul>
      <h4>Content</h4>
      <StorySetupButton ctx={ctx} />
      <h4>Wallpaper</h4>
      <div className="laptop-row">
        {wallpapers.map((wallpaper, index) => (
          <button
            key={index}
            type="button"
            aria-label={`Wallpaper ${index + 1}`}
            className={`laptop-wallpaper-swatch${data.wallpaper === index ? ' active' : ''}`}
            style={{ background: wallpaper }}
            onClick={() => update(() => ({ wallpaper: index }))}
          />
        ))}
      </div>
      <h4>Power</h4>
      <div className="laptop-row">
        <button type="button" onClick={() => ctx.onTransition({ type: 'set-device-power', device: 'laptop', power: 'off' })}>Shut down</button>
        <button type="button" onClick={() => ctx.onTransition({ type: 'set-device-lock', device: 'laptop', locked: true })}>Lock</button>
        <button type="button" onClick={ctx.onOpenInventory}>Open inventory</button>
      </div>
    </div>
  );
}

export function laptopWallpaper(ctx: LaptopContext): string {
  const raw = ctx.dev.laptopApps.settings as SettingsData | undefined;
  const index = typeof raw?.wallpaper === 'number' ? raw.wallpaper : 0;
  return wallpapers[index] ?? wallpapers[0];
}

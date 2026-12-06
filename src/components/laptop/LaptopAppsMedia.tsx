import { useState } from 'react';
import { useLaptopAppData, type LaptopContext } from './laptopFramework';

// ---------- Files ----------

export type FileNode = { id: string; parentId: string | null; name: string; kind: 'folder' | 'file'; sizeKb: number };
type FilesData = { nodes: FileNode[] };

function seedFiles(): FilesData {
  return {
    nodes: [
      { id: 'f-root-docs', parentId: null, name: 'Documents', kind: 'folder', sizeKb: 0 },
      { id: 'f-root-pics', parentId: null, name: 'Pictures', kind: 'folder', sizeKb: 0 },
      { id: 'f-root-dl', parentId: null, name: 'Downloads', kind: 'folder', sizeKb: 0 },
      { id: 'f1', parentId: 'f-root-docs', name: 'rent-receipts.txt', kind: 'file', sizeKb: 4 },
      { id: 'f2', parentId: 'f-root-dl', name: 'transit-map.pdf', kind: 'file', sizeKb: 812 },
      { id: 'f3', parentId: 'f-root-dl', name: 'night-market-flyer.png', kind: 'file', sizeKb: 340 },
    ],
  };
}

export function FilesApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<FilesData>(ctx, 'files', seedFiles);
  const [cwd, setCwd] = useState<string | null>(null);
  const [name, setName] = useState('');
  const here = data.nodes.filter((node) => node.parentId === cwd);
  const crumbs: FileNode[] = [];
  {
    let cursor = cwd;
    while (cursor) {
      const folder = data.nodes.find((node) => node.id === cursor);
      if (!folder) break;
      crumbs.unshift(folder);
      cursor = folder.parentId;
    }
  }
  const create = (kind: 'folder' | 'file') => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setData({
      nodes: [
        ...data.nodes,
        { id: `f-${Date.now().toString(36)}`, parentId: cwd, name: trimmed, kind, sizeKb: kind === 'file' ? 1 : 0 },
      ],
    });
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
              <button type="button" onClick={() => setCwd(node.id)}>
                {'\u25A4'} {node.name}
              </button>
            ) : (
              <span>{'\u25A2'} {node.name} <span className="laptop-muted">({node.sizeKb} KB)</span></span>
            )}
            <button
              type="button"
              className="laptop-danger"
              aria-label={`Delete ${node.name}`}
              onClick={() => {
                const removeIds = new Set<string>([node.id]);
                let grew = true;
                while (grew) {
                  grew = false;
                  for (const entry of data.nodes) {
                    if (entry.parentId && removeIds.has(entry.parentId) && !removeIds.has(entry.id)) {
                      removeIds.add(entry.id);
                      grew = true;
                    }
                  }
                }
                setData({ nodes: data.nodes.filter((entry) => !removeIds.has(entry.id)) });
              }}
            >
              {'\u00D7'}
            </button>
          </li>
        ))}
        {here.length === 0 && <li className="laptop-muted">Empty folder.</li>}
      </ul>
      <form
        className="laptop-row"
        onSubmit={(event) => {
          event.preventDefault();
          create('file');
        }}
      >
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New file or folder\u2026" aria-label="Name" />
        <button type="submit">+ File</button>
        <button type="button" onClick={() => create('folder')}>+ Folder</button>
      </form>
    </div>
  );
}

// ---------- Photos & Downloads ----------

export type PhotoItem = { id: string; title: string; hue: number; kind: 'photo' | 'download' };
type PhotosData = { items: PhotoItem[] };

function seedPhotos(): PhotosData {
  return {
    items: [
      { id: 'p1', title: 'Harbor at dusk', hue: 210, kind: 'photo' },
      { id: 'p2', title: 'Market neon', hue: 320, kind: 'photo' },
      { id: 'p3', title: 'transit-map.pdf', hue: 150, kind: 'download' },
    ],
  };
}

export function PhotosApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<PhotosData>(ctx, 'photos', seedPhotos);
  const [filter, setFilter] = useState<'all' | 'photo' | 'download'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const open = data.items.find((item) => item.id === openId) ?? null;
  const visible = data.items.filter((item) => filter === 'all' || item.kind === filter);
  return (
    <div className="laptop-app">
      <div className="laptop-row">
        {(['all', 'photo', 'download'] as const).map((kind) => (
          <button key={kind} type="button" className={filter === kind ? 'laptop-primary' : ''} onClick={() => setFilter(kind)}>
            {kind === 'all' ? 'All' : kind === 'photo' ? 'Photos' : 'Downloads'}
          </button>
        ))}
      </div>
      {open ? (
        <div className="laptop-photo-view">
          <div className="laptop-photo-large" style={{ background: `linear-gradient(135deg, hsl(${open.hue} 60% 45%), hsl(${(open.hue + 60) % 360} 65% 30%))` }} />
          <p><strong>{open.title}</strong></p>
          <div className="laptop-row">
            <button type="button" onClick={() => setOpenId(null)}>Back</button>
            <button
              type="button"
              className="laptop-danger"
              onClick={() => {
                setData({ items: data.items.filter((item) => item.id !== open.id) });
                setOpenId(null);
              }}
            >
              Delete
            </button>
          </div>
        </div>
      ) : (
        <div className="laptop-photo-grid">
          {visible.map((item) => (
            <button
              key={item.id}
              type="button"
              className="laptop-photo"
              onClick={() => setOpenId(item.id)}
              title={item.title}
            >
              <span
                className="laptop-photo-thumb"
                style={{ background: `linear-gradient(135deg, hsl(${item.hue} 60% 45%), hsl(${(item.hue + 60) % 360} 65% 30%))` }}
              />
              <span className="laptop-photo-title">{item.title}</span>
            </button>
          ))}
          {visible.length === 0 && <p className="laptop-muted">Nothing here yet.</p>}
        </div>
      )}
    </div>
  );
}

// ---------- Notes ----------

export type LaptopNote = { id: string; title: string; body: string };
type NotesData = { notes: LaptopNote[] };

function seedNotes(): NotesData {
  return { notes: [{ id: 'n1', title: 'Ideas', body: 'Ask stall 27 about the old camera lens.' }] };
}

export function NotesApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<NotesData>(ctx, 'notes', seedNotes);
  const [openId, setOpenId] = useState<string | null>(data.notes[0]?.id ?? null);
  const open = data.notes.find((note) => note.id === openId) ?? null;
  return (
    <div className="laptop-app laptop-mail">
      <div className="laptop-mail-list">
        <button
          type="button"
          className="laptop-primary"
          onClick={() => {
            const note: LaptopNote = { id: `n-${Date.now().toString(36)}`, title: 'Untitled', body: '' };
            setData({ notes: [...data.notes, note] });
            setOpenId(note.id);
          }}
        >
          New note
        </button>
        {data.notes.map((note) => (
          <button
            key={note.id}
            type="button"
            className={`laptop-mail-row${note.id === openId ? ' active' : ''}`}
            onClick={() => setOpenId(note.id)}
          >
            <span className="laptop-mail-subject">{note.title || 'Untitled'}</span>
          </button>
        ))}
      </div>
      <div className="laptop-mail-read">
        {open ? (
          <>
            <input
              value={open.title}
              aria-label="Note title"
              onChange={(event) => {
                const title = event.target.value;
                setData({ notes: data.notes.map((note) => (note.id === open.id ? { ...note, title } : note)) });
              }}
            />
            <textarea
              value={open.body}
              rows={12}
              aria-label="Note body"
              onChange={(event) => {
                const body = event.target.value;
                setData({ notes: data.notes.map((note) => (note.id === open.id ? { ...note, body } : note)) });
              }}
            />
            <div className="laptop-row">
              <button
                type="button"
                className="laptop-danger"
                onClick={() => {
                  setData({ notes: data.notes.filter((note) => note.id !== open.id) });
                  setOpenId(null);
                }}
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

function seedSettings(): SettingsData {
  return { wallpaper: 0 };
}

const wallpapers = [
  'linear-gradient(135deg, #1b2a4a, #3b1f4d)',
  'linear-gradient(135deg, #0d3b2e, #123a5c)',
  'linear-gradient(135deg, #4a1b2a, #5c3a12)',
];

export function SettingsApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<SettingsData>(ctx, 'settings', seedSettings);
  const laptop = ctx.dev.devices.laptop;
  const storageUsedMb = 1800 + JSON.stringify(ctx.dev.laptopApps).length / 1024;
  return (
    <div className="laptop-app">
      <h4>Device information</h4>
      <ul className="laptop-list">
        <li><span className="laptop-muted">Name</span> \u2014 {laptop.label}</li>
        <li><span className="laptop-muted">Ownership</span> \u2014 {laptop.ownership}</li>
        <li><span className="laptop-muted">Power</span> \u2014 {laptop.power}</li>
        <li><span className="laptop-muted">Display</span> \u2014 {laptop.display}</li>
        <li><span className="laptop-muted">Storage</span> \u2014 {(storageUsedMb / 1024).toFixed(2)} GB of 256 GB used</li>
      </ul>
      <h4>Wallpaper</h4>
      <div className="laptop-row">
        {wallpapers.map((wallpaper, index) => (
          <button
            key={index}
            type="button"
            aria-label={`Wallpaper ${index + 1}`}
            className={`laptop-wallpaper-swatch${data.wallpaper === index ? ' active' : ''}`}
            style={{ background: wallpaper }}
            onClick={() => setData({ wallpaper: index })}
          />
        ))}
      </div>
      <h4>Power</h4>
      <div className="laptop-row">
        <button
          type="button"
          onClick={() => ctx.onTransition({ type: 'set-device-power', device: 'laptop', power: 'off' })}
        >
          Shut down
        </button>
        <button
          type="button"
          onClick={() => ctx.onTransition({ type: 'set-device-lock', device: 'laptop', locked: true })}
        >
          Lock
        </button>
        <button type="button" onClick={ctx.onOpenInventory}>
          Open inventory
        </button>
      </div>
    </div>
  );
}

export function laptopWallpaper(ctx: LaptopContext): string {
  const raw = ctx.dev.laptopApps.settings as SettingsData | undefined;
  const index = typeof raw?.wallpaper === 'number' ? raw.wallpaper : 0;
  return wallpapers[index] ?? wallpapers[0];
}

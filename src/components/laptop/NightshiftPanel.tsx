import { useState } from 'react';
import { canEnterNightshift } from '../../devices/deviceInventory';
import { useLaptopAppData, type LaptopContext } from './laptopFramework';

// Nightshift OS is an in-world fiction: a simulated underground environment.
// Nothing here connects to real networks, real wallets, or real services.

type ForumPost = { id: string; author: string; body: string; at: string };
type ForumThread = { id: string; board: string; title: string; posts: ForumPost[] };
type DmMessage = { id: string; from: string; body: string; at: string };
type DmThread = { contact: string; messages: DmMessage[] };
type WalletTx = { id: string; kind: 'in' | 'out'; amount: number; memo: string; at: string };
type NightshiftData = {
  entered: boolean;
  threads: ForumThread[];
  dms: DmThread[];
  wallet: { balance: number; tx: WalletTx[] };
  unlockedRooms: string[];
  archivedReads: string[];
};

const boards = ['warung-kopi', 'pasar-gelap', 'arsip'];
const rooms = [
  { id: 'lobby', title: 'Lobby', locked: false },
  { id: 'couriers', title: 'Courier board', locked: false },
  { id: 'vault', title: 'Vault room', locked: true },
];
const archiveDocs = [
  { id: 'a1', title: 'Harbor shift rotations', clearance: 'courier', body: 'Gate B changes guards at 02:40. The blind corner lasts six minutes.' },
  { id: 'a2', title: 'Stall map, night market', clearance: 'courier', body: 'Stall 33 is a drop point. Never linger past the second song.' },
  { id: 'a3', title: 'Sealed ledger fragment', clearance: 'sealed', body: 'Pages 12\u201317 are missing. The keeper knows who took them.' },
];
const contacts = ['kodok', 'rindik', 'lara'];
const cannedReplies: Record<string, string[]> = {
  kodok: ['Copy. I move at 1 AM. Same corner.', 'No headlights. Walk past, don\u2019t stop.'],
  rindik: ['I can fix that price, but it costs you a favor.', 'Send the photo first. Then we talk.'],
  lara: ['Archived. Anything else from that night?', 'The record disagrees with you. Bring proof.'],
};

function seedNightshift(handle: string): NightshiftData {
  const now = new Date().toISOString();
  return {
    entered: false,
    threads: [
      { id: 't1', board: 'warung-kopi', title: 'Rain tonight?', posts: [{ id: 'p1', author: 'rindik', body: 'Roof stalls close early. Plan around it.', at: now }] },
      { id: 't2', board: 'pasar-gelap', title: 'WTB: old film lens', posts: [{ id: 'p2', author: handle, body: 'Looking for a 50mm. Cash in ghost.', at: now }] },
    ],
    dms: contacts.map((contact) => ({ contact, messages: [{ id: `m-${contact}`, from: contact, body: contact === 'kodok' ? 'You still owe me a route.' : contact === 'rindik' ? 'I hear you need things.' : 'The archive remembers.', at: now }] })),
    wallet: { balance: 1250, tx: [{ id: 'w0', kind: 'in', amount: 1250, memo: 'Courier payout, harbor run', at: now }] },
    unlockedRooms: ['lobby', 'couriers'],
    archivedReads: [],
  };
}

export function NightshiftPanel({ ctx }: { ctx: LaptopContext }) {
  const gate = canEnterNightshift(ctx.dev);
  const handle = ctx.dev.nightshift.handle ?? 'ghost';
  const [data, setData] = useLaptopAppData<NightshiftData>(ctx, 'nightshift', () => seedNightshift(handle));
  const [tab, setTab] = useState<'forums' | 'messages' | 'archive' | 'wallet' | 'credentials'>('forums');
  const [entered, setEntered] = useState(data.entered);

  if (!gate.ok) {
    return (
      <div className="nightshift nightshift-locked">
        <h3>NIGHTSHIFT OS</h3>
        <p className="nightshift-warn">Access denied.</p>
        <p>{gate.reason}</p>
        <button type="button" onClick={ctx.onOpenInventory}>Open inventory</button>
      </div>
    );
  }

  if (!entered) {
    return (
      <div className="nightshift nightshift-login">
        <h3>NIGHTSHIFT OS</h3>
        <p className="laptop-muted">Fictional underground simulation. Nothing here leaves this device.</p>
        <p>Handle: <strong>{handle}</strong></p>
        <button
          type="button"
          className="nightshift-enter"
          onClick={() => {
            setData({ ...data, entered: true });
            setEntered(true);
          }}
        >
          Jack in
        </button>
      </div>
    );
  }

  return (
    <div className="nightshift">
      <div className="nightshift-tabs" role="tablist" aria-label="Nightshift apps">
        {(['forums', 'messages', 'archive', 'wallet', 'credentials'] as const).map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {id === 'forums' ? 'Forums' : id === 'messages' ? 'NullSignal' : id === 'archive' ? 'Archive' : id === 'wallet' ? 'Ghost wallet' : 'Credentials'}
          </button>
        ))}
      </div>
      {tab === 'forums' && <ForumsTab data={data} setData={setData} />}
      {tab === 'messages' && <MessagesTab data={data} setData={setData} />}
      {tab === 'archive' && <ArchiveTab data={data} setData={setData} />}
      {tab === 'wallet' && <WalletTab data={data} setData={setData} />}
      {tab === 'credentials' && <CredentialsTab ctx={ctx} data={data} setData={setData} />}
    </div>
  );
}

function ForumsTab({ data, setData }: { data: NightshiftData; setData: (data: NightshiftData) => void }) {
  const [board, setBoard] = useState('warung-kopi');
  const [openId, setOpenId] = useState<string | null>(data.threads[0]?.id ?? null);
  const [draft, setDraft] = useState('');
  const open = data.threads.find((thread) => thread.id === openId) ?? null;
  const visible = data.threads.filter((thread) => thread.board === board);
  return (
    <div className="nightshift-split">
      <div className="nightshift-list">
        <div className="laptop-row">
          {boards.map((id) => (
            <button key={id} type="button" className={board === id ? 'laptop-primary' : ''} onClick={() => { setBoard(id); setOpenId(null); }}>
              #{id}
            </button>
          ))}
        </div>
        {visible.map((thread) => (
          <button key={thread.id} type="button" className={`laptop-mail-row${thread.id === openId ? ' active' : ''}`} onClick={() => setOpenId(thread.id)}>
            <span className="laptop-mail-subject">{thread.title}</span>
            <span className="laptop-muted">{thread.posts.length} posts</span>
          </button>
        ))}
        {visible.length === 0 && <p className="laptop-muted">No threads on this board yet.</p>}
      </div>
      <div className="nightshift-read">
        {open ? (
          <>
            <h4>{open.title}</h4>
            {open.posts.map((post) => (
              <p key={post.id}><strong>{post.author}</strong> <span className="laptop-muted">{post.at.slice(0, 16).replace('T', ' ')}</span><br />{post.body}</p>
            ))}
            <form
              className="laptop-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (!draft.trim()) return;
                const post: ForumPost = { id: `p-${Date.now().toString(36)}`, author: 'you', body: draft.trim(), at: new Date().toISOString() };
                setData({ ...data, threads: data.threads.map((thread) => (thread.id === open.id ? { ...thread, posts: [...thread.posts, post] } : thread)) });
                setDraft('');
              }}
            >
              <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Reply\u2026" aria-label="Reply" />
              <button type="submit" className="laptop-primary">Post</button>
            </form>
          </>
        ) : (
          <p className="laptop-muted">Select a thread.</p>
        )}
      </div>
    </div>
  );
}

function MessagesTab({ data, setData }: { data: NightshiftData; setData: (data: NightshiftData) => void }) {
  const [contact, setContact] = useState(data.dms[0]?.contact ?? contacts[0]);
  const [draft, setDraft] = useState('');
  const thread = data.dms.find((entry) => entry.contact === contact) ?? null;
  return (
    <div className="nightshift-split">
      <div className="nightshift-list">
        {data.dms.map((entry) => (
          <button key={entry.contact} type="button" className={`laptop-mail-row${entry.contact === contact ? ' active' : ''}`} onClick={() => setContact(entry.contact)}>
            <span className="laptop-mail-subject">@{entry.contact}</span>
          </button>
        ))}
      </div>
      <div className="nightshift-read">
        <h4>Encrypted thread with @{contact}</h4>
        {thread?.messages.map((message) => (
          <p key={message.id} className={message.from === 'you' ? 'nightshift-me' : ''}>
            <strong>{message.from}</strong><br />{message.body}
          </p>
        ))}
        <form
          className="laptop-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.trim() || !thread) return;
            const now = new Date().toISOString();
            const mine: DmMessage = { id: `m-${Date.now().toString(36)}`, from: 'you', body: draft.trim(), at: now };
            const pool = cannedReplies[contact] ?? ['Noted.'];
            const reply: DmMessage = { id: `m-${Date.now().toString(36)}-r`, from: contact, body: pool[thread.messages.length % pool.length], at: now };
            setData({ ...data, dms: data.dms.map((entry) => (entry.contact === contact ? { ...entry, messages: [...entry.messages, mine, reply] } : entry)) });
            setDraft('');
          }}
        >
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Encrypted message\u2026" aria-label="Message" />
          <button type="submit" className="laptop-primary">Send</button>
        </form>
      </div>
    </div>
  );
}

function ArchiveTab({ data, setData }: { data: NightshiftData; setData: (data: NightshiftData) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = archiveDocs.find((doc) => doc.id === openId) ?? null;
  return (
    <div className="nightshift-split">
      <div className="nightshift-list">
        {archiveDocs.map((doc) => (
          <button
            key={doc.id}
            type="button"
            className={`laptop-mail-row${doc.id === openId ? ' active' : ''}`}
            onClick={() => {
              setOpenId(doc.id);
              if (!data.archivedReads.includes(doc.id)) {
                setData({ ...data, archivedReads: [...data.archivedReads, doc.id] });
              }
            }}
          >
            <span className="laptop-mail-subject">{doc.title}</span>
            <span className="laptop-muted">{doc.clearance}{data.archivedReads.includes(doc.id) ? ' \u00B7 read' : ''}</span>
          </button>
        ))}
      </div>
      <div className="nightshift-read">
        {open ? (
          <>
            <h4>{open.title}</h4>
            <p className="laptop-muted">Clearance: {open.clearance}</p>
            <p className="laptop-pre">{open.body}</p>
          </>
        ) : (
          <p className="laptop-muted">Select a document.</p>
        )}
      </div>
    </div>
  );
}

function WalletTab({ data, setData }: { data: NightshiftData; setData: (data: NightshiftData) => void }) {
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const tx = [...data.wallet.tx].reverse();
  const send = (event: React.FormEvent) => {
    event.preventDefault();
    const value = Math.floor(Number(amount));
    if (!Number.isFinite(value) || value <= 0) return;
    if (value > data.wallet.balance) return;
    const entry: WalletTx = { id: `w-${Date.now().toString(36)}`, kind: 'out', amount: value, memo: memo.trim() || 'Transfer', at: new Date().toISOString() };
    setData({ ...data, wallet: { balance: data.wallet.balance - value, tx: [...data.wallet.tx, entry] } });
    setAmount('');
    setMemo('');
  };
  return (
    <div className="nightshift-read">
      <p className="laptop-muted">Fictional ghost-coin. No real value, no real network.</p>
      <h4>Balance: {data.wallet.balance.toLocaleString()} GHOST</h4>
      <form className="laptop-row" onSubmit={send}>
        <input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Amount" inputMode="numeric" aria-label="Amount" />
        <input value={memo} onChange={(event) => setMemo(event.target.value)} placeholder="Memo" aria-label="Memo" />
        <button type="submit" className="laptop-primary">Send</button>
      </form>
      <ul className="laptop-list">
        {tx.map((entry) => (
          <li key={entry.id}>
            <span className={entry.kind === 'in' ? 'nightshift-in' : 'nightshift-out'}>
              {entry.kind === 'in' ? '+' : '\u2212'}{entry.amount.toLocaleString()}
            </span>{' '}
            {entry.memo} <span className="laptop-muted">{entry.at.slice(0, 16).replace('T', ' ')}</span>
          </li>
        ))}
      </ul>
      <h4>Rooms</h4>
      <ul className="laptop-list">
        {rooms.map((room) => {
          const unlocked = data.unlockedRooms.includes(room.id);
          return (
            <li key={room.id}>
              {room.title} <span className="laptop-muted">{unlocked ? 'open' : 'invitation required'}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CredentialsTab({ ctx, data, setData }: { ctx: LaptopContext; data: NightshiftData; setData: (data: NightshiftData) => void }) {
  const [reason, setReason] = useState('');
  const nightshift = ctx.dev.nightshift;
  const invites = ctx.dev.items.filter((item) => item.tags.includes('nightshift-invite'));
  const vaultUnlocked = data.unlockedRooms.includes('vault');
  return (
    <div className="nightshift-read">
      <ul className="laptop-list">
        <li><span className="laptop-muted">Handle</span> \u2014 {nightshift.handle}</li>
        <li><span className="laptop-muted">Granted</span> \u2014 {nightshift.grantedAt?.slice(0, 16).replace('T', ' ') ?? 'unknown'}</li>
        <li><span className="laptop-muted">Basis</span> \u2014 {nightshift.grantReason}</li>
      </ul>
      <h4>Invitations in inventory ({invites.length})</h4>
      {invites.length === 0 && <p className="laptop-muted">No invitation items carried.</p>}
      <ul className="laptop-list">
        {invites.map((item) => (
          <li key={item.id}>
            {item.name}
            {!vaultUnlocked && (
              <button
                type="button"
                onClick={() => {
                  setData({ ...data, unlockedRooms: [...data.unlockedRooms, 'vault'] });
                  ctx.onTransition({ type: 'remove-item', itemId: item.id });
                }}
              >
                Present to open the Vault room
              </button>
            )}
          </li>
        ))}
      </ul>
      <h4>Revoke access</h4>
      <form
        className="laptop-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (reason.trim()) ctx.onTransition({ type: 'revoke-nightshift', reason: reason.trim() });
        }}
      >
        <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason\u2026" aria-label="Revoke reason" />
        <button type="submit" className="laptop-danger">Revoke</button>
      </form>
    </div>
  );
}

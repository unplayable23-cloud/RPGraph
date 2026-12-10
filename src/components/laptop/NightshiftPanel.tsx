import { useState } from 'react';
import { canEnterNightshift } from '../../devices/deviceInventory';
import { emptyNightshift, laptopId, type DmMessage, type ForumPost, type NightshiftData, type WalletTx } from '../../devices/laptopData';
import { useLaptopAppData, type LaptopContext } from './laptopFramework';

// Nightshift OS is an in-world fiction: a simulated underground environment.
// Nothing here connects to real networks, real wallets, or real services.

type Update = (change: (current: NightshiftData) => NightshiftData) => void;
const stamp = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

export function NightshiftPanel({ ctx }: { ctx: LaptopContext }) {
  const gate = canEnterNightshift(ctx.dev);
  const handle = ctx.dev.nightshift.handle ?? 'ghost';
  const [data, update] = useLaptopAppData<NightshiftData>(ctx, 'nightshift', emptyNightshift);
  const [tab, setTab] = useState<'forums' | 'messages' | 'archive' | 'wallet' | 'credentials'>('forums');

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

  if (!data.entered) {
    return (
      <div className="nightshift nightshift-login">
        <h3>NIGHTSHIFT OS</h3>
        <p className="laptop-muted">Fictional underground network inside the story. Nothing here leaves this device.</p>
        <p>Handle: <strong>{handle}</strong></p>
        <button type="button" className="nightshift-enter" onClick={() => update((current) => ({ ...current, entered: true }))}>
          Jack in
        </button>
      </div>
    );
  }

  const empty = data.threads.length === 0 && data.dms.length === 0 && data.archive.length === 0;
  return (
    <div className="nightshift">
      <div className="nightshift-tabs" role="tablist" aria-label="Nightshift apps">
        {(['forums', 'messages', 'archive', 'wallet', 'credentials'] as const).map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {id === 'forums' ? 'Forums' : id === 'messages' ? 'NullSignal' : id === 'archive' ? 'Archive' : id === 'wallet' ? 'Ghost wallet' : 'Credentials'}
          </button>
        ))}
      </div>
      {empty && (
        <p className="laptop-muted">The network is quiet. Use Settings → Set up from story, or let the story bring you contacts and posts.</p>
      )}
      {tab === 'forums' && <ForumsTab data={data} update={update} handle={handle} />}
      {tab === 'messages' && <MessagesTab ctx={ctx} data={data} update={update} handle={handle} />}
      {tab === 'archive' && <ArchiveTab data={data} update={update} />}
      {tab === 'wallet' && <WalletTab data={data} update={update} />}
      {tab === 'credentials' && <CredentialsTab ctx={ctx} data={data} update={update} />}
    </div>
  );
}

function ForumsTab({ data, update, handle }: { data: NightshiftData; update: Update; handle: string }) {
  const boards = [...new Set(data.threads.map((thread) => thread.board))];
  const [board, setBoard] = useState(boards[0] ?? '');
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const open = data.threads.find((thread) => thread.id === openId) ?? null;
  const visible = data.threads.filter((thread) => thread.board === board);
  return (
    <div className="nightshift-split">
      <div className="nightshift-list">
        <div className="laptop-row">
          {boards.map((id) => (
            <button key={id} type="button" className={board === id ? 'laptop-primary' : ''} onClick={() => { setBoard(id); setOpenId(null); }}>#{id}</button>
          ))}
        </div>
        {visible.map((thread) => (
          <button key={thread.id} type="button" className={`laptop-mail-row${thread.id === openId ? ' active' : ''}`} onClick={() => setOpenId(thread.id)}>
            <span className="laptop-mail-subject">{thread.title}</span>
            <span className="laptop-muted">{thread.posts.length} posts</span>
          </button>
        ))}
        <form
          className="laptop-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!newTitle.trim()) return;
            const id = laptopId('t');
            const target = board || 'general';
            update((current) => ({ ...current, threads: [...current.threads, { id, board: target, title: newTitle.trim(), posts: [] }] }));
            setBoard(target);
            setOpenId(id);
            setNewTitle('');
          }}
        >
          <input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="New thread…" aria-label="New thread title" />
          <button type="submit">+</button>
        </form>
      </div>
      <div className="nightshift-read">
        {open ? (
          <>
            <h4>{open.title}</h4>
            {open.posts.map((post) => (
              <p key={post.id}><strong>{post.author}</strong> <span className="laptop-muted">{stamp(post.at)}</span><br />{post.body}</p>
            ))}
            <form
              className="laptop-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (!draft.trim()) return;
                const post: ForumPost = { id: laptopId('p'), author: handle, body: draft.trim(), at: new Date().toISOString() };
                update((current) => ({ ...current, threads: current.threads.map((thread) => (thread.id === open.id ? { ...thread, posts: [...thread.posts, post] } : thread)) }));
                setDraft('');
              }}
            >
              <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Reply…" aria-label="Reply" />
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

function MessagesTab({ ctx, data, update, handle }: { ctx: LaptopContext; data: NightshiftData; update: Update; handle: string }) {
  const [contact, setContact] = useState(data.dms[0]?.contact ?? '');
  const [draft, setDraft] = useState('');
  const [newContact, setNewContact] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const thread = data.dms.find((entry) => entry.contact === contact) ?? null;

  const send = async () => {
    if (!draft.trim() || !contact) return;
    const mine: DmMessage = { id: laptopId('dm'), from: 'you', body: draft.trim(), at: new Date().toISOString() };
    const history = [...(thread?.messages ?? []), mine];
    update((current) => ({
      ...current,
      dms: current.dms.some((entry) => entry.contact === contact)
        ? current.dms.map((entry) => (entry.contact === contact ? { ...entry, messages: [...entry.messages, mine] } : entry))
        : [...current.dms, { contact, messages: [mine] }],
    }));
    setDraft('');
    if (!ctx.complete) return;
    setWaiting(true);
    setError('');
    try {
      const reply = await ctx.complete('Nightshift NullSignal reply', `You are @${contact}, a contact on Nightshift, a hidden encrypted network in a roleplay story. You are talking to "${handle}" (${ctx.characterName}).
About ${ctx.characterName}: ${ctx.characterInfo || '(no details)'}
Conversation so far:
${history.slice(-10).map((message) => `${message.from === 'you' ? handle : `@${contact}`}: ${message.body}`).join('\n')}
Reply as @${contact} in one or two short messages' worth of text, terse and in character. Text only.`);
      const text = reply.trim();
      if (!text) throw new Error('The reply came back empty.');
      const theirs: DmMessage = { id: laptopId('dm'), from: contact, body: text, at: new Date().toISOString() };
      update((current) => ({ ...current, dms: current.dms.map((entry) => (entry.contact === contact ? { ...entry, messages: [...entry.messages, theirs] } : entry)) }));
    } catch (failure) {
      setError(`@${contact} did not answer: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setWaiting(false);
    }
  };

  return (
    <div className="nightshift-split">
      <div className="nightshift-list">
        {data.dms.map((entry) => (
          <button key={entry.contact} type="button" className={`laptop-mail-row${entry.contact === contact ? ' active' : ''}`} onClick={() => setContact(entry.contact)}>
            <span className="laptop-mail-subject">@{entry.contact}</span>
          </button>
        ))}
        <form
          className="laptop-row"
          onSubmit={(event) => {
            event.preventDefault();
            const name = newContact.replace(/^@/, '').trim();
            if (!name) return;
            if (!data.dms.some((entry) => entry.contact === name)) update((current) => ({ ...current, dms: [...current.dms, { contact: name, messages: [] }] }));
            setContact(name);
            setNewContact('');
          }}
        >
          <input value={newContact} onChange={(event) => setNewContact(event.target.value)} placeholder="@handle" aria-label="New contact" />
          <button type="submit">+</button>
        </form>
      </div>
      <div className="nightshift-read">
        {contact ? (
          <>
            <h4>Encrypted thread with @{contact}</h4>
            {thread?.messages.map((message) => (
              <p key={message.id} className={message.from === 'you' ? 'nightshift-me' : ''}>
                <strong>{message.from === 'you' ? handle : `@${message.from}`}</strong><br />{message.body}
              </p>
            ))}
            {waiting && <p className="laptop-muted">@{contact} is typing…</p>}
            {error && <p className="laptop-error" role="alert">{error}</p>}
            <form className="laptop-row" onSubmit={(event) => { event.preventDefault(); void send(); }}>
              <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Encrypted message…" aria-label="Message" />
              <button type="submit" className="laptop-primary" disabled={waiting}>Send</button>
            </form>
          </>
        ) : (
          <p className="laptop-muted">Add a contact by handle to start a thread.</p>
        )}
      </div>
    </div>
  );
}

function ArchiveTab({ data, update }: { data: NightshiftData; update: Update }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const vaultOpen = data.unlockedRooms.includes('vault');
  const docs = data.archive.filter((doc) => !doc.vault || vaultOpen);
  const sealed = data.archive.filter((doc) => doc.vault).length;
  const open = docs.find((doc) => doc.id === openId) ?? null;
  return (
    <div className="nightshift-split">
      <div className="nightshift-list">
        {docs.map((doc) => (
          <button
            key={doc.id}
            type="button"
            className={`laptop-mail-row${doc.id === openId ? ' active' : ''}`}
            onClick={() => {
              setOpenId(doc.id);
              if (!data.archivedReads.includes(doc.id)) update((current) => ({ ...current, archivedReads: [...current.archivedReads, doc.id] }));
            }}
          >
            <span className="laptop-mail-subject">{doc.title}</span>
            <span className="laptop-muted">{doc.vault ? 'vault' : 'archive'}{data.archivedReads.includes(doc.id) ? ' · read' : ''}</span>
          </button>
        ))}
        {docs.length === 0 && <p className="laptop-muted">No documents yet.</p>}
        {!vaultOpen && sealed > 0 && <p className="laptop-muted">Vault room: {sealed} sealed document{sealed === 1 ? '' : 's'}. Invitation required.</p>}
      </div>
      <div className="nightshift-read">
        {open ? (
          <>
            <h4>{open.title}</h4>
            <p className="laptop-pre">{open.body}</p>
          </>
        ) : (
          <p className="laptop-muted">Select a document.</p>
        )}
      </div>
    </div>
  );
}

function WalletTab({ data, update }: { data: NightshiftData; update: Update }) {
  const contacts = data.dms.map((entry) => entry.contact);
  const [amount, setAmount] = useState('');
  const [to, setTo] = useState(contacts[0] ?? '');
  const [memo, setMemo] = useState('');
  const [error, setError] = useState('');
  const tx = [...data.wallet.tx].reverse();
  const send = (event: React.FormEvent) => {
    event.preventDefault();
    const value = Math.floor(Number(amount));
    if (!to) return setError('Pick a contact to pay.');
    if (!Number.isFinite(value) || value <= 0) return setError('Enter an amount above zero.');
    if (value > data.wallet.balance) return setError('Not enough GHOST.');
    const entry: WalletTx = { id: laptopId('w'), kind: 'out', amount: value, to, memo: memo.trim() || 'Transfer', at: new Date().toISOString() };
    update((current) => ({ ...current, wallet: { balance: current.wallet.balance - value, tx: [...current.wallet.tx, entry] } }));
    setAmount('');
    setMemo('');
    setError('');
  };
  return (
    <div className="nightshift-read">
      <p className="laptop-muted">Fictional ghost-coin. The story sees your balance; payments from the story land here.</p>
      <h4>Balance: {data.wallet.balance.toLocaleString()} GHOST</h4>
      <form className="laptop-row" onSubmit={send}>
        <select value={to} onChange={(event) => setTo(event.target.value)} aria-label="Pay to">
          <option value="">Pay to…</option>
          {contacts.map((contact) => <option key={contact} value={contact}>@{contact}</option>)}
        </select>
        <input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Amount" inputMode="numeric" aria-label="Amount" />
        <input value={memo} onChange={(event) => setMemo(event.target.value)} placeholder="Memo" aria-label="Memo" />
        <button type="submit" className="laptop-primary">Send</button>
      </form>
      {error && <p className="laptop-error" role="alert">{error}</p>}
      <ul className="laptop-list">
        {tx.map((entry) => (
          <li key={entry.id}>
            <span className={entry.kind === 'in' ? 'nightshift-in' : 'nightshift-out'}>{entry.kind === 'in' ? '+' : '−'}{entry.amount.toLocaleString()}</span>{' '}
            {entry.to ? `to @${entry.to}: ` : ''}{entry.memo} <span className="laptop-muted">{stamp(entry.at)}</span>
          </li>
        ))}
        {tx.length === 0 && <li className="laptop-muted">No transactions yet.</li>}
      </ul>
    </div>
  );
}

function CredentialsTab({ ctx, data, update }: { ctx: LaptopContext; data: NightshiftData; update: Update }) {
  const nightshift = ctx.dev.nightshift;
  const invites = ctx.dev.items.filter((item) => item.tags.includes('nightshift-invite'));
  const vaultUnlocked = data.unlockedRooms.includes('vault');
  return (
    <div className="nightshift-read">
      <ul className="laptop-list">
        <li><span className="laptop-muted">Handle</span> — {nightshift.handle}</li>
        <li><span className="laptop-muted">Granted</span> — {nightshift.grantedAt ? stamp(nightshift.grantedAt) : 'unknown'}</li>
        <li><span className="laptop-muted">Basis</span> — {nightshift.grantReason}</li>
        <li><span className="laptop-muted">Vault room</span> — {vaultUnlocked ? 'open' : 'invitation required'}</li>
      </ul>
      {!vaultUnlocked && (
        <>
          <h4>Invitations in inventory ({invites.length})</h4>
          {invites.length === 0 && <p className="laptop-muted">No invitation items carried.</p>}
          <ul className="laptop-list">
            {invites.map((item) => (
              <li key={item.id}>
                {item.name}
                <button
                  type="button"
                  onClick={() => {
                    update((current) => ({ ...current, unlockedRooms: [...current.unlockedRooms, 'vault'] }));
                    ctx.onTransition({ type: 'remove-item', itemId: item.id });
                  }}
                >
                  Present to open the Vault room
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

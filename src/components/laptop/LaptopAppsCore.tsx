import { useEffect, useRef, useState } from 'react';
import {
  browserAddress,
  browserLinkAddress,
  browserLinkMessage,
  browserPageDocument,
  emptyBrowser,
  emptyCalendar,
  emptyDocs,
  emptyMail,
  laptopId,
  parseBrowserPage,
  withBrowserPage,
  type BrowserData,
  type CalendarData,
  type DocFile,
  type DocsData,
  type MailData,
  type MailMessage,
} from '../../devices/laptopData';
import { laptopToday, useLaptopAppData, type LaptopContext } from './laptopFramework';
import { DraftField } from './laptopWidgets';

function LaptopError({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <p className="laptop-error" role="alert">
      {text} <button type="button" onClick={onClose} aria-label="Dismiss">×</button>
    </p>
  );
}

// ---------- Browser ----------

export function BrowserApp({ ctx }: { ctx: LaptopContext }) {
  const [data, update] = useLaptopAppData<BrowserData>(ctx, 'browser', emptyBrowser);
  const [address, setAddress] = useState(data.page);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const page = data.page ? data.pages[data.page] : undefined;

  const visit = (url: string) => update((current) => ({ ...current, page: url, history: [...current.history, url].slice(-20) }));
  const navigate = async (raw: string, reload = false) => {
    const url = browserAddress(raw);
    if (!url || loading) return;
    setAddress(url);
    setError('');
    if (data.pages[url] && !reload) return visit(url);
    if (!ctx.writeWebPage) return setError('Connect a text model to browse pages.');
    setLoading(true);
    try {
      const reply = await ctx.writeWebPage(`Write the web page at "${url}" as it exists in the world of the roleplay character "${ctx.characterName}".
Character: ${ctx.characterInfo || '(no details)'}

Return ONLY one complete HTML document, starting with <!doctype html>, with a <title>.
- Make it look and behave like a real site of its kind: its own design, inline CSS, and inline JavaScript where it makes the page more fun or useful (buttons, polls, small games, pop-ups inside the page).
- Everything must be inside the document: no external files, fonts, images, libraries or requests. Use CSS, inline SVG and emoji for pictures.
- It is shown in a small window: responsive, readable from 320px wide, and never an endless loop.
- Link to 3-6 other pages of this world with <a href="https://other.address/page"> or <a href="/page">.
- Fictional: no real people and no real sites. Keep it under 300 lines.`);
      const parsed = parseBrowserPage(reply, url);
      if (!parsed) throw new Error('The page came back unreadable.');
      update((current) => withBrowserPage(current, url, parsed));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  };
  const frameRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      if (event.data?.type !== browserLinkMessage || typeof event.data.href !== 'string') return;
      const target = browserLinkAddress(event.data.href.slice(0, 500), data.page);
      if (target) void navigate(target);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  });
  const bookmarked = data.bookmarks.some((mark) => mark.url === data.page);

  return (
    <div className="laptop-app">
      <form className="laptop-browser-bar" onSubmit={(event) => { event.preventDefault(); void navigate(address); }}>
        <button
          type="button"
          onClick={() => {
            const back = data.history[data.history.length - 2];
            if (back) update((current) => ({ ...current, page: back, history: current.history.slice(0, -1) }));
            if (back) setAddress(back);
          }}
          disabled={data.history.length < 2}
          aria-label="Back"
        >
          ←
        </button>
        <input value={address} onChange={(event) => setAddress(event.target.value)} aria-label="Address" placeholder="Type an address…" spellCheck={false} />
        <button type="submit" disabled={loading}>{loading ? '…' : 'Go'}</button>
        {page && (
          <button type="button" onClick={() => { void navigate(data.page, true); }} disabled={loading} aria-label="Write this page again" title="Write this page again">↻</button>
        )}
        {page && (
          <button
            type="button"
            aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark'}
            onClick={() => update((current) => ({
              ...current,
              bookmarks: bookmarked
                ? current.bookmarks.filter((mark) => mark.url !== current.page)
                : [...current.bookmarks, { url: current.page, title: page.title }],
            }))}
          >
            {bookmarked ? '★' : '☆'}
          </button>
        )}
      </form>
      {data.bookmarks.length > 0 && (
        <div className="laptop-browser-bookmarks">
          {data.bookmarks.map((mark) => (
            <button key={mark.url} type="button" onClick={() => { void navigate(mark.url); }} title={mark.url}>{mark.title}</button>
          ))}
        </div>
      )}
      {error && <LaptopError text={error} onClose={() => setError('')} />}
      <div className="laptop-browser-page">
        {loading ? (
          <p className="laptop-muted">Loading {address}…</p>
        ) : page?.html ? (
          <iframe
            key={data.page}
            ref={frameRef}
            className="laptop-browser-frame"
            title={page.title}
            sandbox="allow-scripts allow-forms"
            srcDoc={browserPageDocument(page.html)}
          />
        ) : page ? (
          <>
            <h4>{page.title}</h4>
            {page.body.map((line, index) => <p key={index}>{line}</p>)}
            {page.links && page.links.length > 0 && (
              <div className="laptop-row">
                {page.links.map((link) => <button key={link} type="button" onClick={() => { void navigate(link); }}>{link}</button>)}
              </div>
            )}
          </>
        ) : (
          <p className="laptop-muted">Type an address to open a page in {ctx.characterName}&apos;s world.</p>
        )}
      </div>
    </div>
  );
}

// ---------- Mail ----------

export function MailApp({ ctx }: { ctx: LaptopContext }) {
  const [data, update] = useLaptopAppData<MailData>(ctx, 'mail', emptyMail);
  const [openId, setOpenId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const inbox = data.messages.filter((message) => message.folder === 'inbox');
  const sent = data.messages.filter((message) => message.folder === 'sent');
  const open = data.messages.find((message) => message.id === openId) ?? null;

  const requestReply = async (message: MailMessage) => {
    if (!ctx.complete) return;
    setWaiting(true);
    try {
      const thread = data.messages
        .filter((entry) => entry.from === message.from)
        .slice(-4)
        .map((entry) => `${entry.folder === 'sent' ? ctx.characterName : entry.from}: ${entry.subject}\n${entry.body}`)
        .join('\n---\n');
      const reply = await ctx.complete('Laptop mail reply', `You are "${message.from}", answering an email from ${ctx.characterName} in a roleplay story.
About ${ctx.characterName}: ${ctx.characterInfo || '(no details)'}
Earlier emails:
${thread}
Write the reply email body only, in character, under 120 words. No subject line, no quoting.`);
      const text = reply.trim();
      if (!text) throw new Error('The reply came back empty.');
      update((current) => ({
        messages: [...current.messages, { id: laptopId('m'), from: message.from, subject: `Re: ${message.subject}`, body: text, read: false, folder: 'inbox' }],
      }));
    } catch (failure) {
      setError(`No reply from ${message.from}: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setWaiting(false);
    }
  };

  return (
    <div className="laptop-app laptop-mail">
      <div className="laptop-mail-list">
        <button type="button" className="laptop-primary" onClick={() => { setComposing(true); setOpenId(null); }}>
          Compose
        </button>
        <h5>Inbox ({inbox.filter((message) => !message.read).length} unread)</h5>
        {inbox.length === 0 && <p className="laptop-muted">No mail yet.</p>}
        {[...inbox].reverse().map((message) => (
          <button
            key={message.id}
            type="button"
            className={`laptop-mail-row${message.read ? '' : ' unread'}${message.id === openId ? ' active' : ''}`}
            onClick={() => {
              setOpenId(message.id);
              setComposing(false);
              if (!message.read) update((current) => ({ messages: current.messages.map((entry) => (entry.id === message.id ? { ...entry, read: true } : entry)) }));
            }}
          >
            <span className="laptop-mail-from">{message.from}</span>
            <span className="laptop-mail-subject">{message.subject}</span>
          </button>
        ))}
        {sent.length > 0 && <h5>Sent</h5>}
        {[...sent].reverse().map((message) => (
          <button key={message.id} type="button" className={`laptop-mail-row${message.id === openId ? ' active' : ''}`} onClick={() => { setOpenId(message.id); setComposing(false); }}>
            <span className="laptop-mail-from">To: {message.from}</span>
            <span className="laptop-mail-subject">{message.subject}</span>
          </button>
        ))}
      </div>
      <div className="laptop-mail-read">
        {error && <LaptopError text={error} onClose={() => setError('')} />}
        {waiting && <p className="laptop-muted">Waiting for a reply…</p>}
        {composing ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!to.trim() || !body.trim()) return;
              const message: MailMessage = { id: laptopId('m'), from: to.trim(), subject: subject.trim() || '(no subject)', body: body.trim(), read: true, folder: 'sent' };
              update((current) => ({ messages: [...current.messages, message] }));
              setComposing(false);
              setTo('');
              setSubject('');
              setBody('');
              setOpenId(message.id);
              void requestReply(message);
            }}
          >
            <input value={to} onChange={(event) => setTo(event.target.value)} placeholder="To" aria-label="To" />
            <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Subject" aria-label="Subject" />
            <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write a message…" rows={8} aria-label="Body" />
            <div className="laptop-row">
              <button type="submit" className="laptop-primary">Send</button>
              <button type="button" onClick={() => setComposing(false)}>Discard</button>
            </div>
            {!ctx.complete && <p className="laptop-muted">Connect a text model to get replies.</p>}
          </form>
        ) : open ? (
          <>
            <h4>{open.subject}</h4>
            <p className="laptop-muted">{open.folder === 'sent' ? 'To' : 'From'}: {open.from}</p>
            <p className="laptop-pre">{open.body}</p>
            <div className="laptop-row">
              {open.folder === 'inbox' && (
                <button type="button" onClick={() => { setTo(open.from); setSubject(open.subject.startsWith('Re:') ? open.subject : `Re: ${open.subject}`); setBody(''); setComposing(true); }}>
                  Reply
                </button>
              )}
              <button
                type="button"
                className="laptop-danger"
                onClick={() => { update((current) => ({ messages: current.messages.filter((entry) => entry.id !== open.id) })); setOpenId(null); }}
              >
                Delete
              </button>
            </div>
          </>
        ) : (
          <p className="laptop-muted">Select a message to read it.</p>
        )}
      </div>
    </div>
  );
}

// ---------- Calendar ----------

export function CalendarApp({ ctx }: { ctx: LaptopContext }) {
  const [data, update] = useLaptopAppData<CalendarData>(ctx, 'calendar', emptyCalendar);
  const today = laptopToday(ctx);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [story, setStory] = useState(!!ctx.onAddRpEvent);
  type Row = { key: string; date: string; label: string; story: boolean; remove?: () => void };
  const rows: Row[] = [
    ...data.events.map((item) => ({
      key: item.id,
      date: item.date,
      label: item.title,
      story: false,
      remove: () => update((current) => ({ events: current.events.filter((entry) => entry.id !== item.id) })),
    })),
    ...ctx.rpEvents.map((event) => ({
      key: event.id,
      date: event.scheduledAt?.replace('T', ' ') ?? 'unscheduled',
      label: event.title,
      story: true,
      remove: ctx.onCancelRpEvent ? () => ctx.onCancelRpEvent?.(event.id) : undefined,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="laptop-app">
      <form
        className="laptop-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim() || !date) return;
          if (story && ctx.onAddRpEvent) {
            ctx.onAddRpEvent(title.trim(), `${date}T${time || '09:00'}`);
          } else {
            update((current) => ({ events: [...current.events, { id: laptopId('c'), date: time ? `${date} ${time}` : date, title: title.trim() }] }));
          }
          setTitle('');
        }}
      >
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="Date" />
        <input type="time" value={time} onChange={(event) => setTime(event.target.value)} aria-label="Time" />
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="New event…" aria-label="Event title" />
        {ctx.onAddRpEvent && (
          <label className="laptop-check">
            <input type="checkbox" checked={story} onChange={(event) => setStory(event.target.checked)} /> Story event
          </label>
        )}
        <button type="submit" className="laptop-primary">Add</button>
      </form>
      <p className="laptop-muted">Today: {today}. Story events are shared with the Events panel and the story.</p>
      <ul className="laptop-list">
        {rows.map((row) => (
          <li key={row.key} className={row.date.slice(0, 10) < today ? 'laptop-past' : ''}>
            <span className="laptop-muted">{row.date}</span> — {row.label}
            {row.story && <span className="laptop-tag">story</span>}
            {row.remove && (
              <button type="button" className="laptop-danger" onClick={row.remove} aria-label={row.story ? `Cancel ${row.label}` : `Delete ${row.label}`}>
                ×
              </button>
            )}
          </li>
        ))}
        {rows.length === 0 && <li className="laptop-muted">No events yet.</li>}
      </ul>
    </div>
  );
}

// ---------- Documents ----------

export function DocsApp({ ctx }: { ctx: LaptopContext }) {
  const [data, update] = useLaptopAppData<DocsData>(ctx, 'docs', emptyDocs);
  const [openId, setOpenId] = useState<string | null>(data.files[0]?.id ?? null);
  const [title, setTitle] = useState('');
  const open = data.files.find((file) => file.id === openId) ?? null;
  return (
    <div className="laptop-app laptop-mail">
      <div className="laptop-mail-list">
        <form
          className="laptop-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim()) return;
            const file: DocFile = { id: laptopId('d'), title: title.trim(), body: '', updatedAt: new Date().toISOString() };
            update((current) => ({ files: [...current.files, file] }));
            setOpenId(file.id);
            setTitle('');
          }}
        >
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="New document…" aria-label="Document title" />
          <button type="submit" className="laptop-primary">+</button>
        </form>
        {data.files.length === 0 && <p className="laptop-muted">No documents yet.</p>}
        {data.files.map((file) => (
          <button key={file.id} type="button" className={`laptop-mail-row${file.id === openId ? ' active' : ''}`} onClick={() => setOpenId(file.id)}>
            <span className="laptop-mail-subject">{file.title}</span>
          </button>
        ))}
      </div>
      <div className="laptop-mail-read">
        {open ? (
          <>
            <div className="laptop-row">
              <strong>{open.title}</strong>
              <button
                type="button"
                className="laptop-danger"
                onClick={() => { update((current) => ({ files: current.files.filter((file) => file.id !== open.id) })); setOpenId(null); }}
              >
                Delete
              </button>
            </div>
            <DraftField
              key={open.id}
              multiline
              value={open.body}
              rows={14}
              aria-label="Document body"
              onCommit={(body) => update((current) => ({
                files: current.files.map((file) => (file.id === open.id ? { ...file, body, updatedAt: new Date().toISOString() } : file)),
              }))}
            />
            <p className="laptop-muted">Saved automatically · {new Date(open.updatedAt).toLocaleString()}</p>
          </>
        ) : (
          <p className="laptop-muted">Select a document to edit it.</p>
        )}
      </div>
    </div>
  );
}

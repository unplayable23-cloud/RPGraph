import { useState } from 'react';
import { useLaptopAppData, type LaptopContext } from './laptopFramework';

// ---------- Browser ----------

type BrowserData = { page: string; history: string[] };

const browserPages: Record<string, { title: string; body: string[] }> = {
  'local://start': {
    title: 'Start',
    body: ['Welcome to the local net.', 'Bookmarks: city transit map, noodle reviews, night market stalls.'],
  },
  'local://transit': {
    title: 'City Transit Map',
    body: ['Line 1 (Red): Harbor \u2014 Old Town \u2014 Market \u2014 University.', 'Line 2 (Blue): Airport \u2014 Stadium \u2014 Riverside.', 'Night bus N4 runs hourly after midnight.'],
  },
  'local://noodles': {
    title: 'Noodle Reviews',
    body: ['\u201cBakmi Gang Kecil\u201d \u2014 4.8 stars, 2,140 reviews.', '\u201cMie Ayam Terminal\u201d \u2014 4.5 stars. Cash only.', 'New: midnight ramen cart near the harbor gate.'],
  },
  'local://market': {
    title: 'Night Market Stalls',
    body: ['Stall 12: second-hand lenses and film rolls.', 'Stall 27: phone repair, screen replacement while you wait.', 'Stall 33: closed until further notice.'],
  },
  'local://weather': {
    title: 'Weather',
    body: ['Tonight: overcast, 26\u00B0C, light rain after 1 AM.', 'Tomorrow: humid, scattered storms in the afternoon.'],
  },
};

function seedBrowser(): BrowserData {
  return { page: 'local://start', history: ['local://start'] };
}

export function BrowserApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<BrowserData>(ctx, 'browser', seedBrowser);
  const [address, setAddress] = useState(data.page);
  const page = browserPages[data.page] ?? browserPages['local://start'];
  const navigate = (url: string) => {
    const target = browserPages[url] ? url : 'local://start';
    setAddress(target);
    setData({ page: target, history: [...data.history, target].slice(-20) });
  };
  return (
    <div className="laptop-app">
      <form
        className="laptop-browser-bar"
        onSubmit={(event) => {
          event.preventDefault();
          navigate(address.trim() || 'local://start');
        }}
      >
        <button
          type="button"
          onClick={() => {
            const back = data.history[data.history.length - 2];
            if (back) navigate(back);
          }}
          disabled={data.history.length < 2}
          aria-label="Back"
        >
          {'\u2190'}
        </button>
        <input value={address} onChange={(event) => setAddress(event.target.value)} aria-label="Address" spellCheck={false} />
        <button type="submit">Go</button>
      </form>
      <div className="laptop-browser-bookmarks">
        {Object.keys(browserPages).map((url) => (
          <button key={url} type="button" onClick={() => navigate(url)}>
            {(browserPages[url]?.title ?? url).split(' ')[0]}
          </button>
        ))}
      </div>
      <div className="laptop-browser-page">
        <h4>{page.title}</h4>
        {page.body.map((line, index) => (
          <p key={index}>{line}</p>
        ))}
      </div>
    </div>
  );
}

// ---------- Mail ----------

export type MailMessage = { id: string; from: string; subject: string; body: string; read: boolean; folder: 'inbox' | 'sent' };
type MailData = { messages: MailMessage[] };

function seedMail(name: string): MailData {
  return {
    messages: [
      { id: 'm1', from: 'landlady@rumah.example', subject: 'Rent due Friday', body: `Hi ${name},\n\nJust a reminder that rent is due Friday. Drop it at the stall or transfer like last time.\n\n\u2014 Bu RT`, read: false, folder: 'inbox' },
      { id: 'm2', from: 'transit@city.example', subject: 'Night bus N4 detour', body: 'Heads up: the N4 night bus detours around the harbor road all week. Plan accordingly.', read: false, folder: 'inbox' },
    ],
  };
}

export function MailApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<MailData>(ctx, 'mail', () => seedMail(ctx.characterName));
  const [openId, setOpenId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const inbox = data.messages.filter((message) => message.folder === 'inbox');
  const sent = data.messages.filter((message) => message.folder === 'sent');
  const open = data.messages.find((message) => message.id === openId) ?? null;
  const markRead = (id: string) => {
    setData({ messages: data.messages.map((message) => (message.id === id ? { ...message, read: true } : message)) });
  };
  return (
    <div className="laptop-app laptop-mail">
      <div className="laptop-mail-list">
        <button type="button" className="laptop-primary" onClick={() => { setComposing(true); setOpenId(null); }}>
          Compose
        </button>
        <h5>Inbox ({inbox.filter((message) => !message.read).length} unread)</h5>
        {inbox.map((message) => (
          <button
            key={message.id}
            type="button"
            className={`laptop-mail-row${message.read ? '' : ' unread'}`}
            onClick={() => { setOpenId(message.id); setComposing(false); markRead(message.id); }}
          >
            <span className="laptop-mail-from">{message.from}</span>
            <span className="laptop-mail-subject">{message.subject}</span>
          </button>
        ))}
        <h5>Sent</h5>
        {sent.map((message) => (
          <button
            key={message.id}
            type="button"
            className="laptop-mail-row"
            onClick={() => { setOpenId(message.id); setComposing(false); }}
          >
            <span className="laptop-mail-from">To: {message.from}</span>
            <span className="laptop-mail-subject">{message.subject}</span>
          </button>
        ))}
      </div>
      <div className="laptop-mail-read">
        {composing ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!to.trim() || !body.trim()) return;
              const message: MailMessage = {
                id: `m-${Date.now().toString(36)}`,
                from: to.trim(),
                subject: subject.trim() || '(no subject)',
                body: body.trim(),
                read: true,
                folder: 'sent',
              };
              setData({ messages: [...data.messages, message] });
              setComposing(false);
              setTo('');
              setSubject('');
              setBody('');
              setOpenId(message.id);
            }}
          >
            <input value={to} onChange={(event) => setTo(event.target.value)} placeholder="To" aria-label="To" />
            <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Subject" aria-label="Subject" />
            <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write a message\u2026" rows={8} aria-label="Body" />
            <div className="laptop-row">
              <button type="submit" className="laptop-primary">Send</button>
              <button type="button" onClick={() => setComposing(false)}>Discard</button>
            </div>
          </form>
        ) : open ? (
          <>
            <h4>{open.subject}</h4>
            <p className="laptop-muted">From: {open.from}</p>
            <p className="laptop-pre">{open.body}</p>
          </>
        ) : (
          <p className="laptop-muted">Select a message to read it.</p>
        )}
      </div>
    </div>
  );
}

// ---------- Calendar ----------

export type CalEvent = { id: string; date: string; title: string };
type CalendarData = { events: CalEvent[] };

function seedCalendar(): CalendarData {
  return {
    events: [
      { id: 'c1', date: new Date().toISOString().slice(0, 10), title: 'Night market \u2014 stall 27 screen repair' },
    ],
  };
}

export function CalendarApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<CalendarData>(ctx, 'calendar', seedCalendar);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const sorted = [...data.events].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div className="laptop-app">
      <form
        className="laptop-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim() || !date) return;
          setData({ events: [...data.events, { id: `c-${Date.now().toString(36)}`, date, title: title.trim() }] });
          setTitle('');
        }}
      >
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="Date" />
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="New event\u2026" aria-label="Event title" />
        <button type="submit" className="laptop-primary">Add</button>
      </form>
      <ul className="laptop-list">
        {sorted.map((item) => (
          <li key={item.id}>
            <span className="laptop-muted">{item.date}</span> \u2014 {item.title}
            <button
              type="button"
              className="laptop-danger"
              onClick={() => setData({ events: data.events.filter((entry) => entry.id !== item.id) })}
              aria-label={`Delete ${item.title}`}
            >
              {'\u00D7'}
            </button>
          </li>
        ))}
        {sorted.length === 0 && <li className="laptop-muted">No events yet.</li>}
      </ul>
    </div>
  );
}

// ---------- Documents ----------

export type DocFile = { id: string; title: string; body: string; updatedAt: string };
type DocsData = { files: DocFile[] };

function seedDocs(): DocsData {
  return {
    files: [{ id: 'd1', title: 'Shopping list.txt', body: 'Rice\nEggs\nPhone credit\nUmbrella', updatedAt: new Date().toISOString() }],
  };
}

export function DocsApp({ ctx }: { ctx: LaptopContext }) {
  const [data, setData] = useLaptopAppData<DocsData>(ctx, 'docs', seedDocs);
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
            const file: DocFile = { id: `d-${Date.now().toString(36)}`, title: title.trim(), body: '', updatedAt: new Date().toISOString() };
            setData({ files: [...data.files, file] });
            setOpenId(file.id);
            setTitle('');
          }}
        >
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="New document\u2026" aria-label="Document title" />
          <button type="submit" className="laptop-primary">+</button>
        </form>
        {data.files.map((file) => (
          <button
            key={file.id}
            type="button"
            className={`laptop-mail-row${file.id === openId ? ' active' : ''}`}
            onClick={() => setOpenId(file.id)}
          >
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
                onClick={() => {
                  setData({ files: data.files.filter((file) => file.id !== open.id) });
                  setOpenId(null);
                }}
              >
                Delete
              </button>
            </div>
            <textarea
              value={open.body}
              rows={14}
              aria-label="Document body"
              onChange={(event) => {
                const body = event.target.value;
                setData({
                  files: data.files.map((file) =>
                    file.id === open.id ? { ...file, body, updatedAt: new Date().toISOString() } : file,
                  ),
                });
              }}
            />
            <p className="laptop-muted">Saved automatically \u00B7 {open.updatedAt.slice(0, 16).replace('T', ' ')}</p>
          </>
        ) : (
          <p className="laptop-muted">Select a document to edit it.</p>
        )}
      </div>
    </div>
  );
}

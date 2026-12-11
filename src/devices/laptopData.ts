/**
 * Laptop app data kept in CharacterDevices.laptopApps, plus the pieces that tie it
 * to the story: a prompt summary, story-delivered content tagged with its turn so
 * undo/regenerate removes it, and the "set up from story" starter content.
 */

export type MailMessage = { id: string; from: string; subject: string; body: string; read: boolean; folder: 'inbox' | 'sent'; turnId?: string };
export type MailData = { messages: MailMessage[] };
export type DocFile = { id: string; title: string; body: string; updatedAt: string; turnId?: string };
export type DocsData = { files: DocFile[] };
export type LaptopNote = { id: string; title: string; body: string };
export type NotesData = { notes: LaptopNote[] };
type CalEvent = { id: string; date: string; title: string };
export type CalendarData = { events: CalEvent[] };
/** `html` is a whole model-written page; saves from before it have only `body` and `links`. */
export type BrowserPage = { title: string; body: string[]; links?: string[]; html?: string };
export type BrowserData = { page: string; history: string[]; bookmarks: { url: string; title: string }[]; pages: Record<string, BrowserPage> };

export type ForumPost = { id: string; author: string; body: string; at: string; turnId?: string };
type ForumThread = { id: string; board: string; title: string; posts: ForumPost[]; turnId?: string };
export type DmMessage = { id: string; from: string; body: string; at: string; turnId?: string };
type DmThread = { contact: string; messages: DmMessage[] };
export type WalletTx = { id: string; kind: 'in' | 'out'; amount: number; memo: string; at: string; to?: string; turnId?: string };
type ArchiveDoc = { id: string; title: string; body: string; vault?: boolean; turnId?: string };
export type NightshiftData = {
  entered: boolean;
  threads: ForumThread[];
  dms: DmThread[];
  wallet: { balance: number; tx: WalletTx[] };
  unlockedRooms: string[];
  archivedReads: string[];
  archive: ArchiveDoc[];
};

export const emptyMail = (): MailData => ({ messages: [] });
export const emptyDocs = (): DocsData => ({ files: [] });
export const emptyNotes = (): NotesData => ({ notes: [] });
export const emptyCalendar = (): CalendarData => ({ events: [] });
export const emptyBrowser = (): BrowserData => ({ page: '', history: [], bookmarks: [], pages: {} });
export const emptyNightshift = (): NightshiftData => ({
  entered: false,
  threads: [],
  dms: [],
  wallet: { balance: 0, tx: [] },
  unlockedRooms: ['lobby'],
  archivedReads: [],
  archive: [],
});

const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Read one app's slice, filling anything missing (old saves, partial data) from its empty shape. */
export function laptopSlice<T extends object>(apps: Record<string, unknown>, app: string, empty: () => T): T {
  return { ...empty(), ...record(apps[app]) } as T;
}

export function localDateKey(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function laptopId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffff).toString(36)}`;
}

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** Short prompt lines describing what is on the laptop, so the narrator knows. */
export function formatLaptopAppsForPrompt(apps: Record<string, unknown>, nightshiftUnlocked: boolean): string[] {
  const lines: string[] = [];
  const mail = laptopSlice(apps, 'mail', emptyMail).messages;
  const inbox = mail.filter((message) => message.folder === 'inbox').slice(-3);
  const sent = mail.filter((message) => message.folder === 'sent').slice(-2);
  if (inbox.length) lines.push(`  - Laptop mail received: ${inbox.map((m) => `from ${m.from} "${clip(m.subject, 50)}": ${clip(m.body, 90)}${m.read ? '' : ' (unread)'}`).join(' | ')}`);
  if (sent.length) lines.push(`  - Laptop mail sent: ${sent.map((m) => `to ${m.from} "${clip(m.subject, 50)}": ${clip(m.body, 90)}`).join(' | ')}`);
  const docs = laptopSlice(apps, 'docs', emptyDocs).files.slice(-4);
  if (docs.length) lines.push(`  - Laptop documents: ${docs.map((doc) => `"${clip(doc.title, 40)}"${doc.body.trim() ? ` (${clip(doc.body, 70)})` : ''}`).join(', ')}`);
  const notes = laptopSlice(apps, 'notes', emptyNotes).notes.slice(-3);
  if (notes.length) lines.push(`  - Laptop notes: ${notes.map((note) => `"${clip(note.title || 'Untitled', 30)}": ${clip(note.body, 70)}`).join(' | ')}`);
  const today = localDateKey();
  const plans = laptopSlice(apps, 'calendar', emptyCalendar).events.filter((event) => event.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  if (plans.length) lines.push(`  - Laptop calendar: ${plans.map((event) => `${event.date} ${clip(event.title, 50)}`).join('; ')}`);
  if (nightshiftUnlocked) {
    const ns = laptopSlice(apps, 'nightshift', emptyNightshift);
    const dms = ns.dms.flatMap((thread) => thread.messages.slice(-1).map((message) => `@${thread.contact}: ${message.from === 'you' ? 'you said' : 'they said'} "${clip(message.body, 70)}"`));
    lines.push(`  - Nightshift ghost wallet: ${ns.wallet.balance} GHOST${ns.unlockedRooms.includes('vault') ? '; Vault room open' : ''}${dms.length ? `; latest NullSignal DMs: ${dms.slice(-3).join(' | ')}` : ''}`);
  }
  return lines;
}

/** Remove everything a story turn delivered to the laptop (undo / regenerate). */
export function stripLaptopTurn(apps: Record<string, unknown>, turnId: string): Record<string, unknown> {
  const keep = <T extends { turnId?: string }>(items: T[]) => items.filter((item) => item.turnId !== turnId);
  const next = { ...apps };
  if (apps.mail) {
    const mail = laptopSlice(apps, 'mail', emptyMail);
    next.mail = { ...mail, messages: keep(mail.messages) };
  }
  if (apps.docs) {
    const docs = laptopSlice(apps, 'docs', emptyDocs);
    next.docs = { ...docs, files: keep(docs.files) };
  }
  if (apps.nightshift) {
    const ns = laptopSlice(apps, 'nightshift', emptyNightshift);
    const undone = ns.wallet.tx.filter((tx) => tx.turnId === turnId);
    const balance = undone.reduce((sum, tx) => sum + (tx.kind === 'in' ? -tx.amount : tx.amount), ns.wallet.balance);
    next.nightshift = {
      ...ns,
      threads: keep(ns.threads).map((thread) => ({ ...thread, posts: keep(thread.posts) })),
      dms: ns.dms.map((thread) => ({ ...thread, messages: keep(thread.messages) })).filter((thread) => thread.messages.length > 0),
      wallet: { balance: Math.max(0, balance), tx: keep(ns.wallet.tx) },
      archive: keep(ns.archive),
    };
  }
  return next;
}

export type LaptopStoryEvent =
  | { type: 'laptop-mail'; from: string; subject: string; body: string }
  | { type: 'laptop-file'; title: string; body: string }
  | { type: 'nightshift-dm'; from: string; body: string }
  | { type: 'nightshift-post'; board: string; title: string; body: string; author: string }
  | { type: 'nightshift-archive'; title: string; body: string; vault: boolean }
  | { type: 'ghost-coin'; amount: number; memo: string };

/** Apply one story-delivered laptop event; returns the apps unchanged when it is unusable. */
export function applyLaptopStoryEvent(apps: Record<string, unknown>, event: LaptopStoryEvent, turnId: string): Record<string, unknown> {
  const at = new Date().toISOString();
  const tag = turnId ? { turnId } : {};
  switch (event.type) {
    case 'laptop-mail': {
      if (!event.body.trim()) return apps;
      const mail = laptopSlice(apps, 'mail', emptyMail);
      const message: MailMessage = { id: laptopId('m'), from: event.from.trim() || 'unknown', subject: event.subject.trim() || '(no subject)', body: event.body.trim(), read: false, folder: 'inbox', ...tag };
      return { ...apps, mail: { ...mail, messages: [...mail.messages, message] } };
    }
    case 'laptop-file': {
      if (!event.title.trim()) return apps;
      const docs = laptopSlice(apps, 'docs', emptyDocs);
      return { ...apps, docs: { ...docs, files: [...docs.files, { id: laptopId('d'), title: event.title.trim(), body: event.body, updatedAt: at, ...tag }] } };
    }
    case 'nightshift-dm': {
      const contact = event.from.replace(/^@/, '').trim();
      if (!contact || !event.body.trim()) return apps;
      const ns = laptopSlice(apps, 'nightshift', emptyNightshift);
      const message: DmMessage = { id: laptopId('dm'), from: contact, body: event.body.trim(), at, ...tag };
      const exists = ns.dms.some((thread) => thread.contact === contact);
      const dms = exists
        ? ns.dms.map((thread) => (thread.contact === contact ? { ...thread, messages: [...thread.messages, message] } : thread))
        : [...ns.dms, { contact, messages: [message] }];
      return { ...apps, nightshift: { ...ns, dms } };
    }
    case 'nightshift-post': {
      if (!event.title.trim() || !event.body.trim()) return apps;
      const ns = laptopSlice(apps, 'nightshift', emptyNightshift);
      const post: ForumPost = { id: laptopId('p'), author: event.author.trim() || 'anon', body: event.body.trim(), at, ...tag };
      const existing = ns.threads.find((thread) => thread.title.toLowerCase() === event.title.trim().toLowerCase());
      const threads = existing
        ? ns.threads.map((thread) => (thread === existing ? { ...thread, posts: [...thread.posts, post] } : thread))
        : [...ns.threads, { id: laptopId('t'), board: event.board.trim() || 'general', title: event.title.trim(), posts: [post], ...tag }];
      return { ...apps, nightshift: { ...ns, threads } };
    }
    case 'nightshift-archive': {
      if (!event.title.trim()) return apps;
      const ns = laptopSlice(apps, 'nightshift', emptyNightshift);
      return { ...apps, nightshift: { ...ns, archive: [...ns.archive, { id: laptopId('a'), title: event.title.trim(), body: event.body, vault: event.vault, ...tag }] } };
    }
    case 'ghost-coin': {
      const amount = Math.round(event.amount);
      if (!Number.isFinite(amount) || amount === 0) return apps;
      const ns = laptopSlice(apps, 'nightshift', emptyNightshift);
      const out = amount < 0;
      const value = Math.min(Math.abs(amount), out ? ns.wallet.balance : Infinity);
      if (value <= 0) return apps;
      const tx: WalletTx = { id: laptopId('w'), kind: out ? 'out' : 'in', amount: value, memo: event.memo.trim() || (out ? 'Payment' : 'Received'), at, ...tag };
      return { ...apps, nightshift: { ...ns, wallet: { balance: ns.wallet.balance + (out ? -value : value), tx: [...ns.wallet.tx, tx] } } };
    }
  }
}

/** Parse the first JSON object in a model reply, or null. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export function buildLaptopSetupPrompt(characterName: string, characterInfo: string, nightshift: boolean): string {
  return `Create believable starter content for the personal laptop of "${characterName}", a roleplay character. It must fit the character and their world.

Character:
${characterInfo || '(no details)'}

Return ONLY JSON:
{
  "mail": [{"from": "sender name or address", "subject": "...", "body": "..."}],
  "docs": [{"title": "file name", "body": "contents"}],
  "notes": [{"title": "...", "body": "..."}],
  "bookmarks": [{"url": "short address like news.local", "title": "..."}]${nightshift ? `,
  "nightshift": {
    "threads": [{"board": "board-name", "title": "...", "author": "handle", "body": "first post"}],
    "contacts": [{"handle": "...", "message": "their last message to the character"}],
    "archive": [{"title": "...", "body": "...", "vault": false}],
    "balance": 0
  }` : ''}
}
Use 2-3 mails, 1-2 docs, 1-2 notes and 3-4 bookmarks.${nightshift ? ' Nightshift is a hidden underground network inside the story: 2 threads, 2 contacts, 2 archive documents (one with "vault": true, the secret one), and a small ghost-coin balance.' : ''} Keep each body under 400 characters. No real people or real websites.`;
}

/** Turn the setup reply into laptop app data. Existing user content is kept; starter content is added. */
export function applyLaptopSetup(apps: Record<string, unknown>, raw: Record<string, unknown>): Record<string, unknown> {
  const at = new Date().toISOString();
  const mail = laptopSlice(apps, 'mail', emptyMail);
  const docs = laptopSlice(apps, 'docs', emptyDocs);
  const notes = laptopSlice(apps, 'notes', emptyNotes);
  const browser = laptopSlice(apps, 'browser', emptyBrowser);
  const next: Record<string, unknown> = {
    ...apps,
    mail: { messages: [...mail.messages, ...list<Record<string, unknown>>(raw.mail).filter((m) => str(m.body)).map((m): MailMessage => ({ id: laptopId('m'), from: str(m.from) || 'unknown', subject: str(m.subject) || '(no subject)', body: str(m.body), read: false, folder: 'inbox' }))] },
    docs: { files: [...docs.files, ...list<Record<string, unknown>>(raw.docs).filter((d) => str(d.title)).map((d): DocFile => ({ id: laptopId('d'), title: str(d.title), body: str(d.body), updatedAt: at }))] },
    notes: { notes: [...notes.notes, ...list<Record<string, unknown>>(raw.notes).filter((n) => str(n.body) || str(n.title)).map((n): LaptopNote => ({ id: laptopId('n'), title: str(n.title) || 'Untitled', body: str(n.body) }))] },
    browser: { ...browser, bookmarks: [...browser.bookmarks, ...list<Record<string, unknown>>(raw.bookmarks).filter((b) => str(b.url)).map((b) => ({ url: str(b.url), title: str(b.title) || str(b.url) }))] },
  };
  const rawNs = record(raw.nightshift);
  if (Object.keys(rawNs).length > 0) {
    const ns = laptopSlice(apps, 'nightshift', emptyNightshift);
    const balance = typeof rawNs.balance === 'number' && rawNs.balance > 0 ? Math.round(rawNs.balance) : 0;
    next.nightshift = {
      ...ns,
      threads: [...ns.threads, ...list<Record<string, unknown>>(rawNs.threads).filter((t) => str(t.title)).map((t): ForumThread => ({ id: laptopId('t'), board: str(t.board) || 'general', title: str(t.title), posts: [{ id: laptopId('p'), author: str(t.author) || 'anon', body: str(t.body), at }] }))],
      dms: [...ns.dms, ...list<Record<string, unknown>>(rawNs.contacts).filter((c) => str(c.handle)).map((c): DmThread => ({ contact: str(c.handle).replace(/^@/, ''), messages: str(c.message) ? [{ id: laptopId('dm'), from: str(c.handle).replace(/^@/, ''), body: str(c.message), at }] : [] }))],
      archive: [...ns.archive, ...list<Record<string, unknown>>(rawNs.archive).filter((a) => str(a.title)).map((a): ArchiveDoc => ({ id: laptopId('a'), title: str(a.title), body: str(a.body), vault: a.vault === true }))],
      wallet: balance && ns.wallet.tx.length === 0 ? { balance, tx: [{ id: laptopId('w'), kind: 'in', amount: balance, memo: 'Opening balance', at }] } : ns.wallet,
    };
  }
  return next;
}

/** The HTML document in a model reply, or null when the reply has none. */
export function parseBrowserPage(reply: string, url: string): BrowserPage | null {
  const start = reply.search(/<!doctype|<html|<head|<style|<body|<(?:main|div|header|h1)\b/i);
  if (start < 0) return null;
  const end = reply.toLowerCase().lastIndexOf('</html>');
  const html = (end > start ? reply.slice(start, end + 7) : reply.slice(start).replace(/\n```\s*$/, '')).slice(0, 200_000);
  const title = /<title[^>]*>([^<]+)/i.exec(html)?.[1]?.trim();
  return { title: title || url, body: [], html };
}

/** Saves stay small: only pages still reachable through the history or a bookmark are kept. */
export function withBrowserPage(data: BrowserData, url: string, page: BrowserPage): BrowserData {
  const history = data.page === url ? data.history : [...data.history, url].slice(-20);
  const keep = new Set([url, ...history, ...data.bookmarks.map((mark) => mark.url)]);
  const pages = Object.fromEntries(Object.entries({ ...data.pages, [url]: page }).filter(([key]) => keep.has(key)));
  return { ...data, page: url, history, pages };
}

/** The address a link on a page points to, in the browser's own short form. */
export function browserLinkAddress(href: string, page: string): string | null {
  try {
    const target = new URL(href, `https://${page}`);
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return null;
    return browserAddress(target.host + target.pathname + target.search);
  } catch {
    return null;
  }
}

export function browserAddress(raw: string): string {
  return raw.trim().replace(/^https?:\/\//, '').replace(/\/$/, '');
}

export const browserLinkMessage = 'rpgraph-laptop-browser-link';

/**
 * A model-written page for a sandboxed frame. It can run its own scripts, but the frame has no
 * access to the app, and this policy leaves it no network. Links are handed to the laptop browser.
 */
export function browserPageDocument(html: string): string {
  const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'";
  const links = `(() => {
  const open = (href) => parent.postMessage({ type: '${browserLinkMessage}', href }, '*');
  addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[href]');
    const href = link && link.getAttribute('href').trim();
    if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return;
    if (!event.defaultPrevented) open(href);
    event.preventDefault();
  });
  addEventListener('submit', (event) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    const query = new URLSearchParams([...new FormData(event.target)].filter(([, value]) => typeof value === 'string'));
    open((event.target.getAttribute('action') || '').split('?')[0] + '?' + query);
  });
})();`;
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><meta charset="utf-8"><script>${links}</script>${html.replace(/<!doctype[^>]*>/i, '')}`;
}

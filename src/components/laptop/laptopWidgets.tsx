import { useEffect, useRef, useState } from 'react';
import { formatRpDateTimeParts } from '../../workflow/textHelpers';
import { localDateTime, type LaptopContext } from './laptopFramework';

/**
 * A text field that saves after a short pause and when it loses focus, instead of
 * rewriting the whole inventory on every keystroke. Give it a `key` per document.
 */
export function DraftField({ value, onCommit, multiline, ...rest }: {
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  rows?: number;
  placeholder?: string;
  'aria-label': string;
}) {
  const [draft, setDraft] = useState(value);
  const pending = useRef<{ draft: string; commit: (value: string) => void; dirty: boolean }>({ draft: value, commit: onCommit, dirty: false });
  useEffect(() => {
    pending.current.commit = onCommit;
  });
  const flush = () => {
    if (pending.current.dirty) {
      pending.current.dirty = false;
      pending.current.commit(pending.current.draft);
    }
  };
  useEffect(() => {
    if (!pending.current.dirty) return;
    const timer = window.setTimeout(flush, 700);
    return () => window.clearTimeout(timer);
  }, [draft]);
  // Save what was typed when the document closes.
  useEffect(() => flush, []);
  const change = (next: string) => {
    pending.current.draft = next;
    pending.current.dirty = true;
    setDraft(next);
  };
  return multiline
    ? <textarea value={draft} onChange={(event) => change(event.target.value)} onBlur={flush} {...rest} />
    : <input value={draft} onChange={(event) => change(event.target.value)} onBlur={flush} {...rest} />;
}

/** Top-bar clock: RP time when tracked, otherwise the real clock (refreshed). */
export function LaptopClock({ ctx }: { ctx: LaptopContext }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (ctx.rpDateTime) return;
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, [ctx.rpDateTime]);
  const parts = formatRpDateTimeParts(ctx.rpDateTime ?? localDateTime(now), ctx.rpDateTimeFormat, ctx.rpWeekdayLanguage);
  return <span>{parts ? `${parts.date} ${parts.time}` : '--:--'}</span>;
}

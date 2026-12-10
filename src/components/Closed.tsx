// Closed things at the bottom of a tab, kept for good (the helper's closed.jsonl), with who closed it and why. Nothing
// closed ever just vanishes: today's stay in the list struck through; yesterday and older are in the folded Closed section.
import { useMemo, useState } from 'react';
import { CaretRight, CheckCircle } from '@phosphor-icons/react';
import { Linked, Logo } from '@/components/bits';
import { helper, hm, type Source } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { useHomi, type Closed } from '@/store';

const BY: Record<Closed['by'], string> = { you: 'You', homi: 'Homi', briefing: 'Briefing', meeting: 'Meeting notes' };
const day = (at: string) => {
  const d = new Date(at), t = new Date(); t.setHours(0, 0, 0, 0);
  const n = Math.round((t.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
};

// Start of today (local). Closed today stays in the list; the Closed fold holds yesterday and older.
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
function ClosedRow({ e, today }: { e: Closed; today?: boolean }) {
  return (
    <li className={cn('entry', today ? 'py-2' : 'py-2')}>
      <span className="entry-lead">{e.source ? <Logo src={e.source as Source} className="size-4 opacity-60" /> : <CheckCircle className="size-4 text-success" weight="fill" />}</span>
      <div className="entry-body">
        <p className="entry-text text-faint line-through decoration-faint/60">{e.who && e.kind === 'item' ? <span className="font-medium">{e.who}: </span> : null}<Linked text={e.what} /></p>
        <p className="t-meta mt-0.5 text-faint">
          <span className="font-medium text-muted-foreground">Closed by {BY[e.by]}</span>
          {e.how ? <> · <Linked text={e.how.length > 160 ? e.how.slice(0, 160) + '…' : e.how} /></> : null}
        </p>
      </div>
      <span className="entry-meta t-meta num whitespace-nowrap">{today ? hm(new Date(e.at)) : `${day(e.at)} ${hm(new Date(e.at))}`}</span>
    </li>
  );
}

// Closed today shows right in the list (struck through, with who closed it); the folded Closed section below holds
// yesterday by default, and "Show older" reaches back 7 days, then 14, 28…
export function ClosedSection({ sections }: { sections: readonly Closed['section'][] }) {
  const loaded = useHomi((s) => s.closedLog), recap = useHomi((s) => s.M.recap), [open, setOpen] = useState(false);
  const [days, setDays] = useState(1), [older, setOlder] = useState<Closed[] | null>(null), [busy, setBusy] = useState(false);
  const all = older ?? loaded;
  const showOlder = async () => {
    const d = days === 1 ? 7 : days * 2;
    setBusy(true);
    try { const r = await helper<Closed[]>(`/closed?days=${d + 1}`); setOlder(Array.isArray(r) ? r : []); setDays(d); } finally { setBusy(false); }
  };
  // A ticked entry still in the current briefing shows there, struck through, so it is left out here.
  const [today, past] = useMemo(() => {
    const live = new Set(Object.values(recap?.keys || {}).flat()), sod = startOfToday(), from = new Date(Date.parse(sod) - days * 864e5).toISOString();
    const mine = all.filter((e) => sections.includes(e.section) && !(e.key && live.has(e.key)));
    return [mine.filter((e) => e.at >= sod), mine.filter((e) => e.at >= from && e.at < sod)];
  }, [all, recap, sections, days]);
  const span = days === 1 ? 'yesterday' : `last ${days} days`;
  return (
    <>
      {today.length > 0 && <ul className="rows border-t">{today.map((e, i) => <ClosedRow key={e.at + i} e={e} today />)}</ul>}
      <section className="mt-2 border-t pt-1">
        <button className="label flex w-full items-center gap-3 py-2.5 text-left text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="flex w-5 flex-none justify-center"><CaretRight className={cn('size-3 transition-transform', open && 'rotate-90')} weight="bold" /></span>
          Closed<span className="num -ml-1.5 font-normal text-faint">{past.length} · {span}</span>
        </button>
        {open && (
          <ul className="rows">
            {!past.length && <li className="t-small py-2 pl-8 text-muted-foreground">Nothing closed {days === 1 ? 'yesterday' : `in the ${span}`}.</li>}
            {past.map((e, i) => <ClosedRow key={e.at + i} e={e} />)}
            <li className="py-2 pl-8"><button className="t-small link" disabled={busy} onClick={showOlder}>{busy ? 'Loading…' : `Show older (last ${days === 1 ? 7 : days * 2} days)`}</button></li>
          </ul>
        )}
      </section>
    </>
  );
}

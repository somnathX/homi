// Activity log: everything you asked Homi and everything Homi did, with what it answered. Read from the helper's
// ~/.homi/activity.jsonl (never pruned). Opened from the bell ("Activity log") or the status menu.
import { useEffect, useMemo, useState } from 'react';
import { ArrowsClockwise, MagnifyingGlass, User, WarningCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HomiLogo, Linked, Spinner } from '@/components/bits';
import { helper, hm } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { openNotif, setModal, useHomi, type Target } from '@/store';

type Act = { at: string; type: 'you' | 'homi' | 'background'; kind?: string; text: string; asked?: string | null; said?: string | null; note?: string | null; status?: 'ok' | 'warn' | 'error'; to?: Target };
const KINDS = [['all', 'All'], ['you', 'You'], ['homi', 'Homi'], ['background', 'Background']] as const;
const PAGE = 300;

const dayLabel = (d: Date) => {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
};

function Row({ e }: { e: Act }) {
  const [open, setOpen] = useState(false), long = (e.said?.length || 0) > 220;
  const Icon = e.type === 'you' ? <User className="size-4 text-muted-foreground" /> : e.type === 'background' ? <ArrowsClockwise className="size-4 text-faint" /> : <HomiLogo className="size-4" />;
  return (
    <li className="entry">
      <span className="entry-lead">{e.status === 'error' || e.status === 'warn' ? <WarningCircle className={cn('size-4', e.status === 'error' ? 'text-danger-ink' : 'text-warning-ink')} weight="fill" /> : Icon}</span>
      <div className="entry-body">
        <p className={cn('entry-text', e.type === 'background' ? 'text-muted-foreground' : 'text-foreground')}>{e.text}</p>
        {e.asked && <p className="t-small mt-1 text-subtle"><span className="text-muted-foreground">You: </span>{e.asked}</p>}
        {e.said && (
          <p className={cn('t-small mt-1 whitespace-pre-wrap text-subtle', long && !open && 'line-clamp-3')}>
            <span className="text-muted-foreground">{e.status === 'error' ? 'Error: ' : 'Homi: '}</span><Linked text={e.said} />
          </p>
        )}
        {long && <button className="t-meta link" onClick={() => setOpen(!open)}>{open ? 'Less' : 'More'}</button>}
        {e.note && <p className="t-meta mt-1 text-warning-ink">{e.note}</p>}
      </div>
      <span className="entry-meta flex-col items-end gap-1 pt-px">
        <time className="num">{hm(new Date(e.at))}</time>
        {e.to && <button className="t-meta link" onClick={() => { setModal(null); openNotif({ id: `act:${e.at}`, at: e.at, text: e.text, level: 'ok', to: e.to }); }}>Open</button>}
      </span>
    </li>
  );
}

export function ActivityLog() {
  const open = useHomi((s) => s.modal === 'activity'), live = useHomi((s) => s.helper === 'ok');
  const [list, setList] = useState<Act[] | null>(null), [more, setMore] = useState(true), [kind, setKind] = useState<(typeof KINDS)[number][0]>('all'), [q, setQ] = useState('');
  const load = (before?: string) => helper<Act[]>(`/activity?limit=${PAGE}${before ? `&before=${encodeURIComponent(before)}` : ''}`)
    .then((r) => { const a = Array.isArray(r) ? r : []; setList((l) => (before ? [...(l || []), ...a] : a)); setMore(a.length === PAGE); }, () => setList((l) => l || []));
  useEffect(() => { if (open && live) { setList(null); load(); } }, [open, live]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (list || []).filter((e) => (kind === 'all' || e.type === kind) && words.every((w) => `${e.text} ${e.asked || ''} ${e.said || ''} ${e.note || ''}`.toLowerCase().includes(w)));
  }, [list, kind, q]);
  const days = useMemo(() => {
    const out: [string, Act[]][] = [];
    for (const e of shown) { const d = dayLabel(new Date(e.at)); if (out.at(-1)?.[0] === d) out.at(-1)![1].push(e); else out.push([d, [e]]); }
    return out;
  }, [shown]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && setModal(null)}>
      <DialogContent className="flex max-h-[min(820px,calc(100vh-48px))] flex-col gap-0 p-0 sm:max-w-[680px]">
        <DialogHeader className="border-b px-5 pt-5 pb-3">
          <DialogTitle className="t-title">Activity log</DialogTitle>
          <DialogDescription className="t-small text-muted-foreground">Everything you asked Homi and everything it did, with its answers. Kept on this Mac in ~/.homi/activity.jsonl; nothing is ever removed.</DialogDescription>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="flex gap-1" role="tablist" aria-label="Who">
              {KINDS.map(([id, label]) => (
                <button key={id} role="tab" aria-selected={kind === id} onClick={() => setKind(id)}
                  className={cn('t-meta h-7 rounded-md px-2 text-muted-foreground hover:bg-accent hover:text-foreground', kind === id && 'bg-accent font-medium text-foreground')}>{label}</button>
              ))}
            </div>
            <label className="relative ml-auto w-[220px]">
              <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the log" aria-label="Search the log" className="field h-8 py-0 pl-8" />
            </label>
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {!live ? <p className="empty">Connect the helper to see the activity log.</p>
            : list === null ? <p className="working py-6"><Spinner />Loading…</p>
            : !days.length ? <p className="empty">{q || kind !== 'all' ? 'Nothing matches.' : 'Nothing yet.'}</p>
            : days.map(([d, rows]) => (
              <section key={d}>
                <h3 className="label sticky top-0 z-10 bg-background pt-4 pb-1">{d}</h3>
                <ul className="rows">{rows.map((e, i) => <Row key={e.at + i} e={e} />)}</ul>
              </section>
            ))}
          {live && list && more && <div className="pt-3 text-center"><Button variant="outline" size="sm" onClick={() => load(list.at(-1)?.at)}>Show older</Button></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

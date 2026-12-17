// Inbox items (inside the Brief card). Waiting ones are listed under Needs you (WaitingList); the rest form the Updates tab:
// FYI, Watched, then Noise folded, with a source filter. A row opens to: so far / next, actions, draft, explanation.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ArrowSquareOut, ArrowUp, CaretRight, ChatCircle, CheckSquare, Lightbulb, PencilSimpleLine, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Linked, Logo, refsFrom, RsvpButtons, Seg, Spinner, unlinked } from '@/components/bits';
import { MentionInput, MentionText } from '@/components/Mention';
import { cap, hm, linearInfo, SOURCES, SOURCE_NAME, type Cat, type Item, type Kind, type Tone } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { commentItem, dismiss, explain, jobFor, makeTodo, pickSource, reply, rsvp, saveDraft, setDraftText, toggleSection, toggleOpen, uncovered, updates, UPDATES, useHomi } from '@/store';

// Label for the kinds worth seeing at a glance (plain requests and updates need none). Serious ones get a coloured dot.
const KIND: Partial<Record<Kind, [string, string | null]>> = {
  incident: ['Incident', 'bg-destructive'], blocker: ['Blocker', 'bg-destructive'], risk: ['Risk', 'bg-warning'], deadline: ['Deadline', 'bg-warning'],
  decision: ['Decision', null], approval: ['Approval', null], review: ['Review', null], commitment_mine: ['You promised', null], commitment_theirs: ['Promised to you', null],
};
const TONES = [['short', 'Short'], ['friendly', 'Friendly'], ['detailed', 'Detailed']] as const;

// Comments under an inbox item, same as briefing entries and todos: plain comments are kept, @homi asks Homi and the answer lands here.
function ItemThread({ item }: { item: Item }) {
  const job = useHomi((s) => jobFor(s.M, `item:${item.id}`)), M = useHomi((s) => s.M), linear = useMemo(() => linearInfo(M), [M]);
  const asking = job?.kind === 'instruct', [text, setText] = useState('');
  return (
    <div className="thread">
      {(item.comments || []).map((n, k) => (
        <div key={k} className="thread-item">
          <p className="thread-q"><b>You</b><MentionText text={n.q} /> <span className="num text-faint">· {hm(new Date(n.at))}</span></p>
          {n.a && <p className="thread-a"><Linked text={n.a} linear={linear} /></p>}
        </div>
      ))}
      {asking ? (
        <div className="thread-item"><p className="thread-q"><b>You</b><MentionText text={job.q ?? ''} /></p><p className="working mt-1.5"><Spinner />Checking your sources. You can leave this page; the answer will be here.</p></div>
      ) : (
        <form className="thread-input" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { commentItem(item, text.trim()); setText(''); } }}>
          <MentionInput value={text} onChange={setText} label="Comment on this item" placeholder="Add a comment, or @homi to ask Homi" />
          <Button size="icon-sm" type="submit" aria-label="Send" disabled={!text.trim() || !!job}><ArrowUp weight="bold" /></Button>
        </form>
      )}
    </div>
  );
}

export function Detail({ item }: { item: Item }) {
  const d = useHomi((s) => s.drafts[item.id]), ex = useHomi((s) => s.explain[item.id]), busy = useHomi((s) => { const j = jobFor(s.M, `item:${item.id}`); return j?.kind === 'instruct' ? undefined : j?.label; }), rsvpBusy = useHomi((s) => !!jobFor(s.M, `rsvp:${item.id}`));
  const canSave = item.source === 'slack' || item.source === 'gmail', app = item.source === 'gmail' ? 'Gmail' : 'Slack';
  const draftRef = useRef<HTMLTextAreaElement>(null), root = useRef<HTMLDivElement>(null);
  const M = useHomi((s) => s.M), linear = useMemo(() => linearInfo(M), [M]), refs = useMemo(() => refsFrom([item.link]), [item.link]);
  // A new draft takes the focus only if you aren't typing somewhere else (it may land while you are).
  useEffect(() => {
    const a = document.activeElement;
    if (d && !d.saved_to && (!a || a === document.body || root.current?.contains(a))) draftRef.current?.focus();
  }, [d?.tone, !!d]);
  return (
    <div ref={root} className="space-y-3 pb-3 pl-8">
      {/* What to do next leads, in a white panel; how we got here sits under it, quieter. */}
      <section className="rounded-xl bg-background px-4 py-3 shadow-xs ring-1 ring-border/60">
        <p className="t-meta flex items-center gap-1.5 font-medium text-brand-ink"><ArrowRight weight="bold" className="size-3" />Next step</p>
        <p className="t-body mt-1 font-medium text-foreground"><Linked text={item.next} linear={linear} refs={refs} /></p>
        <p className="t-small mt-2.5 border-t pt-2.5 text-muted-foreground"><span className="mr-1.5 font-medium text-subtle">So far</span><Linked text={item.soFar} linear={linear} refs={refs} /></p>
      </section>

      <div className={cn('flex flex-wrap items-center gap-x-1 gap-y-2', busy && 'pointer-events-none opacity-50')}>
        <span className="t-small mr-1.5 flex items-center gap-1.5 text-muted-foreground"><PencilSimpleLine className="size-3.5" />Reply</span>
        <Seg label="Draft a reply" options={TONES} isOn={(t) => d?.tone === t} onPick={(t: Tone) => reply(item, t)} className="bg-background shadow-xs ring-1 ring-border/60" />
        <span className="flex-1" />
        <Button variant="ghost" size="sm" className="text-subtle" onClick={() => explain(item)}><Lightbulb />Explain</Button>
        <Button variant="ghost" size="sm" className="text-subtle" onClick={() => makeTodo(item)}><CheckSquare />Make todo</Button>
        <Button variant="ghost" size="sm" className="text-subtle" onClick={() => dismiss(item)}><X />Dismiss</Button>
        {item.link && <Button variant="ghost" size="sm" asChild className="text-subtle"><a href={item.link} target="_blank" rel="noopener" data-tip={`Open in ${SOURCE_NAME[item.source]}`}><ArrowSquareOut />{SOURCE_NAME[item.source]}</a></Button>}
      </div>
      {item.source === 'calendar' && item.category === 'waiting' && <RsvpButtons busy={rsvpBusy} onPick={(r) => rsvp(item.id, r, 'items')} />}
      {busy && <p role="status" className="working"><Spinner />{busy}</p>}

      {d && (
        <div className="overflow-hidden rounded-xl bg-background shadow-xs ring-1 ring-border/60">
          <p className="t-small border-b bg-muted px-3 py-2 text-muted-foreground">{d.saved_to ? `${cap(d.tone)} draft, saved in ${app}. Send it from there.` : canSave ? `${cap(d.tone)} draft. Edit freely; nothing is sent.` : `${cap(d.tone)} draft. ${SOURCE_NAME[item.source]} has no drafts, so copy it and paste it there.`}</p>
          <textarea ref={draftRef} aria-label="Draft reply" value={d.text} onChange={(e) => setDraftText(item.id, e.target.value)}
            className="t-body block min-h-[120px] w-full resize-y bg-transparent p-3 outline-none" />
          <div className="flex flex-wrap gap-2 border-t px-3 py-2.5">
            {canSave && <Button size="sm" onClick={() => saveDraft(item)} data-tip={canSave ? `Saves a draft in ${app}; you send it from there` : `${SOURCE_NAME[item.source]} has no drafts: copy the reply and paste it there`}>
              {d.saved_to ? 'Save again' : `Save draft to ${app}`}
            </Button>}
            <Button variant={canSave ? 'outline' : 'default'} size="sm" onClick={() => navigator.clipboard?.writeText(d.text).then(() => toast('Copied'))}>Copy</Button>
            <Button variant="ghost" size="sm" onClick={() => reply(item, d.tone, true)}>Regenerate</Button>
          </div>
        </div>
      )}

      {ex && (
        <div>
          <div className="mb-2 flex items-center justify-between"><h3 className="label">Explained</h3><button className="t-small link" onClick={() => explain(item, true)}>Explain again</button></div>
          <dl className="t-body grid grid-cols-[130px_1fr] gap-x-4 gap-y-2">{ex.flatMap(([k, v]) => [<dt key={k} className="text-muted-foreground">{k}</dt>, <dd key={k + 'v'} className="text-subtle"><Linked text={String(v)} linear={linear} refs={refs} /></dd>])}</dl>
        </div>
      )}

      <ItemThread item={item} />
    </div>
  );
}

export function Row({ item, compact }: { item: Item; compact?: boolean }) {
  const open = useHomi((s) => s.open === item.id), sel = useHomi((s) => s.sel === item.id);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (sel) ref.current?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  const kind = item.kind && KIND[item.kind];
  return (
    <li ref={ref} data-row className={cn('scroll-mt-20', sel && !open && 'bg-accent/50', open && !compact && 'entry-open')}>
      <button aria-expanded={open} onClick={() => toggleOpen(item.id)} className="entry w-full text-left">
        <span className="entry-lead"><Logo src={item.source} className="size-[18px]" /></span>
        {compact && !open ? (
          <span className="entry-body flex min-w-0 items-baseline gap-2" data-tip={item.where || undefined}>
            <span className="t-body flex-none font-semibold text-foreground">{item.who}</span>
            {/* Where it happened, named: the channel, DM, email subject or doc. */}
            {item.where && item.where.split(' / ')[0] !== item.who && <span className="t-small max-w-[35%] flex-none truncate text-muted-foreground" data-tip={item.where}>{item.where.split(' / ')[0]}</span>}
            <span className="entry-text min-w-0 truncate">{kind && <span className="mr-1.5 text-muted-foreground">{kind[0]} ·</span>}{unlinked(item.need)}</span>
          </span>
        ) : <span className="entry-body">
          <span className="entry-title">
            <span className="whitespace-nowrap">{item.who}</span>
            <span className="entry-meta flex-1 truncate">{item.where}</span>
          </span>
          <span className={cn('entry-text mt-0.5 block', !open && 'truncate')}>
            {kind && <span className="mr-2 text-muted-foreground">{kind[1] && <span className={cn('dot mr-1.5 translate-y-[-2px]', kind[1])} />}{kind[0]}</span>}
            {unlinked(item.need)}
          </span>
        </span>}
        <span className="entry-meta gap-3 pt-px whitespace-nowrap">
          {!!item.comments?.length && <span className="flex items-center gap-1" aria-label={`${item.comments.length} comments`}><ChatCircle weight="fill" className="size-3.5" />{item.comments.length}</span>}
          {/* Urgent and the deadline sit together in this right-hand column, so every row lines them up in the same place. */}
          {(item.urgent || item.due) && <span className={cn('flex items-center gap-1.5', item.urgent && 'font-medium text-danger-ink')}>{item.urgent && <span className="dot bg-destructive" />}{[item.urgent && 'Urgent', item.due].filter(Boolean).join(' · ')}</span>}
          <span className="w-7 text-right">{item.age}</span>
          {!compact && !open && <span className="font-medium text-subtle">{item.source === 'calendar' && item.category === 'waiting' ? 'RSVP' : 'Reply'}</span>}
          <CaretRight className={cn('size-3.5 text-faint transition-transform', open && 'rotate-90')} weight="bold" />
        </span>
      </button>
      {/* Updates are for skimming: opened, they show the whole line and a few quiet links, not the raised card with So far / Next and drafting. */}
      {open && (compact ? (
        <div className="-mt-1 flex flex-wrap items-center gap-1 pb-2 pl-7">
          {item.link && <Button variant="ghost" size="sm" asChild className="text-subtle"><a href={item.link} target="_blank" rel="noopener">Open in {SOURCE_NAME[item.source]}</a></Button>}
          <Button variant="ghost" size="sm" className="text-subtle" onClick={() => makeTodo(item)}>Make todo</Button>
          <Button variant="ghost" size="sm" className="text-subtle" onClick={() => dismiss(item)}>Dismiss</Button>
        </div>
      ) : <Detail item={item} />)}
    </li>
  );
}

// Waiting items the briefing doesn't already cover, at the end of Needs you (all of them when there's no briefing yet).
export function WaitingList({ title, joined }: { title?: string; joined?: boolean }) {
  const M = useHomi((s) => s.M), items = useMemo(() => uncovered(M), [M]);
  if (!items.length) return null;
  return (
    <section className={cn(title && 'border-t pt-3', joined && 'border-t')}>
      {title && <h3 className="label mb-1 pl-8">{title}</h3>}
      <ul className="rows">{items.map((it) => <Row key={it.id} item={it} />)}</ul>
    </section>
  );
}

// Source filter for Updates, at the right end of the Brief's tab row: one logo per source that has an update.
export function SourceFilter({ className }: { className?: string }) {
  const items = useHomi((s) => s.M.items), on = useHomi((s) => s.source);
  return (
    <div className={cn('ml-auto flex items-center gap-0.5 pb-1', className)} role="group" aria-label="Filter by source">
      {SOURCES.map((src) => {
        const n = items.filter((i) => i.category !== 'waiting' && i.source === src).length;
        if (!n && on !== src) return null;
        return (
          <button key={src} onClick={() => pickSource(src)} aria-pressed={on === src} data-tip={on === src ? `Showing ${SOURCE_NAME[src]} only. Click to show all` : `Show only ${SOURCE_NAME[src]} (${n})`}
            className={cn('t-meta num flex h-7 items-center gap-1.5 rounded-md px-1.5 text-muted-foreground hover:bg-accent', on === src && 'bg-accent text-foreground', on && on !== src && 'opacity-40')}>
            <Logo src={src} className="size-3.5" />{n}
          </button>
        );
      })}
    </div>
  );
}

// A section that folds under its label; folded state is remembered per category.
export function Fold({ id, label, n, children }: { id: Cat; label: string; n: number; children: ReactNode }) {
  const open = !useHomi((s) => s.closed.includes(id));
  return (
    <section className="mt-3 first:mt-0">
      <button className="label flex w-full items-center gap-3 py-2 text-left text-muted-foreground hover:text-foreground" onClick={() => toggleSection(id)} aria-expanded={open}>
        <span className="flex w-5 flex-none justify-center"><CaretRight className={cn('size-3 transition-transform', open && 'rotate-90')} weight="bold" /></span>
        {label}<span className="num -ml-1.5 font-normal text-faint">{n}</span>
      </button>
      {open && children}
    </section>
  );
}

// Updates: FYI, Watched, Noise. Sections are set apart by space, not lines; each folds (Noise starts folded).
// Rows are one line here (who, then what), since these are for skimming; where it happened is on hover and in the opened row.
export function Updates() {
  const s = useHomi(), shown = UPDATES.map((u) => [u, updates(s, u.id)] as const).filter(([, l]) => l.length);
  return (
    <div className="pt-1">
      {shown.map(([u, list]) => {
        return <Fold key={u.id} id={u.id} label={u.label} n={list.length}><ul className="rows">{list.map((it) => <Row key={it.id} item={it} compact />)}</ul></Fold>;
      })}
      {!shown.length && <p className="empty">{s.source ? `No updates from ${SOURCE_NAME[s.source]}.` : 'No updates.'}</p>}
    </div>
  );
}

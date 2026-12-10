// Card "Plan": quick add, then sections (Today with the suggestions folded in one line · This week · Later · Waiting on others ·
// Done) as plain rows that say who added each todo; plus the Matrix view. Drag a todo onto a section to move it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLineLeft, ArrowLineRight, ArrowUp, CaretRight, ChatCircle, CheckCircle, Plus, PushPin, User, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { HomiLogo, IconBtn, Linked, Logo, refsFrom, Seg, Spinner, unlinked as plainText } from '@/components/bits';
import { MentionInput, MentionText } from '@/components/Mention';
import { NotesBody, notesCount } from '@/components/Notes';
import { DayBody } from '@/components/Schedule';
import { cap, helper, hm, linearInfo, SOURCE_NAME, type Followup, type Source, type Todo } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { addToPlan, askId, inPlan, recapDone, setTarget, tidyTodos, addTodo, closeTodo, commentTodo, jobFor, dismissFollowup, keepTodo, removeTodo, rescore, setDone, setSideTab, setView, toggleFold, toggleTop, useHomi, type Closed, type SideTab } from '@/store';

// Links in todo text: [label](url), plus bare MR numbers and Linear ids whose URL Homi has seen.
function useLinks() {
  const M = useHomi((s) => s.M);
  return useMemo(() => ({ linear: linearInfo(M), refs: refsFrom([...M.items.map((i) => i.link), ...(M.recap?.waiting_on_you.map((w) => w.link) ?? [])]) }), [M]);
}
// Comments under a todo (same thread styles as the briefing). Plain comments are saved; @homi asks Homi in the background.
function TodoThread({ t, links, close }: { t: Todo; links: ReturnType<typeof useLinks>; close: () => void }) {
  const job = useHomi((s) => jobFor(s.M, `todo:${t.id}`)) as { q?: string } | null;
  const [text, setText] = useState('');
  return (
    <div className="thread">
      {(t.comments || []).map((n, k) => (
        <div key={k} className="thread-item">
          <p className="thread-q"><b>You</b><MentionText text={n.q} /> <span className="num text-faint">· {hm(new Date(n.at))}</span></p>
          {n.a && <p className="thread-a"><Linked text={n.a} linear={links.linear} refs={links.refs} /></p>}
        </div>
      ))}
      {job ? (
        <div className="thread-item"><p className="thread-q"><b>You</b><MentionText text={job.q ?? ''} /></p><p className="working mt-1.5"><Spinner />Checking your sources. You can leave this page; the answer will be here.</p></div>
      ) : (
        <form className="thread-input" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { commentTodo(t, text.trim()); setText(''); } }}>
          <MentionInput autoFocus value={text} onChange={setText} onKeyDown={(e) => e.key === 'Escape' && close()} label="Comment on this todo" placeholder="Comment, or @homi" />
          <Button size="icon-sm" type="submit" aria-label="Send" disabled={!text.trim()}><ArrowUp weight="bold" /></Button>
        </form>
      )}
    </div>
  );
}
// Who added a todo, as one icon at the end of the row (you, the source's logo, or Homi for the briefing).
// The hover label says the rest: "From Slack · Noah Frost", then "Added Wed 14:05".
function Origin({ t }: { t: Todo }) {
  const when = t.created ? new Date(t.created).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const src = t.from && t.from !== 'briefing' ? (t.from as Source) : null;
  // Always the same shape: who or where on the first line, then "Added Wed 14:05" greyed below.
  const who = t.by === 'me' ? 'Added by you' : src ? `From ${SOURCE_NAME[src] || src}${t.fromWho ? ` · ${t.fromWho}` : ''}` : 'Added by Homi, from the briefing';
  const tip = when ? `${who}\nAdded ${when}` : who;
  return (
    <span className="flex size-5 items-center justify-center text-muted-foreground" data-tip={tip} aria-label={tip.replace('\n', ', ')} role="img">
      {t.by === 'me' ? <User className="size-3.5" /> : src ? <Logo src={src} className="size-3.5" /> : <HomiLogo className="size-3.5" />}
    </span>
  );
}
const dueLabel = (t: Todo) => (t.target === 'overdue' ? <span className="tag" data-tone="danger">Overdue</span>
  : t.target === 'today' ? <span className="tag" data-tone="warning">Today</span>
  : t.date ? <span>{new Date(t.date + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</span> : null);

// One todo: tick, the text (two lines, click for the rest), and at the end of the same line: due · comments · who added it
// (an icon; hover for the detail). Pin, comment and delete float in just left of that group on hover, over the text's end.
// In the Today list the "Today" tag is dropped: the heading already says it.
function TodoRow({ t, drag, lane }: { t: Todo; drag?: boolean; lane?: LaneId }) {
  const links = useLinks();
  const [open, setOpen] = useState(false), [full, setFull] = useState(false);
  const n = t.comments?.length ?? 0, busy = useHomi((s) => !!jobFor(s.M, `todo:${t.id}`)), due = !t.done && !(lane === 'today' && t.target === 'today') && dueLabel(t), merged = t.merged?.length ?? 0;
  return (
    <li className={cn('group relative flex gap-3 py-2.5', drag && 'cursor-grab active:cursor-grabbing')}
      draggable={drag} onDragStart={(e) => { e.dataTransfer.setData('text/homi-todo', t.id); e.dataTransfer.effectAllowed = 'move'; }}>
      <span className="flex h-[22px] w-5 flex-none items-center justify-center"><Checkbox checked={!!t.done} aria-label={`Done: ${t.text}`} onCheckedChange={(v) => (v ? closeTodo(t) : setDone(t, false))} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className={cn('entry-text min-w-0 flex-1', t.done ? 'text-faint line-through' : 'text-foreground', !full && 'line-clamp-2')} onClick={(e) => { if (!(e.target as Element).closest('a')) setFull(!full); }}>
            {t.top && !t.done && <PushPin className="mr-1 inline size-3.5 -translate-y-px text-brand" weight="fill" aria-label="Pinned" />}
            <Linked text={t.text} linear={links.linear} refs={links.refs} />
          </p>
          {/* Same line, at the end: due · comments · merged · who added it. Hover actions appear just left of this group. */}
          <div className="t-meta relative flex h-[22px] flex-none items-center gap-1.5 text-muted-foreground">
            {due}
            {n > 0 && <button className="flex h-5 items-center gap-0.5 rounded px-0.5 hover:text-foreground" onClick={() => setOpen(!open)} data-tip={`${n} ${n === 1 ? 'comment' : 'comments'}`}><ChatCircle className="size-3.5" weight="fill" /><span className="num">{n}</span></button>}
            {merged > 0 && <span className="num" data-tip={`Merged in:\n${t.merged!.map((m) => m.text).join('\n')}`}>+{merged}</span>}
            <Origin t={t} />
            <div className={cn('absolute top-1/2 right-full mr-1.5 flex -translate-y-1/2 rounded-md border bg-background shadow-sm transition-opacity', open || busy ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100')}>
              <IconBtn label={n ? `${n} ${n === 1 ? 'comment' : 'comments'}` : 'Comment, or ask @homi'} pressed={open} onClick={() => setOpen(!open)} className="size-7">{busy ? <Spinner /> : <ChatCircle />}</IconBtn>
              {!t.done && <IconBtn label={t.top ? 'Unpin' : 'Pin to the top of Today (up to 3)'} pressed={!!t.top} onClick={() => toggleTop(t)} className="size-7"><PushPin weight={t.top ? 'fill' : 'regular'} /></IconBtn>}
              <IconBtn label="Delete" onClick={() => removeTodo(t)} className="size-7"><X /></IconBtn>
            </div>
          </div>
        </div>
        {t.looksDone && !t.done && <p className="t-meta mt-1 text-muted-foreground"><span className="font-medium text-success-ink">Looks done:</span> <Linked text={t.looksDone} linear={links.linear} refs={links.refs} /> <button className="link ml-1 whitespace-nowrap" onClick={() => closeTodo(t)}>Close it</button></p>}
        {t.stale && !t.done && <p className="t-meta mt-1 text-muted-foreground">Untouched for 3 days. <span className="ml-1 whitespace-nowrap"><button className="link" onClick={() => keepTodo(t)}>Keep</button> · <button className="link" onClick={() => removeTodo(t)}>Drop</button></span></p>}
        {(open || busy) && <TodoThread t={t} links={links} close={() => setOpen(false)} />}
      </div>
    </li>
  );
}

// Follow-ups Homi checks for you: waiting ones show when they'll be checked; unresolved ones are amber.
function FollowRow({ f }: { f: Followup }) {
  const link = useHomi((s) => s.M.items.find((i) => i.id === f.item_id)?.link);
  const when = new Date(f.at), time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const nudge = f.status === 'nudge';
  return (
    <li className="group flex gap-3 py-2.5">
      <span className="entry-lead"><span className={cn('dot', nudge ? 'bg-warning' : 'bg-faint')} /></span>
      <div className="entry-body">
        <p className="entry-text line-clamp-2 text-foreground"><Linked text={f.what} refs={refsFrom([link])} /></p>
        <p className={cn('t-meta mt-0.5', nudge ? 'text-warning-ink' : 'text-muted-foreground')}>
          {nudge ? f.note : `Homi checks ${when.toDateString() === new Date().toDateString() ? 'at ' + time : when.toLocaleDateString([], { weekday: 'short' }) + ' ' + time}`}
          {link && <> · <a href={link} target="_blank" rel="noopener" className="link">Open</a></>}
        </p>
      </div>
      <div className="-my-0.5 flex-none opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"><IconBtn quiet label={nudge ? 'Done with this' : 'Cancel follow-up'} onClick={() => dismissFollowup(f.id)} className="size-7"><X /></IconBtn></div>
    </li>
  );
}

// ---------- Matrix view: the open todos sorted into four boxes by importance × effort ----------
// A todo's scores are 1–5. Important = 3 or more; quick = effort 2 or less. Dropping a todo on a box changes only the
// score that has to change (to 4 or 2) and marks it as your score, so Homi won't re-score it.
type Box = { id: string; label: string; hint: string; important: boolean; quick: boolean; dot: string };
const BOXES: Box[] = [
  { id: 'now', label: 'Do now', hint: 'Important, quick', important: true, quick: true, dot: 'bg-destructive' },
  { id: 'plan', label: 'Plan', hint: 'Important, bigger', important: true, quick: false, dot: 'bg-brand' },
  { id: 'wins', label: 'Quick wins', hint: 'Less important, quick', important: false, quick: true, dot: 'bg-success' },
  { id: 'later', label: 'Later or drop', hint: 'Less important, bigger', important: false, quick: false, dot: 'bg-faint' },
];
const boxOf = (t: Todo) => BOXES.find((b) => b.important === t.imp >= 3 && b.quick === t.eff <= 2)!;
function moveTo(t: Todo, b: Box) {
  if (boxOf(t) === b) return;
  const imp = b.important ? (t.imp >= 3 ? t.imp : 4) : (t.imp <= 2 ? t.imp : 2), eff = b.quick ? (t.eff <= 2 ? t.eff : 2) : (t.eff >= 3 ? t.eff : 4);
  rescore(t, imp, eff, true);
}
// Drop target behaviour shared by the grid cells and the group headings.
function useDrop(b: Box) {
  const todos = useHomi((s) => s.M.todos), [over, setOver] = useState(false);
  return [over, {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('text/homi-todo')) { e.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { setOver(false); const t = todos.find((x) => x.id === e.dataTransfer.getData('text/homi-todo')); if (t) moveTo(t, b); },
  }] as const;
}
// A box in the 2 × 2: a colour dot names it; nothing looks selected until you click one (then it fills and the others dim).
function Cell({ b, n, due, on, dim, pick }: { b: Box; n: number; due: number; on: boolean; dim: boolean; pick: () => void }) {
  const [over, drop] = useDrop(b);
  return (
    <button {...drop} onClick={pick} aria-pressed={on} data-tip={on ? 'Showing only these. Click again to show all' : `${b.hint}. Click to show only these; drop a todo here to move it`}
      className={cn('rounded-lg border bg-background px-3 py-2 text-left shadow-xs transition-all hover:border-foreground/30',
        on && 'border-foreground bg-accent shadow-none', dim && 'opacity-55 hover:opacity-100', over && 'border-brand bg-brand-soft opacity-100')}>
      <span className="label flex items-center gap-2"><span className={cn('dot', b.dot)} />{b.label}</span>
      <span className="t-meta num mt-0.5 flex items-center gap-2 text-muted-foreground">{n} {n === 1 ? 'todo' : 'todos'}{due > 0 && <span className="flex items-center gap-1 text-danger-ink"><span className="dot bg-destructive" />{due} due</span>}</span>
    </button>
  );
}
function BoxGroup({ b, todos }: { b: Box; todos: Todo[] }) {
  const [over, drop] = useDrop(b);
  return (
    <div {...drop} className={cn('mt-3 rounded-md', over && 'bg-brand-soft')}>
      <h3 className="label flex items-center gap-2 py-1"><span className={cn('dot', b.dot)} />{b.label}<span className="num font-normal text-faint">{todos.length}</span><span className="t-meta font-normal normal-case text-muted-foreground">{b.hint}</span></h3>
      {todos.length ? <ul className="space-y-1.5">{todos.map((t) => <TodoRow key={t.id} t={t} drag />)}</ul> : <p className="t-meta rounded-lg border border-dashed px-2 py-2 text-center text-faint">Drop a todo here</p>}
    </div>
  );
}
function MatrixView() {
  const todos = useHomi((s) => s.M.todos).filter((t) => !t.done), [only, setOnly] = useState<string | null>(null);
  const due = (t: Todo) => t.target === 'today' || t.target === 'overdue';
  const of = (b: Box) => todos.filter((t) => boxOf(t) === b).sort((x, y) => Number(due(y)) - Number(due(x)) || y.imp - x.imp);
  return (
    <>
      <p className="t-meta mb-1.5 flex justify-between text-muted-foreground"><span>Quick</span><span>Bigger</span></p>
      <div className="grid grid-cols-2 gap-2">
        {BOXES.map((b) => <Cell key={b.id} b={b} n={of(b).length} due={of(b).filter(due).length} on={only === b.id} dim={!!only && only !== b.id} pick={() => setOnly(only === b.id ? null : b.id)} />)}
      </div>
      <p className="t-meta mt-1.5 text-faint">Top row is important. Drag a todo onto a box to move it.</p>
      {BOXES.filter((b) => !only || only === b.id).map((b) => <BoxGroup key={b.id} b={b} todos={of(b)} />)}
    </>
  );
}

// The briefing's suggestions for today that aren't in the plan yet. One quiet line under Today; it opens to the list,
// each with + (add) and × (not today: the next briefing drops it).
function Suggested() {
  const M = useHomi((s) => s.M), r = M.recap, linear = useMemo(() => linearInfo(M), [M]), [open, setOpen] = useState(false);
  if (!r) return null;
  const list = r.today.map((t, i) => ({ t, i, text: r.today_todos?.[i] || t, ref: askId(r, 'today', i) })).filter((x) => !r.done?.[x.ref] && !inPlan(M, x.text, x.ref));
  if (!list.length) return null;
  return (
    <div className="border-t py-2.5">
      <div className="flex items-center gap-3">
        <span className="flex w-5 flex-none justify-center"><HomiLogo className="size-3.5" /></span>
        <button className="t-small flex items-center gap-1 text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)} aria-expanded={open}>
          Homi suggests {list.length} more for today<CaretRight className={cn('size-3 transition-transform', open && 'rotate-90')} weight="bold" />
        </button>
        {open && list.length > 1 && <button className="t-meta link ml-auto" onClick={() => addToPlan(list.map((x) => ({ text: x.text, ref: x.ref })))}>Add all</button>}
      </div>
      {open && (
        <ul className="mt-1">
          {list.map((x) => (
            <li key={x.ref} className="group flex items-start gap-3 py-1.5">
              <span className="flex h-[22px] w-5 flex-none items-center justify-center"><span className="dot bg-faint" /></span>
              <p className="entry-text line-clamp-2 min-w-0 flex-1 text-muted-foreground" data-tip={x.text !== x.t ? plainText(x.t) : undefined}><Linked text={x.text} linear={linear} /></p>
              <div className="-my-0.5 flex flex-none">
                <IconBtn quiet label="Not today" onClick={() => recapDone('today', x.i, true)} className="size-7"><X /></IconBtn>
                <IconBtn label="Add to plan" onClick={() => addToPlan([{ text: x.text, ref: x.ref }])} className="size-7"><Plus /></IconBtn>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// One heading for every Plan section (Today, This week, Later, Waiting on others, Done): caret in the 20px gutter the
// ticks use, the name in ink, the count faint, an optional action on the right. Sections are spaced apart, not ruled.
function SectionHead({ label, count, open, toggle, hint, right }: { label: string; count: string; open: boolean; toggle: () => void; hint?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 pt-4 pb-1">
      <button className="group/h flex min-w-0 flex-1 items-center gap-3 text-left" onClick={toggle} aria-expanded={open} data-tip={hint}>
        <span className="flex w-5 flex-none justify-center text-faint group-hover/h:text-foreground"><CaretRight className={cn('size-3 transition-transform', open && 'rotate-90')} weight="bold" /></span>
        <span className="label">{label}</span><span className="t-small num -ml-1.5 text-faint">{count}</span>
      </button>
      {right}
    </div>
  );
}

// ---------- List view: light lanes (not a full board) ----------
// Today (pinned, overdue, due today) · This week · Later (no date), then Waiting on others (follow-ups Homi checks) and
// Done. Drag a card to another lane to move it: Today sets today's date, This week a date in the next days, Later clears it.
type LaneId = 'today' | 'week' | 'later';
const iso = (d: Date) => d.toLocaleDateString('en-CA');
const plusDays = (n: number) => iso(new Date(Date.now() + n * 864e5));
const laneOf = (t: Todo): LaneId => (t.top || t.target === 'overdue' || t.target === 'today' ? 'today' : t.date && t.date <= plusDays(7) ? 'week' : 'later');
const LANES: { id: LaneId; label: string; hint: string }[] = [
  { id: 'today', label: 'Today', hint: 'Pinned, overdue and due today' },
  { id: 'week', label: 'This week', hint: 'Due in the next 7 days' },
  { id: 'later', label: 'Later', hint: 'No date yet' },
];
function moveLane(t: Todo, lane: LaneId) {
  if (laneOf(t) === lane) return;
  if (lane !== 'today' && t.top) toggleTop(t);
  setTarget(t, lane === 'today' ? iso(new Date()) : lane === 'week' ? plusDays(3) : null);
}
// A section: a heading (fold it with the caret) and a plain list with dividers. Drop a todo anywhere on it to move it here.
function Lane({ id, label, hint, todos, done = [], after }: { id: LaneId; label: string; hint: string; todos: Todo[]; done?: Todo[]; after?: React.ReactNode }) {
  const [over, setOver] = useState(false), [folded, setFolded] = useState(false), all = useHomi((s) => s.M.todos);
  return (
    <section className={cn('-mx-2 rounded-lg px-2 transition-colors', over && 'bg-brand-soft')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('text/homi-todo')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const t = all.find((x) => x.id === e.dataTransfer.getData('text/homi-todo')); if (t) moveLane(t, id); }}>
      <SectionHead label={label} count={`${todos.length}${done.length ? ` · ${done.length} done` : ''}`} open={!folded} toggle={() => setFolded(!folded)} hint={hint} />
      {!folded && (
        <>
          <ul className="rows">
            {todos.map((t) => <TodoRow key={t.id} t={t} drag lane={id} />)}
            {!todos.length && !done.length && <li className="t-small py-2 pl-8 text-faint">Nothing here. Drag a todo in.</li>}
            {done.map((t) => <TodoRow key={t.id} t={t} />)}
          </ul>
          {after}
        </>
      )}
    </section>
  );
}

// Done: yesterday by default (today's done todos stay in Today, struck through). Older ones come from the helper's
// closed log, since the new day drops done todos from memory. "Show older" loads 7 days, then 14, 28…
function PlanDone({ right }: { right?: React.ReactNode }) {
  const todos = useHomi((s) => s.M.todos), loaded = useHomi((s) => s.closedLog);
  const [open, setOpen] = useState(false), [days, setDays] = useState(1), [older, setOlder] = useState<Closed[] | null>(null), [busy, setBusy] = useState(false);
  const sod = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); })(), from = new Date(Date.parse(sod) - days * 864e5).toISOString();
  const live = todos.filter((t) => t.done && t.doneAt && t.doneAt >= from && t.doneAt < sod);
  const ids = new Set(todos.map((t) => t.id));
  const past = (older ?? loaded).filter((e) => e.section === 'plan' && e.at >= from && e.at < sod && !(e.key && ids.has(e.key)));
  const n = live.length + past.length, span = days === 1 ? 'yesterday' : `last ${days} days`;
  const showOlder = async () => {
    const d = days === 1 ? 7 : days * 2;
    setBusy(true);
    try { const r = await helper<Closed[]>(`/closed?days=${d + 1}`); setOlder(Array.isArray(r) ? r : []); setDays(d); } finally { setBusy(false); }
  };
  return (
    <div>
      <SectionHead label="Done" count={`${n} · ${span}`} open={open} toggle={() => setOpen(!open)} right={right} />
      {open && (
        <ul className="rows">
          {live.map((t) => <TodoRow key={t.id} t={t} />)}
          {past.map((e, i) => (
            <li key={e.at + i} className="flex items-start gap-3 py-2.5">
              <span className="flex h-[22px] w-5 flex-none items-center justify-center"><CheckCircle className="size-4 text-success" weight="fill" /></span>
              <span className="entry-text min-w-0 flex-1 text-muted-foreground line-through decoration-faint"><Linked text={e.what} /></span>
              <span className="t-meta num flex-none text-faint">{new Date(e.at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            </li>
          ))}
          {!n && <li className="t-small py-2 pl-8 text-faint">Nothing done {days === 1 ? 'yesterday' : `in the ${span}`}.</li>}
          <li className="py-2 pl-8"><button className="t-small link" disabled={busy} onClick={showOlder}>{busy ? 'Loading…' : `Show older (last ${days === 1 ? 7 : days * 2} days)`}</button></li>
        </ul>
      )}
    </div>
  );
}

function PlanList() {
  const M = useHomi((s) => s.M), focusTodo = useHomi((s) => s.focusTodo), tidying = useHomi((s) => !!jobFor(s.M, 'tidy'));
  const [text, setText] = useState(''), [fuOpen, setFuOpen] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focusTodo) { input.current?.focus(); useHomi.setState({ focusTodo: 0 }); } }, [focusTodo]);
  const open = M.todos.filter((t) => !t.done);
  const rank = (t: Todo) => (t.top ? 0 : t.target === 'overdue' ? 1 : t.target === 'today' ? 2 : 3);
  const lanes = Object.fromEntries(LANES.map((l) => [l.id, open.filter((t) => laneOf(t) === l.id).sort((a, b) => rank(a) - rank(b) || String(a.date || '9').localeCompare(String(b.date || '9')) || b.imp - a.imp)])) as Record<LaneId, Todo[]>;
  const fu = [...M.followups].sort((a, b) => Number(b.status === 'nudge') - Number(a.status === 'nudge') || a.at.localeCompare(b.at));
  // Done today stays in Today, struck through, so you see the day's progress; Done below holds yesterday and older.
  const sod = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); })();
  const doneToday = M.todos.filter((t) => t.done && (!t.doneAt || t.doneAt >= sod)).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { addTodo(text.trim()); setText(''); } }}>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a todo" aria-label="New todo" className="field h-9 py-0" />
      </form>
      {LANES.map((l) => <Lane key={l.id} {...l} todos={lanes[l.id]} done={l.id === 'today' ? doneToday : []} after={l.id === 'today' ? <Suggested /> : null} />)}
      {fu.length > 0 && (
        <section>
          <SectionHead label="Waiting on others" count={String(fu.length)} open={fuOpen} toggle={() => setFuOpen(!fuOpen)} hint="Homi checks these for you and tells you when they need you" />
          {fuOpen && <ul className="rows">{fu.map((f) => <FollowRow key={f.id} f={f} />)}</ul>}
        </section>
      )}
      {!open.length && !fu.length && <p className="empty">Nothing planned yet. Homi adds todos when people ask you for something.</p>}
      <div className="mt-3 border-t">
        <PlanDone right={<button className="t-meta link flex-none" onClick={tidyTodos} disabled={tidying} data-tip="Homi merges todos that are the same work (never yours, never pinned ones). It also runs after every refresh">{tidying ? 'Merging…' : 'Merge duplicates'}</button>} />
      </div>
    </>
  );
}

// One card, two tabs: Plan (List or Matrix view) and Notes. The fold button folds the whole column.
// The right rail's card: Day (agenda with today's todos in the gaps) · Plan · Notes.
export function SideCard() {
  const tab = useHomi((s) => s.sideTab), view = useHomi((s) => s.view), folded = useHomi((s) => s.folded.side), open = useHomi((s) => s.M.todos.filter((t) => !t.done).length);
  const tabBtn = (id: SideTab, label: string, n?: number) => (
    <button role="tab" aria-selected={tab === id} onClick={() => setSideTab(id)} className={cn('card-title transition-colors', tab !== id && 'font-medium text-muted-foreground hover:text-foreground')}>
      {label}{n != null && <span className="tab-count">{n}</span>}
    </button>
  );
  return (
    <section aria-label="Day, plan and notes" className="card flex-1">
      <header className="card-head">
        <div role="tablist" className="flex items-center gap-4">{tabBtn('day', 'Day')}{tabBtn('plan', 'Plan', open)}{tabBtn('notes', 'Notes', notesCount())}</div>
        <div className="ml-auto flex items-center gap-1">
          {tab === 'plan' && <Seg label="Plan view" options={[['list', 'List'], ['matrix', 'Matrix']] as const} isOn={(v) => view === v} onPick={setView} />}
          <span className="max-[1199px]:hidden"><IconBtn label={folded ? 'Keep the rail open' : 'Fold the rail'} onClick={() => toggleFold('side')}>{folded ? <ArrowLineLeft /> : <ArrowLineRight />}</IconBtn></span>
        </div>
      </header>
      <div className="card-body">{tab === 'day' ? <DayBody /> : tab === 'notes' ? <NotesBody /> : view === 'matrix' ? <MatrixView /> : <PlanList />}</div>
    </section>
  );
}

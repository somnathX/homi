// The right rail's day: the Next-up card (always on top of the rail), then the Day tab (day strip, agenda with today's todos placed in the free
// gaps, the next day). Plus the meeting dialog (details, RSVP, prep on request).
import { useMemo, useState, type ReactElement } from 'react';
import { CaretLeft, CaretRight, Check, CheckCircle, Microphone, Plus, Star, Stop, VideoCamera } from '@phosphor-icons/react';
import { useDictation } from '@/components/Notes';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Cites, IconBtn, Linked, refsFrom, RsvpButtons, Sources, Spinner } from '@/components/bits';
import { Checkbox } from '@/components/ui/checkbox';
import { hm, linearInfo, mins, SOURCE_NAME, type Meeting, type Source, type Prep, type PrepPoint, type Todo } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { addToPlan, closeTodo, inPlan, jobFor, openMeeting, prepMeeting, processTranscript, rsvp, useHomi } from '@/store';
// A source that did not answer in time is skipped so prep and notes still finish; say which.
const skippedNote = (sk?: string[]) => (sk?.length ? ` Skipped ${sk.map((x) => SOURCE_NAME[x as Source] || x).join(', ')}: it did not answer in time.` : '');

const RSVP: Record<string, [string, string]> = {
  accepted: ['Accepted', 'text-success'], tentative: ['Maybe', 'text-warning-ink'], declined: ['Declined', 'text-muted-foreground'],
  needs_action: ['Not answered', 'text-danger-ink'], organizer: ['You organise', 'text-muted-foreground'],
};
const dur = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}` : `${n} min`);
// Personal time rather than a meeting: no one else invited, or a focus / lunch / break hold.
const isBlock = (m: Meeting) => !m.attendees?.length || /\b(focus|lunch|break|hold|ooo|out of office|commute|gym)\b/i.test(m.title);
const overlaps = (a: Meeting, b: Meeting) => +a.start < +b.end && +b.start < +a.end;
// Your answer decides how a meeting looks: going (solid), maybe (dashed), not answered (amber dashed), not going (struck through, not counted as busy).
const declined = (m: Meeting) => m.response === 'declined';
const ANSWER: Record<string, { bar: string; strip: string }> = {
  tentative: { bar: 'border-dashed', strip: 'bg-brand/35' },
  needs_action: { bar: 'border-dashed border-warning', strip: 'bg-warning/30 ring-1 ring-inset ring-warning' },
  declined: { bar: 'border-transparent', strip: 'bg-transparent ring-1 ring-inset ring-faint/60' },
};

// What the agenda needs to know about one day, worked out once. `from` is when free time starts counting (now, for today).
type Day = ReturnType<typeof dayInfo>;
function dayInfo(meetings: Meeting[], now: number, prep: Record<string, Prep>, from = now, isToday = true) {
  const real = meetings.filter((m) => !isBlock(m) && !declined(m));
  const clash = new Set(real.filter((a) => real.some((b) => b !== a && overlaps(a, b))).map((m) => m.id));
  // Free gaps of 30 min or more between anything on the calendar, from `from` on.
  const free = new Map<string, { at: number; min: number }>(); // meeting id → the free time before it
  let busyUntil = from;
  for (const m of [...meetings].filter((x) => !declined(x)).sort((a, b) => +a.start - +b.start)) {
    if (+m.start - busyUntil >= 30 * 60e3 && +m.start > now) free.set(m.id, { at: Math.max(busyUntil, now), min: mins(+m.start - Math.max(busyUntil, now)) });
    busyUntil = Math.max(busyUntil, +m.end);
  }
  const next = !isToday ? undefined : meetings.find((m) => !isBlock(m) && !declined(m) && +m.end > now) ?? meetings.find((m) => !declined(m) && +m.end > now);
  return { meetings, now, prep, clash, free, next };
}
const dayKey = (d: Date | number) => new Date(d).toDateString();
// The day being shown (today unless you stepped back or ahead with the arrows), plus, on today, the next day on the calendar.
// The helper keeps two weeks of past meetings with their prep and notes, so earlier days can be reopened.
function useDays(pick: string | null) {
  const meetings = useHomi((s) => s.M.meetings), now = useHomi((s) => s.now), prep = useHomi((s) => s.M.meetingPrep);
  const key = dayKey(now);
  return useMemo(() => {
    const all = meetings.filter((m) => !m.removed);
    const keys = [...new Set([key, ...all.map((m) => dayKey(m.start))])].sort((a, b) => Date.parse(a) - Date.parse(b));
    const sel = pick && keys.includes(pick) ? pick : key, isToday = sel === key, shown = all.filter((m) => dayKey(m.start) === sel);
    if (!isToday) return { day: dayInfo(shown, now, prep, Date.parse(sel), false), next: null, keys, sel, isToday };
    const later = all.filter((m) => +m.start > now && dayKey(m.start) !== key);
    const nextKey = later[0] && dayKey(later[0].start), next = later.filter((m) => dayKey(m.start) === nextKey);
    return { day: dayInfo(shown, now, prep), next: next.length ? dayInfo(next, now, prep, +next[0].start, false) : null, keys, sel, isToday };
  }, [meetings, key, now, prep, pick]);
}
// "Yesterday", "Tomorrow" or "Mon 16 Nov".
const dayName = (k: string, now: number) => {
  const diff = Math.round((Date.parse(k) - Date.parse(dayKey(now))) / 864e5);
  return diff === 0 ? 'Today' : diff === -1 ? 'Yesterday' : diff === 1 ? 'Tomorrow' : new Date(k).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
};

// Day strip 08:00–19:00: meetings as blocks (click to open); personal time hatched, clashes amber, red line = now.
function Strip({ day }: { day: Day }) {
  const { meetings, now, clash } = day;
  const d0 = new Date(meetings[0]?.start ?? now); d0.setHours(8, 0, 0, 0);
  const span = 11 * 3600e3, pct = (t: number) => Math.min(100, Math.max(0, ((t - +d0) / span) * 100));
  return (
    <div>
      <div className="relative h-5 rounded-md bg-muted">
        {meetings.map((m) => (
          <button key={m.id} data-tip={`${hm(m.start)} ${m.title}`} aria-label={`${hm(m.start)} ${m.title}`} onClick={() => openMeeting(m.id)}
            style={{ left: `${pct(+m.start)}%`, width: `${Math.max(1.2, pct(+m.end) - pct(+m.start))}%` }}
            className={cn('absolute inset-y-1 rounded-[3px] transition-opacity hover:opacity-80',
              +m.end <= now ? 'bg-faint/50' : isBlock(m) ? 'hatch' : ANSWER[m.response || '']?.strip ?? (clash.has(m.id) ? 'bg-warning' : 'bg-brand/80'))} />
        ))}
        {now > +d0 && now < +d0 + span && <b style={{ left: `${pct(now)}%` }} className="pointer-events-none absolute -inset-y-1 -ml-px w-0.5 rounded bg-destructive" />}
      </div>
      <div className="t-meta num mt-1 flex justify-between text-faint">{['08', '11', '14', '17', '19'].map((x) => <span key={x}>{x}</span>)}</div>
    </div>
  );
}

// The marks under a meeting's title: the things you'd otherwise only learn by opening it.
// A past meeting shows only what you did with it (notes, a transcript being read).
function Marks({ m, day, past = false, people = true }: { m: Meeting; day: Day; past?: boolean; people?: boolean }) {
  const n = people ? m.attendees?.length ?? 0 : 0;
  // Background work on this meeting shows here too, so closing the dialog doesn't hide it.
  const prepping = useHomi((s) => !!jobFor(s.M, `prep:${m.id}`)), noting = useHomi((s) => !!jobFor(s.M, `notes:${m.id}`)), notes = useHomi((s) => !!s.M.meetingNotes[m.id]);
  if (past && !noting && !notes) return null;
  if (past) return (
    <p className="entry-marks">
      {noting && <span className="flex items-center gap-1.5 font-medium text-brand-ink"><Spinner className="size-3" />Reading transcript…</span>}
      {notes && !noting && <span className="tag" data-tone="success"><Check weight="bold" />Notes</span>}
    </p>
  );
  return (
    <p className="entry-marks">
      {prepping && <span className="flex items-center gap-1.5 font-medium text-brand-ink"><Spinner className="size-3" />Preparing…</span>}
      {noting && <span className="flex items-center gap-1.5 font-medium text-brand-ink"><Spinner className="size-3" />Reading transcript…</span>}
      {notes && !noting && <span className="tag" data-tone="success"><Check weight="bold" />Notes</span>}
      {day.clash.has(m.id) && <span className="tag" data-tone="warning">Clash</span>}
      {m.response === 'needs_action' && <span className="tag" data-tone="warning">Not answered</span>}
      {m.response === 'tentative' && <span className="flex items-center gap-1.5 text-muted-foreground"><span className="dot border border-muted-foreground" />Maybe</span>}
      {m.response === 'declined' && <span className="text-faint">Not going</span>}
      {day.prep[m.id] && !prepping && <span className="tag" data-tone="success"><Check weight="bold" />Prep ready</span>}
      {m.response === 'organizer' && <span>You organise</span>}
      {n > 0 && <span className="num">{n} {n === 1 ? 'person' : 'people'}</span>}
    </p>
  );
}

// Now / Next: the one meeting that matters this minute, with everything you need for it.
// The dark "Next up" tile from the A2 design: dot + when, title, time · people with marks, Join (filled) + prep (outline).
// With nothing left today it shows the first meeting of the next day on the calendar instead of going blank.
function NowNext({ day, later }: { day: Day; later: Day | null }) {
  const m = day.next ?? later?.meetings[0], src = day.next ? day : later, rsvpBusy = useHomi((s) => !!(m && jobFor(s.M, `rsvp:${m.id}`)));
  if (!m || !src) return <p className="t-small rounded-2xl border bg-background px-4 py-3 text-muted-foreground shadow-ambient">{day.meetings.length ? 'No more meetings today.' : 'No meetings today. A good day for deep work.'}</p>;
  const live = +m.start <= day.now, left = live ? mins(+m.end - day.now) : mins(+m.start - day.now), soon = !live && left <= 5, n = m.attendees?.length ?? 0;
  const when = live ? <><span className="text-[#FF7A7A]">Now</span> · {dur(left)} left</>
    : day.next ? <>Next · in <span className={soon ? 'text-[#FFC966]' : 'text-[#FCFCFC]'}>{dur(left)}</span></>
    : <>Next · {dayName(dayKey(m.start), day.now)} {hm(m.start)}</>;
  return (
    // `dark` on the card itself: tags and focus rings use the dark tokens in either theme.
    <div className="dark rounded-2xl bg-[#1D1C1B] px-[18px] py-3.5 text-[#FCFCFC] dark:bg-[#363331] dark:ring-1 dark:ring-white/10">
      <p className="num flex items-center gap-2 text-[12px] leading-[17px] font-medium text-[#A29D98]">
        <span className={cn('size-[7px] flex-none rounded-full', live ? 'bg-[#FF7A7A]' : 'bg-[#4BDD96]')} />{when}
      </p>
      <button onClick={() => openMeeting(m.id)} className="mt-1 rounded-sm text-left text-[18px] leading-6 font-semibold decoration-white/40 underline-offset-[3px] hover:underline">{m.title}</button>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 [&_.entry-marks]:mt-0">
        <span className="num text-[13px] leading-[19px] text-[#D4D1CE]">{hm(m.start)}–{hm(m.end)}{n > 0 && ` · ${n} ${n === 1 ? 'person' : 'people'}`}</span>
        <Marks m={m} day={src} people={false} />
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {m.link && <Button size="sm" className="bg-[#FCFCFC] text-[#1D1C1B] hover:bg-[#E4E0DB] hover:text-[#1D1C1B]" asChild><a href={m.link} target="_blank" rel="noopener"><VideoCamera />Join</a></Button>}
        <Button variant="outline" size="sm" className="border-white/20 bg-transparent text-[#FCFCFC] hover:border-white/35 hover:bg-white/10 hover:text-[#FCFCFC]" onClick={() => { openMeeting(m.id); if (!src.prep[m.id]) prepMeeting(m.id); }}>{src.prep[m.id] ? 'View prep' : 'Prepare me'}</Button>
      </div>
      {m.response === 'needs_action' && <div className="mt-3"><RsvpButtons busy={rsvpBusy} onPick={(r) => rsvp(m.id, r, 'meetings')} /></div>}
    </div>
  );
}

function Row({ m, day }: { m: Meeting; day: Day }) {
  const past = +m.end <= day.now, live = !past && +m.start <= day.now, block = isBlock(m), length = mins(+m.end - +m.start), no = declined(m);
  return (
    <li className={cn('group entry', block && 'py-2')}>
      <button onClick={() => openMeeting(m.id)} data-tip="Details, RSVP and prep" className="-my-1 -ml-2 flex min-w-0 flex-1 gap-3 rounded-md py-1 pl-2 text-left hover:bg-accent">
        <span className="w-[42px] flex-none">
          <time className={cn('entry-meta', past && 'text-faint')}>{hm(m.start)}</time>
          {!block && <span className="t-meta num block text-faint">{dur(length)}</span>}
        </span>
        <span className={cn('entry-body border-l-2 pl-3', live ? 'border-destructive' : day.next?.id === m.id ? 'border-brand' : block ? 'border-transparent' : 'border-border', !block && ANSWER[m.response || '']?.bar)}>
          {block ? <span className={cn('entry-text block', past ? 'text-faint' : 'text-muted-foreground')}>{m.title} <span className="t-meta num text-faint">· {dur(length)}</span></span>
            : <>
              <span className={cn('entry-title', (past || no) && 'font-normal text-faint', no && 'line-through')}>{m.title}</span>
              <Marks m={m} day={day} past={past} />
            </>}
        </span>
      </button>
      {!past && !block && !no && m.link && <div className="entry-icons"><IconBtn label="Join" onClick={() => open(m.link!, '_blank', 'noopener')}><VideoCamera /></IconBtn></div>}
    </li>
  );
}

// Today's todos placed into the free gaps, by a fixed rule (no model, nothing saved): Top 3 first, then overdue, then the rest of
// Today, each taking the time its effort implies, in the first gap with room. Recalculated on every render.
const EFFORT_MIN = [0, 5, 30, 60, 240, 480];
type Fit = { t: Todo; at: number; min: number };
function fitTodos(day: Day, todos: Todo[]) {
  const want = todos.filter((t) => !t.done && (t.top || t.target === 'today' || t.target === 'overdue'))
    .sort((a, b) => Number(!!b.top) - Number(!!a.top) || Number(b.target === 'overdue') - Number(a.target === 'overdue'));
  const gaps = [...day.free].map(([id, g]) => ({ id, cursor: g.at, end: g.at + g.min * 60e3 }));
  const placed = new Map<string, Fit[]>(), left: Todo[] = [];
  for (const t of want) {
    const min = EFFORT_MIN[t.eff] || 30, g = gaps.find((x) => x.end - x.cursor >= min * 60e3);
    if (!g) { left.push(t); continue; }
    placed.set(g.id, [...(placed.get(g.id) || []), { t, at: g.cursor, min }]); g.cursor += min * 60e3;
  }
  return { placed, left, rest: new Map(gaps.map((g) => [g.id, mins(g.end - g.cursor)])) };
}
function FitRow({ f }: { f: Fit }) {
  return (
    <li className="py-1 pl-[54px]">
      <div className="flex items-center gap-2 rounded-md border border-dashed border-input px-2.5 py-1.5">
        <Checkbox checked={false} aria-label={`Done: ${f.t.text}`} onCheckedChange={(v) => v && closeTodo(f.t)} />
        {f.t.top && <Star weight="fill" className="size-3 flex-none text-warning" aria-label="Top 3" />}
        <span className="t-small min-w-0 flex-1 truncate font-medium"><Linked text={f.t.text} /></span>
        {f.t.target === 'overdue' && <span className="tag" data-tone="danger">Overdue</span>}
        <span className="t-meta num text-muted-foreground" data-tip="Fits this free time; not saved">{hm(new Date(f.at))}</span>
      </div>
    </li>
  );
}

// Agenda rows for one day: free gaps (with any todos that fit there), a "now" line (today only), then each meeting.
function agenda(day: Day, showPast = true, fit?: ReturnType<typeof fitTodos>) {
  const rows: ReactElement[] = [];
  let placed = !day.next;
  for (const m of day.meetings) {
    if (+m.end <= day.now && !showPast) continue;
    if (!placed && +m.start > day.now) {
      rows.push(<li key="now" className="flex items-center gap-3 py-1" aria-label={`Now ${hm(new Date(day.now))}`}><time className="t-meta num w-[42px] font-semibold text-destructive">{hm(new Date(day.now))}</time><span className="h-px flex-1 bg-destructive/60" /></li>);
      placed = true;
    }
    const gap = day.free.get(m.id), fits = fit?.placed.get(m.id) || [], rest = fit ? fit.rest.get(m.id) ?? 0 : gap?.min ?? 0;
    fits.forEach((f) => rows.push(<FitRow key={`fit-${f.t.id}`} f={f} />));
    if (gap && rest >= 15) rows.push(<li key={`free-${m.id}`} className="t-meta num py-1 pl-[54px] text-success">{dur(rest)} free</li>);
    rows.push(<Row key={m.id} m={m} day={day} />);
  }
  return rows;
}

// The Next-up card, always at the top of the right rail (whatever tab is open): the one meeting that matters this minute.
export function NextUp() {
  const { day, next } = useDays(null);
  return <NowNext day={day} later={next} />;
}

// The Day tab: which day (arrows step through the days kept), the strip, the agenda with today's todos in the free gaps,
// what doesn't fit, then the next day on the calendar.
export function DayBody() {
  const [pick, setPick] = useState<string | null>(null);
  const { day, next: later, keys, sel, isToday } = useDays(pick), [showPast, setShowPast] = useState(false), todos = useHomi((s) => s.M.todos);
  const { meetings, now } = day, past = isToday ? meetings.filter((m) => +m.end <= now) : [], left = meetings.length - past.length;
  const fit = useMemo(() => (isToday ? fitTodos(day, todos) : undefined), [isToday, day, todos]);
  const rows = agenda(day, showPast || !isToday, fit);
  const laterDay = later && new Date(later.meetings[0].start), tomorrow = laterDay && dayKey(laterDay) === dayKey(+now + 864e5);
  const at = keys.indexOf(sel), go = (k?: string) => k && setPick(k);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="t-body font-semibold">{dayName(sel, now)}</h3>
        {isToday && meetings.length > 0 && <span className="t-small num text-muted-foreground">{left} of {meetings.length} left</span>}
        <div className="ml-auto flex items-center gap-0.5">
          {!isToday && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setPick(null)}>Today</Button>}
          <IconBtn label={at > 0 ? dayName(keys[at - 1], now) : 'No earlier days kept'} disabled={at <= 0} onClick={() => go(keys[at - 1])}><CaretLeft /></IconBtn>
          <IconBtn label={at < keys.length - 1 ? dayName(keys[at + 1], now) : 'Nothing later on the calendar'} disabled={at >= keys.length - 1} onClick={() => go(keys[at + 1])}><CaretRight /></IconBtn>
        </div>
      </div>
      {!isToday && !meetings.length && <p className="t-body text-muted-foreground">No meetings on this day.</p>}
      {meetings.length > 0 && <Strip day={day} />}
      {meetings.length > 0 && (
        <div>
          {past.length > 0 && (
            <button className="label flex items-center gap-1.5 text-muted-foreground hover:text-foreground" onClick={() => setShowPast(!showPast)} aria-expanded={showPast}>
              <CaretRight className={cn('size-3 transition-transform', showPast && 'rotate-90')} weight="bold" />{past.length} earlier
            </button>
          )}
          <ul>{rows}</ul>
        </div>
      )}
      {fit && fit.left.length > 0 && (
        <p className="t-small text-muted-foreground"><span className="font-medium text-subtle">Doesn't fit today:</span> {fit.left.map((t) => t.text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')).join(' · ')}</p>
      )}
      {later && laterDay && (
        <section className="border-t border-border pt-3">
          <h3 className="label mb-1 flex justify-between">{tomorrow ? 'Tomorrow' : laterDay.toLocaleDateString([], { weekday: 'long' })}<span className="num font-normal text-faint">{later.meetings.length} {later.meetings.length === 1 ? 'meeting' : 'meetings'}</span></h3>
          <ul>{agenda(later)}</ul>
        </section>
      )}
    </div>
  );
}

// One row of the prep: a label on the left, short points on the right, each ending with its sources as app icons
// (one click to check a claim, without a row of chips under every line).
type Lin = ReturnType<typeof linearInfo>;
function PrepRow({ title, items, linear, refs }: { title: string; items: PrepPoint[]; linear: Lin; refs: Map<string, string> }) {
  if (!items.length) return null;
  return (
    <section className="grid grid-cols-[104px_1fr] gap-4 max-[640px]:grid-cols-1 max-[640px]:gap-1">
      <h3 className="label pt-0.5">{title}</h3>
      <ul className="space-y-1.5">
        {items.map((x, i) => {
          const p = typeof x === 'string' ? { text: x, sources: [] } : x;
          return (
            <li key={i} className="entry-text flex gap-2.5">
              <span className="dot mt-[9px] bg-faint" />
              <span className="min-w-0"><Linked text={p.text} linear={linear} refs={refs} /><Cites sources={p.sources} skip={p.text} /></span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Calm on purpose: the goal, then Say · Ask · Before as rows. Background, decisions, risks and extra links fold away.
function PrepView({ p }: { p: Prep }) {
  const M = useHomi((s) => s.M), linear = useMemo(() => linearInfo(M), [M]), [more, setMore] = useState(false);
  const points = [p.context, p.decided, p.open, p.tell, p.ask, p.gather, p.risks];
  // Every URL this prep holds (its links and each point's sources), plus the items Homi has seen, so "MR 1028" or "FAL-327" in the text become links.
  const refs = useMemo(() => refsFrom([...p.links.map((l) => l.url), ...points.flat().flatMap((x) => (typeof x === 'string' ? [] : x.sources.map((s) => s.url))), ...M.items.map((i) => i.link)]), [p, M]);
  const cited = JSON.stringify(points), rest = p.links.filter((l) => !cited.includes(l.url)); // only links no point already cites
  const extra = [...p.context, ...p.decided, ...p.open, ...p.risks].length + rest.length;
  return (
    <div className="space-y-4 border-t pt-5">
      <section className="grid grid-cols-[104px_1fr] gap-4 max-[640px]:grid-cols-1 max-[640px]:gap-1">
        <h3 className="label pt-0.5">Goal</h3>
        <div>
          <p className="entry-text font-medium text-foreground"><Linked text={p.outcome} linear={linear} refs={refs} /></p>
          <p className="t-small mt-0.5 text-muted-foreground"><Linked text={p.your_role || p.purpose} linear={linear} refs={refs} /></p>
        </div>
      </section>
      <PrepRow refs={refs} title="Say" items={p.tell} linear={linear} />
      <PrepRow refs={refs} title="Ask" items={p.ask} linear={linear} />
      <PrepRow refs={refs} title="Before" items={p.gather} linear={linear} />
      {extra > 0 && (
        <div className="border-t pt-3">
          <button className="t-small flex items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground" onClick={() => setMore(!more)} aria-expanded={more}>
            <CaretRight className={cn('size-3 transition-transform', more && 'rotate-90')} weight="bold" />Background, decisions and risks
          </button>
          {more && (
            <div className="mt-3 space-y-4">
              {p.purpose && p.your_role && <p className="t-small text-muted-foreground"><Linked text={p.purpose} linear={linear} refs={refs} /></p>}
              <PrepRow refs={refs} title="Where it stands" items={p.context} linear={linear} />
              <PrepRow refs={refs} title="Decided" items={p.decided} linear={linear} />
              <PrepRow refs={refs} title="Still open" items={p.open} linear={linear} />
              <PrepRow refs={refs} title="Risks" items={p.risks} linear={linear} />
              {rest.length > 0 && <section className="grid grid-cols-[104px_1fr] gap-4 max-[640px]:grid-cols-1 max-[640px]:gap-1"><h3 className="label pt-0.5">Links</h3><Sources sources={rest} /></section>}
            </div>
          )}
        </div>
      )}
      <p className="t-meta text-faint">Prepared at {hm(new Date(p.at))} from your sources; anything inferred is labelled.{skippedNote(p.skipped)}</p>
    </div>
  );
}

// ---------- Meeting notes from a pasted transcript ----------
function NoteList({ title, items, linear, refs }: { title: string; items: React.ReactNode[]; linear: ReturnType<typeof linearInfo>; refs: Map<string, string> }) {
  if (!items.length) return null;
  return (
    <section>
      <h3 className="label mb-1.5">{title}</h3>
      <ul className="space-y-1.5">{items.map((x, i) => <li key={i} className="entry-text flex gap-2.5"><span className="dot mt-[9px] bg-faint" /><span className="min-w-0 flex-1">{typeof x === 'string' ? <Linked text={x} linear={linear} refs={refs} /> : x}</span></li>)}</ul>
    </section>
  );
}
// Paste a transcript; Homi turns it into notes kept with this meeting. The next recap and the next prep for this meeting read them.
function Transcript({ id }: { id: string }) {
  const notes = useHomi((s) => s.M.meetingNotes[id]), busy = useHomi((s) => !!jobFor(s.M, `notes:${id}`)), M = useHomi((s) => s.M);
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [sending, setSending] = useState(false);
  // Record instead of paste: Chrome speech-to-text, kept word for word (no clean-up), added to the box when you press Stop.
  const rec = useDictation((t) => setText((x) => (x.trim() ? x.trimEnd() + '\n' : '') + t), 'Recording');
  // Bare "MR 1028" / "FAL-327" link up from any URL Homi has seen: inbox items, recap entries and every meeting's prep.
  const linear = useMemo(() => linearInfo(M), [M]), refs = useMemo(() => refsFrom([...M.items.map((i) => i.link), ...(M.recap?.waiting_on_you.map((w) => w.link) ?? []),
    ...Object.values(M.meetingPrep).flatMap((p) => [...p.links.map((l) => l.url), ...[p.context, p.decided, p.open, p.tell, p.ask, p.gather, p.risks].flat().flatMap((x) => (typeof x === 'string' ? [] : x.sources.map((y) => y.url)))])]), [M]);
  // Locked from the click until the helper has the job, so one press is one run.
  const submit = async () => { if (!text.trim() || sending) return; setSending(true); try { if (await processTranscript(id, text)) { setText(''); setOpen(false); } } finally { setSending(false); } };
  const runs = notes ? (notes.earlier?.length ?? 0) + 1 : 0;
  return (
    <div className="space-y-4 border-t pt-5">
      <div className="flex items-center gap-3">
        <h3 className="label">Meeting notes</h3>
        {notes && !busy && <span className="t-meta flex items-center gap-1 text-success"><CheckCircle className="size-3.5" weight="fill" />Processed {new Date(notes.at).toDateString() === new Date().toDateString() ? 'today' : new Date(notes.at).toLocaleDateString([], { day: 'numeric', month: 'short' })} at {hm(new Date(notes.at))}{runs > 1 ? ` · ${runs} times, latest shown` : ''}</span>}
        {notes && !busy && notes.skipped?.length ? <span className="t-meta text-warning">{skippedNote(notes.skipped)}</span> : null}
        {!busy && !rec.on && <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => setOpen(!open)}>{open ? 'Cancel' : notes ? 'Add a new transcript' : 'Add a transcript or recording'}</Button>}
      </div>
      {open && !busy && (
        <div className="space-y-2">
          <textarea autoFocus value={rec.on ? (text.trim() ? text.trimEnd() + '\n' : '') + rec.heard : text} readOnly={rec.on} onChange={(e) => setText(e.target.value)} rows={8} aria-label="Meeting transcript"
            placeholder="Paste the transcript from Teams, Meet, Zoom or Notion, or press Record and say what happened in the meeting. Homi pulls out decisions, your action items, what others promised and open questions." className="field resize-y" />
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" disabled={!text.trim() || rec.on || sending || busy} onClick={submit}>{sending ? <><Spinner className="size-3.5" />Starting…</> : 'Process'}</Button>
            <Button size="sm" variant={rec.on ? 'destructive' : 'outline'} onClick={rec.on ? rec.stop : rec.start}>
              {rec.on ? <><Stop weight="fill" />Stop recording</> : <><Microphone />Record</>}
            </Button>
            {rec.on && <span className="t-small flex items-center gap-2 font-medium text-destructive"><span className="dot animate-pulse bg-destructive" />Listening</span>}
            <span className="t-meta text-muted-foreground">{text.length ? `${Math.round(text.length / 1000)}k characters. ` : ''}Recording uses Chrome speech-to-text (audio goes to Google) and hears this Mac's microphone only. The text stays on this Mac.</span>
          </div>
        </div>
      )}
      {busy && <p role="status" className="working"><Spinner />Reading the transcript, then updating Waiting on you, Your work and Today. A few minutes; you can close this.</p>}
      {notes && !busy && (
        <div className="space-y-4">
          <NoteList title="Summary" items={notes.summary} linear={linear} refs={refs} />
          <div className="grid grid-cols-2 gap-6 max-[760px]:grid-cols-1">
            <NoteList title="Your action items" linear={linear} refs={refs} items={notes.my_actions.map((a, i) => (
              <span key={i} className="flex items-start gap-2">
                <span className="min-w-0 flex-1"><Linked text={a.todo} linear={linear} refs={refs} />{a.due && <span className="t-meta text-muted-foreground"> · {a.due}</span>}</span>
                <NotePlan text={a.todo} refId={`notes:${id}:${i}`} />
              </span>
            ))} />
            <NoteList title="What others promised" linear={linear} refs={refs} items={notes.others_actions.map((a, i) => <span key={i}><span className="font-medium text-foreground">{a.who}</span>: <Linked text={a.what} linear={linear} refs={refs} />{a.due && <span className="t-meta text-muted-foreground"> · {a.due}</span>}</span>)} />
            <NoteList title="Decisions" items={notes.decisions} linear={linear} refs={refs} />
            <NoteList title="Still open" items={notes.open} linear={linear} refs={refs} />
          </div>
        </div>
      )}
      {!notes && !busy && !open && <p className="t-small text-muted-foreground">No notes yet. Paste the transcript, or record yourself saying what happened: Homi updates Waiting on you, Your work and Today with what the meeting changed.</p>}
    </div>
  );
}
function NotePlan({ text, refId }: { text: string; refId: string }) {
  const added = useHomi((s) => inPlan(s.M, text, refId));
  return added ? <span data-tip="In your plan" className="grid size-7 flex-none place-items-center text-success"><CheckCircle weight="fill" className="size-4" /></span>
    : <IconBtn label="Add to plan" onClick={() => addToPlan([{ text, ref: refId }])} className="-my-1 text-faint"><Plus /></IconBtn>;
}

// Click any meeting: details and RSVP. Prep runs only when you press "Prepare me" (kept for the day).
export function MeetingDialog() {
  const m = useHomi((s) => s.M.meetings.find((x) => x.id === s.meeting));
  const prep = useHomi((s) => (s.meeting ? s.M.meetingPrep[s.meeting] : undefined)), busy = useHomi((s) => !!(s.meeting && jobFor(s.M, `prep:${s.meeting}`)));
  const rsvpBusy = useHomi((s) => !!(s.meeting && jobFor(s.M, `rsvp:${s.meeting}`)));
  // The last prep attempt failed (jobs are kept 30 minutes): say so here, not only in a toast that fades.
  const prepErr = useHomi((s) => { const j = s.meeting ? s.M.jobs[`prep:${s.meeting}`] : null; return j?.status === 'error' && !(s.meeting && s.M.meetingPrep[s.meeting]?.at > (j.done_at || '')) ? String(j.error || 'unknown error') : null; });
  const live = useHomi((s) => s.M.live && s.helper === 'ok');
  const answer = m?.response && RSVP[m.response];
  return (
    <Dialog open={!!m} onOpenChange={(o) => !o && openMeeting(null)}>
      <DialogContent className="max-h-[calc(100vh-48px)] gap-5 overflow-auto p-7 sm:max-w-[780px]">
        {m && (
          <>
            <DialogHeader className="gap-1">
              <DialogTitle className="t-title pr-8">{m.title}</DialogTitle>
              <DialogDescription className="t-small">
                <span className="num">{m.start.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}, {hm(m.start)}–{hm(m.end)}</span>
                {m.organizer && <span> · organised by {m.organizer}</span>}
                {answer && <span className={answer[1]}> · {answer[0]}</span>}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex gap-2">
                {m.link && <Button size="sm" asChild><a href={m.link} target="_blank" rel="noopener">Join</a></Button>}
                <Button variant="outline" size="sm" disabled={busy} onClick={() => prepMeeting(m.id, !!prep)}>{busy ? 'Preparing…' : prep ? 'Prepare again' : 'Prepare me'}</Button>
                {m.event_link && <Button variant="ghost" size="sm" asChild><a href={m.event_link} target="_blank" rel="noopener">Open in Calendar</a></Button>}
              </div>
              {m.response !== 'organizer' && <RsvpButtons current={m.response} busy={rsvpBusy} onPick={(r) => rsvp(m.id, r, 'meetings')} />}
            </div>
            {(m.attendees?.length || m.description) && (
              <dl className="t-body grid grid-cols-[64px_1fr] gap-x-4 gap-y-2">
                {!!m.attendees?.length && <><dt className="text-muted-foreground">With</dt><dd className="text-subtle">{m.attendees.join(', ')}</dd></>}
                {m.description && <><dt className="text-muted-foreground">Agenda</dt><dd className="whitespace-pre-wrap text-subtle"><Linked text={m.description} /></dd></>}
              </dl>
            )}
            {busy && !prep && <p role="status" className="working border-t pt-5"><Spinner />Reading Slack, Teams, Gmail, Linear, Notion and Drive for this meeting. Usually 1–3 minutes; you can close this.</p>}
            {!busy && prepErr && m && <p role="alert" className="t-small border-t pt-5 text-danger-ink">Couldn't prepare this meeting: {prepErr}. <button className="link" onClick={() => prepMeeting(m.id, !!prep)}>Try again</button></p>}
            {prep ? <PrepView p={prep} /> : !busy && (m.prep || !live) && <p className="t-body border-t pt-5 text-muted-foreground"><Linked text={m.prep} />{!live && ' Connect the helper to get full prep.'}</p>}
            <Transcript key={m.id} id={m.id} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

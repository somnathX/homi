// The Briefing card (the whole left column; called "recap" in the code): greeting, the headline, Right now (up to 3 urgent or
// due-today asks, pinned), then ONE list at a time: Waiting on you (the other asks, then inbox items the briefing does not cover) ·
// Your work (workstreams) · For your information (FYI, Watched, Noise folded) · Connections.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowClockwise, Lightbulb, PencilSimpleLine, ArrowsInLineVertical, ArrowsOutLineVertical, ArrowUp, CaretDown, CaretRight, ChatCircle, Check, CheckCircle, Plus } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { IconBtn, Linked, LinkIcon, Logo, Spinner, hostLabel, unlinked as plain } from '@/components/bits';
import { MentionInput, MentionText } from '@/components/Mention';
import { cap, helper, hm, linearInfo, SOURCES, SOURCE_NAME, store, type Item, type Recap } from '@/lib/homi';
import { useShallow } from 'zustand/react/shallow';
import { Detail, Row, SourceFilter, Updates, WaitingList } from '@/components/Inbox';
import { ClosedSection } from '@/components/Closed';
import { VoiceBrief } from '@/components/Voice';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { Connections, LinkedMark, useLinked } from '@/components/Graph';
import { loadMemory, addToPlan, askId, chatSend, inPlan, recapAsk, recapDone, recapNow, setMain, watchAsks, toggleOpen, uncovered, viewRecap, setUserName, useHomi, type MainView, type RecapSection } from '@/store';

type Linear = ReturnType<typeof linearInfo>;
const STATUS: Record<string, [string, string | undefined]> = {
  blocked: ['Blocked', 'danger'], at_risk: ['At risk', 'warning'], needs_you: ['Needs you', 'brand'], on_track: ['On track', 'success'], fyi: ['FYI', undefined],
};

// A briefing entry's inbox item (reply, explain…), opened inline under the entry.
function ItemDetail({ id }: { id?: string | null }) {
  const it = useHomi((s) => (id && s.open === id ? s.M.items.find((i) => i.id === id) : undefined));
  // -mb-3: the entry's own py-3 is the card's bottom padding.
  return it ? <div className="-mb-3 -ml-8 pt-3"><Detail item={it} /></div> : null;
}

const NEEDS_CLOSED = ['waiting', 'today'] as const, STREAMS_CLOSED = ['where'] as const, UPDATES_CLOSED = ['updates'] as const;
function useAskOpen() { const [open, setOpen] = useState<number | null>(null); return [open, (i: number) => setOpen(open === i ? null : i), () => setOpen(null)] as const; }
// ---------- per-entry pieces ----------
// The thread under an entry: your comments, Homi's answers, a pending @homi question, and the input.
// Plain comments are just saved; only text with @homi runs Homi.
// Opens with the chat button; a question that's still being checked shows even when the thread is closed.
const notesOf = (r: Recap, section: RecapSection, index: number) => r.notes?.[askId(r, section, index)] ?? r.notes?.[`${section}:${index}`] ?? [];
function Thread({ section, index, r, linear, open, close }: { section: RecapSection; index: number; r: Recap; linear: Linear; open: boolean; close: () => void }) {
  const pending = r.asks?.[askId(r, section, index)], notes = notesOf(r, section, index), busy = pending?.status === 'running';
  const [text, setText] = useState('');
  if (!open && !pending) return null;
  return (
    <div className="thread">
      {open && notes.map((n, k) => (
        <div key={k} className="thread-item">
          <p className="thread-q"><b>You</b><MentionText text={n.q} /> <span className="num text-faint">· {hm(new Date(n.at))}</span></p>
          {n.a && <p className="thread-a"><Linked text={n.a} linear={linear} /></p>}
          {n.draft && (
            <div className="quiet mt-2">
              <p className="t-meta flex items-center gap-2 text-muted-foreground">Draft · {n.draft.to}
                <button className="link ml-auto" onClick={() => navigator.clipboard?.writeText(n.draft!.text).then(() => toast('Draft copied'))}>Copy</button></p>
              <p className="t-body mt-1 whitespace-pre-wrap select-text">{n.draft.text}</p>
              <p className="t-meta mt-1.5 flex items-center gap-1.5">
                {n.draft.saving ? <span className="working"><Spinner />Saving it as a draft…</span>
                  : n.draft.saved ? <span className="flex items-center gap-1 text-success-ink"><CheckCircle weight="fill" className="size-3.5" />Saved, not sent: {n.draft.saved}</span>
                  : <span className={n.draft.error ? 'text-danger-ink' : 'text-muted-foreground'}>{n.draft.error ? `Not saved: ${n.draft.error} ` : ''}<button className="link" onClick={() => helper('/recap/draft', 'POST', { id: askId(r, section, index), at: n.at }).then(loadMemory).then(watchAsks)}>{n.draft.error ? 'Try again' : 'Save as a draft in Slack or Gmail'}</button></span>}
              </p>
            </div>
          )}
        </div>
      ))}
      {pending && (
        <div className="thread-item">
          <p className="thread-q"><b>You</b><MentionText text={pending.q} /></p>
          {busy ? <p className="working mt-1.5"><Spinner />Checking your sources. You can leave this page; the answer will be here.</p>
            : <p className="t-small mt-1.5 text-danger-ink">Couldn't check: {pending.error} <button className="link" onClick={() => recapAsk(section, index, pending.q)}>Try again</button></p>}
        </div>
      )}
      {open && !busy && (
        <form className="thread-input" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { recapAsk(section, index, text.trim()); setText(''); } }}>
          <MentionInput autoFocus value={text} onChange={setText} onKeyDown={(e) => e.key === 'Escape' && close()} label="Comment on this entry"
            placeholder="Add a comment, or @homi to ask Homi" />
          <Button size="icon-sm" type="submit" aria-label="Send" disabled={!text.trim()}><ArrowUp weight="bold" /></Button>
        </form>
      )}
    </div>
  );
}
// Always visible: the chat icon with the number of comments and answers so far. Opens the thread.
function ChatBtn({ r, section, index, on, toggle }: { r: Recap; section: RecapSection; index: number; on: boolean; toggle: () => void }) {
  const n = notesOf(r, section, index).length, busy = r.asks?.[askId(r, section, index)]?.status === 'running';
  const label = n ? `${n} ${n === 1 ? 'comment' : 'comments'}` : 'Comment, or ask @homi';
  return (
    <button onClick={toggle} aria-pressed={on} aria-label={label} data-tip={label}
      className={cn('flex h-8 w-11 items-center justify-center gap-1 rounded-md transition-colors hover:bg-accent hover:text-foreground', n || busy ? 'text-muted-foreground' : 'text-faint', on && 'bg-accent text-foreground')}>
      {busy ? <Spinner /> : <ChatCircle className="size-4" weight={n ? 'fill' : 'regular'} />}
      {n > 0 && <span className="t-meta num font-medium">{n}</span>}
    </button>
  );
}
function Updated({ r, section, index }: { r: Recap; section: RecapSection; index: number }) {
  const at = r.updated?.[askId(r, section, index)];
  return at ? <span className="num text-brand-ink" data-tip="Rewritten after your question">Updated {hm(new Date(at))}</span> : null;
}
// The plan control, always visible: + adds the entry to Plan; once added it turns into a green check, so it's never added twice.
// `hover` keeps the + hidden until its line is hovered (used for the points inside a workstream).
function PlanToggle({ text, refId, hover }: { text: string; refId?: string; hover?: boolean }) {
  const added = useHomi((s) => inPlan(s.M, text, refId));
  if (added) return <span data-tip="In your plan" aria-label="In your plan" className="grid size-8 flex-none place-items-center text-success"><CheckCircle weight="fill" className="size-[18px]" /></span>;
  return <IconBtn label="Add to plan" onClick={() => addToPlan([{ text, ref: refId }])} className={cn('text-faint', hover && 'opacity-0 group-hover/pt:opacity-100 focus-visible:opacity-100')}><Plus /></IconBtn>;
}
function ListFooter({ entries, offer }: { entries: { text: string; ref: string }[]; offer?: string | null }) {
  const texts = entries, left = useHomi((s) => entries.filter((e) => !inPlan(s.M, e.text, e.ref)).length);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t py-3 pl-8">
      {left ? <Button variant="outline" size="sm" onClick={() => addToPlan(texts)}>{left === texts.length ? 'Add all to plan' : `Add the other ${left} to plan`}</Button>
        : <span className="t-small flex items-center gap-1.5 font-medium text-success"><Check className="size-4" weight="bold" />All in your plan</span>}
      {offer && <button className="t-small link text-left" onClick={() => chatSend(plain(offer).replace(/\?$/, '.'))}>{plain(offer)}</button>}
    </div>
  );
}

// One layout for every entry in all three lists:
//   [20px lead: logo / caret / checkbox] [text] [icon column: hover actions · chat + count · Plan]
//   Chat and Plan are always visible; "Updated 09:41" goes on a small line underneath only when it exists.
function Entry({ lead, children, marks, thread, actions, chat, plan, planRef, wide, open, className }: { lead: React.ReactNode; children: React.ReactNode; marks?: React.ReactNode; thread: React.ReactNode; actions?: React.ReactNode; chat: React.ReactNode; plan: string; planRef: string; wide?: boolean; open?: boolean; className?: string }) {
  return (
    <li className={cn('group entry', open && 'entry-open', className)}>
      <span className="entry-lead">{lead}</span>
      <div className="entry-body">
        {children}
        <div className="entry-marks">{marks}</div>
        {thread}
      </div>
      {/* Fixed-width icon column, same width on every row of a list, so the text never runs under an icon and all icons line up.
          The other actions show on hover; Plan is always visible at the far right. */}
      <div className={cn('entry-icons', wide ? 'w-[140px]' : 'w-[76px]')}>
        {actions && <span className="flex items-center">{actions}</span>}
        {chat}
        <PlanToggle text={plan} refId={planRef} />
      </div>
    </li>
  );
}

// The lead column of an ask: its app logo, which turns into the done box on hover or keyboard focus (and stays a box once ticked),
// so app icons line up with the inbox rows' logos.
function SourceOrDone({ src, done, children }: { src: Recap["waiting_on_you"][number]["source"]; done: boolean; children: React.ReactNode }) {
  if (done) return <>{children}</>;
  return (
    <span className="relative grid size-5 place-items-center">
      <Logo src={src} className="size-3 transition-opacity group-hover:opacity-0 group-has-[:focus-visible]:opacity-0" />
      <span className="absolute inset-0 grid place-items-center opacity-0 transition-opacity group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">{children}</span>
    </span>
  );
}
// The done box every recap entry has. Old versions are read-only.
function DoneBox({ r, section, index, label, old }: { r: Recap; section: RecapSection; index: number; label: string; old: boolean }) {
  return <Checkbox checked={isDone(r, section, index)} disabled={old} onCheckedChange={(v) => recapDone(section, index, !!v)} aria-label={`Done: ${label}`} />;
}
const isDone = (r: Recap, section: RecapSection, index: number) => !!r.done?.[askId(r, section, index)];

// ---------- the three recap lists ----------
// "Right now" (design C): urgent asks first, then ones due today ("by 15:00", "today", "EOD"); at most 3.
// They show pinned above the tabs and leave the Waiting on you list, so nothing appears twice.
const DUE_TODAY = /\b\d{1,2}[:.]\d{2}\b|\b(today|tonight|eod|end of day|asap|now)\b/i;
export function rightNow(r: Recap, items: { id: string; urgent?: boolean; due?: string | null }[]) {
  const it = (i: number) => items.find((x) => x.id === r.waiting_on_you[i].item_id);
  return r.waiting_on_you.map((_, i) => i).filter((i) => !isDone(r, 'waiting', i) && (it(i)?.urgent || DUE_TODAY.test(it(i)?.due || '')))
    .sort((a, b) => Number(!!it(b)?.urgent) - Number(!!it(a)?.urgent) || a - b).slice(0, 3);
}

// The opened card for an ask with no inbox item behind it: the full ask, where it came from, and one-click help from Homi.
const appName = (link: string, source: string) => { const a = hostLabel(link); return a !== 'source' ? a : SOURCE_NAME[source as keyof typeof SOURCE_NAME] ?? 'source'; };
// Where an ask lives, named: the Slack channel or DM, the Notion page, the email subject, the Teams chat.
// Names come from inbox items Homi has read (their "where"); a Slack link with no item still gets its channel from any item in that channel.
const slackChannel = (u?: string | null) => u?.match(/slack\.com\/archives\/(\w+)/)?.[1];
function usePlace(link?: string | null) {
  const items = useHomi((s) => s.M.items);
  if (!link) return null;
  // Slack links differ only in ?thread_ts; for anything else (Gmail keeps the thread in the hash) only an exact match counts.
  const base = (u: string) => (u.includes('slack.com') ? u.split('?')[0] : u);
  const same = items.find((x) => x.link && base(x.link) === base(link));
  if (same?.where) return same.where;
  const issue = link.match(/linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/)?.[1];
  if (issue) return issue.toUpperCase();
  const ch = slackChannel(link);
  if (!ch) return null;
  const named = items.map((x) => slackChannel(x.link) === ch && x.where).find((x) => x && /^(#|DM|Group)/.test(x));
  if (named) return named.split(' / ')[0];
  return ch.startsWith('D') ? 'Direct message' : ch.startsWith('G') ? 'Group message' : null;
}
const KIND_OF: Record<string, string> = { slack: 'Slack', notion: 'Notion page', gmail: 'Email', teams: 'Teams chat', linear: 'Linear issue', gitlab: 'GitLab', calendar: 'Calendar event', drive: 'Drive file' };
function AskDetail({ w, i, r, linear }: { w: Recap['waiting_on_you'][number]; i: number; r: Recap; linear: Linear }) {
  const busy = r.asks?.[askId(r, 'waiting', i)]?.status === 'running', app = w.link ? appName(w.link, w.source) : SOURCE_NAME[w.source as keyof typeof SOURCE_NAME];
  const found = usePlace(w.link), place = w.where || found, kind = KIND_OF[w.source] ?? app;
  return (
    <div className="mt-3 space-y-3">
      <section className="rounded-xl bg-background px-4 py-3 shadow-xs ring-1 ring-border/60">
        <p className="t-meta flex items-center gap-1.5 font-medium text-brand-ink"><ChatCircle weight="bold" className="size-3" />What {String(w.who).split(/[ ,(]/)[0]} asked</p>
        <p className="t-body mt-1 text-foreground"><Linked text={w.ask} linear={linear} /></p>
        <p className="t-small mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2.5 text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5"><Logo src={w.source} className="size-3.5 flex-none" />{kind}{place && <> · <span className="truncate font-medium text-subtle" data-tip={place}>{place}</span></>} · <span className="num flex-none">{w.when}</span></span>
          {w.stream && <span>Part of <span className="font-medium text-subtle">{w.stream}</span></span>}
        </p>
      </section>
      <div className={cn('flex flex-wrap items-center gap-x-1 gap-y-2', busy && 'pointer-events-none opacity-50')}>
        {w.link && <Button variant="outline" size="sm" asChild className="bg-background"><a href={w.link} target="_blank" rel="noopener"><Logo src={w.source} className="size-3.5" />Open in {app}</a></Button>}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" className="text-subtle" onClick={() => recapAsk('waiting', i, `@homi What is the background here, and what exactly should I do next?`)}><Lightbulb />Get context</Button>
        <Button variant="ghost" size="sm" className="text-subtle" onClick={() => recapAsk('waiting', i, `@homi Draft a short reply to ${w.who} for this.`)}><PencilSimpleLine />Draft reply</Button>
      </div>
    </div>
  );
}

// Waiting on you, in a fixed order: 0 overdue or urgent · 1 due today · 2 blocking someone, or a promise you made ·
// 3 due later · 4 the rest, the one waiting longest first. Ties keep the briefing's order.
type WaitKey = [number, number, number];
function waitingKey(it: Item | undefined, text: string, order: number): WaitKey {
  const due = it?.due || '';
  const rank = it?.urgent || /overdue|late/i.test(due) ? 0 : DUE_TODAY.test(due) ? 1
    : it?.kind === 'blocker' || it?.kind === 'commitment_mine' || /\bblock(ed|ing)?\b/i.test(text) ? 2 : due ? 3 : 4;
  return [rank, rank === 4 && it?.at ? +new Date(it.at) : Infinity, order];
}
const cmpKey = (a: WaitKey, b: WaitKey) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// `now`: the Right now block (only these asks, the first gets the screen's one filled button, no footer).
// `skip`: the tab leaves out what Right now already shows.
function Needs({ r, linear, old, now, skip, folded, setFolded }: { r: Recap; linear: Linear; old: boolean; now?: number[]; skip?: number[]; folded?: string[]; setFolded?: (f: string[]) => void }) {
  const [ask, toggleAsk, closeAsk] = useAskOpen(), [full, toggleFull] = useAskOpen(), links = useLinked();
  const fold = (who: string) => setFolded?.(folded!.includes(who) ? folded!.filter((x) => x !== who) : [...folded!, who]);
  const uncoveredItems = useHomi(useShallow((s) => uncovered(s.M))), extra = uncoveredItems.length, openItem = useHomi((s) => s.open), items = useHomi((s) => s.M.items);
  // One filled button on the screen: the first Right now ask (or, with nothing urgent, none). Every other row gets a quiet text action.
  const keep = (i: number) => (now ? now.includes(i) : !skip?.includes(i)), lead = now?.[0] ?? -1;
  const shown = r.waiting_on_you.filter((_, i) => keep(i));
  if (now && !shown.length) return null;
  if (!shown.length) return extra ? <WaitingList /> : <Empty title={r.waiting_on_you.length ? 'Everything waiting on you is in Right now.' : 'Nobody is waiting on you.'} />;
  // The recap's short todo title (verb first, with its link); older recaps fall back to who + ask.
  // Clicking an ask opens its card (So far, Next, drafting) when it comes from an inbox item; otherwise it just shows the full ask.
  // Every ask opens into the same card: inbox-backed asks show So far / Next / drafting; the rest show the full ask, where it came from and what Homi can do.
  const isOpen = (i: number) => !old && (ask === i || full === i || (!!r.waiting_on_you[i].item_id && openItem === r.waiting_on_you[i].item_id));
  const wide = isOpen;
  const asTodo = (w: Recap['waiting_on_you'][number]) => w.todo || `${w.who}: ${w.ask}`;
  // One fixed order (see waitingKey): briefing asks grouped by person, each person placed by their most pressing ask,
  // with the inbox's other waiting items ranked into the same list.
  const itemOf = (i: number) => items.find((x) => x.id === r.waiting_on_you[i].item_id);
  const askKeys = new Map(r.waiting_on_you.map((w, i) => [i, waitingKey(itemOf(i), w.ask, i)]));
  const ranked = [...askKeys.keys()].filter(keep).sort((a, b) => cmpKey(askKeys.get(a)!, askKeys.get(b)!));
  const people = [...new Set(ranked.map((i) => r.waiting_on_you[i].who))];
  const all = people.flatMap((who) => ranked.filter((i) => r.waiting_on_you[i].who === who).map((i) => [who, i] as const));
  const inbox = now ? [] : uncoveredItems.map((it, j) => ({ it, key: waitingKey(it, it.need, 1000 + j) }));
  const blocks: { who: string | null; it?: Item; key: WaitKey }[] = [...people.map((who) => ({ who, key: askKeys.get(all.find(([x]) => x === who)![1])! })), ...inbox.map((x) => ({ who: null, it: x.it, key: x.key }))]
    .sort((a, b) => cmpKey(a.key, b.key));
  const renderAsk = ([who, i]: readonly [string, number], k: number) => {
          // In the tab every person is a title that folds their asks; Right now keeps single asks on one row.
          const w = r.waiting_on_you[i], first = k === 0 || all[k - 1][0] !== who, n = all.filter(([x]) => x === who).length, group = n > 1 || !now, shut = !now && !!folded?.includes(who);
          return [
            first && group && <li key={`who-${i}`} className={cn('entry', !shut && 'pb-0')}>
              <button className="flex w-full items-center gap-3 text-left" onClick={() => !now && fold(who)} aria-expanded={!shut} disabled={!!now}>
                {/* The apps this person used, tightly stacked in the 20px lead column (it spills left, never right), so the name stays aligned. */}
                <span className="entry-lead justify-end">
                  {/* Plates: the first app on top, each other one tucked behind it and peeking out 5px to the left. */}
                  <span className="relative size-6">{[...new Set(all.filter(([x]) => x === who).map(([, j]) => r.waiting_on_you[j].source))].slice(0, 3).map((src, k, list) => (
                    <span key={src} data-tip={SOURCE_NAME[src]} style={{ right: k * 5, zIndex: list.length - k }}
                      className="absolute top-0 grid size-6 place-items-center overflow-hidden rounded-full bg-background shadow-[0_1px_2px_rgb(0_0_0/.12)] ring-1 ring-border"><Logo src={src} className="size-3.5" /></span>
                  ))}</span>
                </span>
                <span className="entry-title flex-1">{who}<span className="entry-meta">{n === 1 ? w.when : `${n} asks`}</span></span>
                {!now && <CaretRight className={cn('mr-1 size-3 flex-none text-faint transition-transform', !shut && 'rotate-90')} weight="bold" />}
              </button>
            </li>,
            !shut && 
            <Entry key={i} wide open={isOpen(i)} className={cn(group && 'border-t-0', group && !isOpen(i) && 'py-1.5', group && !isOpen(i) && all[k + 1]?.[0] !== who && 'pb-3')} lead={<SourceOrDone src={w.source} done={isDone(r, 'waiting', i)}><DoneBox r={r} section="waiting" index={i} label={w.ask} old={old} /></SourceOrDone>}
              plan={asTodo(w)} planRef={askId(r, 'waiting', i)}
              marks={<>{n > 1 && <span className="num">{w.when}</span>}<DueMark item={items.find((x) => x.id === w.item_id)} /><Updated r={r} section="waiting" index={i} />{!old && <LinkedMark id={`w${i}`} n={links.get(`w${i}`)} />}</>}
              thread={old ? null : <>{full === i && !w.item_id && <AskDetail w={w} i={i} r={r} linear={linear} />}<Thread section="waiting" index={i} r={r} linear={linear} open={ask === i || (full === i && !w.item_id)} close={closeAsk} /><ItemDetail id={w.item_id} /></>}
              chat={old ? null : <ChatBtn r={r} section="waiting" index={i} on={ask === i} toggle={() => toggleAsk(i)} />}
              actions={w.item_id
                ? <Button variant={i === lead ? 'default' : 'ghost'} size="sm" className={cn(i !== lead && 'text-subtle')} data-tip="Reply, explain, make a todo or dismiss" onClick={() => toggleOpen(w.item_id!)}>Reply</Button>
                : w.link ? <Button variant="ghost" size="sm" asChild className="text-subtle"><a href={w.link} target="_blank" rel="noopener" data-tip={`Open in ${appName(w.link, w.source)}`}><LinkIcon url={w.link} bare />Open</a></Button> : undefined}>
              {!group && <p className="entry-title"><span className="truncate">{w.who}</span><span className="entry-meta">{w.when}</span></p>}
              {/* One short line (the recap's todo title); click it for the full ask. Older recaps without a title show the ask, two lines at most. */}
              <button className={cn('entry-text block w-full text-left', isDone(r, 'waiting', i) && 'text-faint line-through', !w.todo && !wide(i) && 'line-clamp-2')} onClick={(e) => { if (!(e.target as Element).closest('a')) w.item_id && !old ? toggleOpen(w.item_id) : toggleFull(i); }} aria-expanded={wide(i)}>
                <Linked text={w.todo || w.ask} linear={linear} />
              </button>
              {wide(i) && w.todo && w.item_id && <p className="t-small mt-1 text-muted-foreground"><Linked text={w.ask} linear={linear} /></p>}
            </Entry>,
          ];
  };
  return (
    <>
      <ul className="rows">
        {blocks.map((b) => (b.who === null ? <Row key={b.it!.id} item={b.it!} /> : all.map((a, k) => (a[0] === b.who ? renderAsk(a, k) : null))))}
      </ul>
      {!now && <ListFooter entries={r.waiting_on_you.map((w, i) => ({ text: asTodo(w), ref: askId(r, 'waiting', i) })).filter((_, i) => keep(i))} offer={r.offer} />}
    </>
  );
}

// The deadline under an ask: red dot + "Urgent · by 15:00" when urgent, amber when it's due today, plain otherwise.
function DueMark({ item }: { item?: { urgent?: boolean; due?: string | null } }) {
  if (!item?.urgent && !item?.due) return null;
  const today = DUE_TODAY.test(item.due || '');
  return (
    <span className={cn('num flex items-center gap-1.5 font-medium', item.urgent ? 'text-danger-ink' : today ? 'text-warning-ink' : 'font-normal text-muted-foreground')}>
      {(item.urgent || today) && <span className={cn('dot', item.urgent ? 'bg-destructive' : 'bg-warning')} />}
      {[item.urgent && 'Urgent', item.due && cap(item.due)].filter(Boolean).join(' · ')}
    </span>
  );
}

function Streams({ r, linear, old }: { r: Recap; linear: Linear; old: boolean }) {
  const [open, setOpen] = useState<number | null>(null), links = useLinked();
  const [ask, toggleAsk, closeAsk] = useAskOpen();
  return (
    <ul className="rows">
      {r.where_we_are.map((w, i) => {
        const st = STATUS[w.status || 'fyi'], summary = w.summary || w.points[0] || '', isOpen = open === i;
        const points = w.summary ? w.points : w.points.slice(1), todo = w.todo || `${w.project}: ${summary}`;
        const toggle = () => setOpen(isOpen ? null : i);
        return (
          <Entry key={w.project}
            lead={<DoneBox r={r} section="where" index={i} label={w.project} old={old} />}
            plan={todo} planRef={askId(r, 'where', i)}
            marks={<><Updated r={r} section="where" index={i} />{!old && <LinkedMark id={`p${i}`} n={links.get(`p${i}`)} />}</>}
            thread={old ? null : <Thread section="where" index={i} r={r} linear={linear} open={ask === i} close={closeAsk} />}
              chat={old ? null : <ChatBtn r={r} section="where" index={i} on={ask === i} toggle={() => toggleAsk(i)} />}>
            <button onClick={toggle} aria-expanded={isOpen} className="block w-full text-left">
              <span className={cn('entry-title', isDone(r, 'where', i) && 'font-normal text-faint line-through')}>
                <span className="min-w-0 truncate">{w.project}</span>
                <CaretRight className={cn('size-3 flex-none self-center text-faint transition-transform', isOpen && 'rotate-90')} weight="bold" />
                {w.status && <span className="tag ml-auto self-center" data-tone={st[1]}>{st[0]}</span>}
              </span>
              {isOpen && <span className="entry-text mt-0.5 block"><Linked text={summary} linear={linear} /></span>}
            </button>
            {isOpen && points.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {points.map((p, k) => (
                  <li key={k} className="group/pt entry-text relative flex items-start gap-2.5">
                    <span className="dot mt-[9px] bg-faint" /><span className="min-w-0 flex-1"><Linked text={p} linear={linear} /></span>
                    <span className="absolute -top-[5px] -right-[88px]"><PlanToggle text={`${w.project}: ${p}`} hover /></span>
                  </li>
                ))}
              </ul>
            )}
          </Entry>
        );
      })}
    </ul>
  );
}

// Version menu: every recap kept (latest first). Picking an older one shows it read-only.
function Versions({ current }: { current: Recap }) {
  const latest = useHomi((s) => s.M.recap), history = useHomi((s) => s.M.recapHistory);
  const all = latest ? [latest, ...history] : history;
  const when = (d: Date) => (d.toDateString() === new Date().toDateString() ? hm(d) : d.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }));
  return (
    <Popover>
      <PopoverTrigger className="inline-flex items-center gap-0.5 hover:text-foreground" data-tip={`Covers ${current.window}`}>
        briefing {when(current.at)}{current.merged_notes?.length ? ` · updated ${when(new Date(current.merged_notes.at(-1)!.at))}` : ''}{all.length > 1 && <CaretDown className="size-3" />}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] p-1.5">
        <p className="label px-2 pt-1 pb-1.5">Briefing versions</p>
        {all.map((v, i) => (
          <button key={+v.at} onClick={() => viewRecap(i === 0 ? null : v.at.toISOString())}
            className={cn('flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent', v === current && 'bg-accent')}>
            <span className="t-body num font-medium">{when(v.at)}</span>
            <span className="t-meta text-muted-foreground">{i === 0 ? 'current' : v.kind === 'morning' ? 'morning' : 'earlier'}</span>
            <span className="t-meta num ml-auto text-muted-foreground">{v.waiting_on_you.length} waiting · {v.where_we_are.length} streams</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

// What this recap removed from the previous one, with the reason, so nothing disappears silently.
const Empty = ({ title, note }: { title: string; note?: string }) => (
  <p className="empty">{title}{note && <span className="t-small mt-1 block">{note}</span>}</p>
);

export function Brief() {
  const M = useHomi((s) => s.M), saved = useHomi((s) => s.main), now = new Date(useHomi((s) => s.now)), recapping = useHomi((s) => !!s.recapping);
  // The recap on screen: the current one, or an earlier version picked from the version menu (read-only).
  const recapView = useHomi((s) => s.recapView), picked = recapView ? M.recapHistory.find((x) => x.at.toISOString() === recapView) : undefined;
  const [more, setMore] = useState(false), head = useRef<HTMLParagraphElement>(null), [cut, setCut] = useState(false);
  const r = picked ?? M.recap, old = !!picked, linear = useMemo(() => linearInfo(M), [M]);
  const hr = now.getHours();
  // Your first name from the helper's config (Settings → Your name); fetched once when the helper connects.
  const first = useHomi((s) => s.userName).split(' ')[0], helperOk = useHomi((s) => s.helper === 'ok');
  useEffect(() => { if (helperOk) helper('/config').then((c: { name?: string }) => setUserName(c.name || ''), () => {}); }, [helperOk]);
  const failed = SOURCES.filter((s) => M.sourceStatus[s] === 'error').map((s) => SOURCE_NAME[s]);
  const missing = r?.sources_missing.map((m) => m.source) ?? [];
  const newerRun = r && M.live && +M.lastRun > +r.at + 60e3;
  const extraWaiting = uncovered(M).length, nUpdates = M.items.filter((i) => i.category === 'fyi' || i.category === 'watched').length;
  const view: MainView = r || saved !== 'streams' ? saved : 'needs', links = useLinked();
  const nowAsks = r && !old ? rightNow(r, M.items) : [];
  // People folded in Waiting on you; the tab row's Collapse all / Expand all sets them all at once.
  const [nowShut, setNowShut] = useState(() => store.get('homi-now-shut', false));
  const [folded, setFolded] = useState<string[]>([]), people = r ? [...new Set(r.waiting_on_you.filter((_, i) => !nowAsks.includes(i)).map((w) => w.who))] : [];
  const allShut = people.length > 0 && people.every((p) => folded.includes(p));
  const tabs: [MainView, string, number][] = [['needs', 'Waiting on you', (r?.waiting_on_you.length ?? 0) - nowAsks.length + extraWaiting], ...(r ? [['streams', 'Your work', r.where_we_are.length]] as [MainView, string, number][] : []), ['updates', 'For your information', nUpdates], ['links', 'Related', links.size]];
  // Is the clamped headline actually cut off? Rechecked when the text or the width changes.
  useEffect(() => {
    const el = head.current; if (!el || more) return;
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1);
    check(); const ro = new ResizeObserver(check); ro.observe(el); return () => ro.disconnect();
  }, [more, r?.headline, M.summary]);
  const extra = newerRun || missing.length > 0 || failed.length > 0, urgent = M.items.filter((i) => i.category === 'waiting' && i.urgent).length;
  return (
    // Not a card: the Brief sits on the page, so the one open row can rise as a white card.
    <section aria-label="Briefing" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex-none px-1 pt-2">
        <div className="flex items-center gap-3">
          <p className="t-small num min-w-0 flex-1 truncate text-muted-foreground">
            {now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
            {r && <> · <Versions current={r} /></>}
          </p>
          {!old && r && <VoiceBrief r={r} />}
          <Button variant="ghost" size="sm" className="-my-1 -mr-2 text-muted-foreground" disabled={recapping} onClick={recapNow}
            data-tip="Rereads every source and rebuilds the briefing, keeping what still stands. A few minutes, heavier on your plan">
            {recapping ? <Spinner /> : <ArrowClockwise />}{recapping ? 'Rebuilding…' : 'Rebuild briefing'}
          </Button>
        </div>
        <h1 className="mt-1 text-[28px] leading-9 font-semibold tracking-[-0.02em]">{hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'}{first ? `, ${first}` : ''}</h1>
        {old && (
          <p className="t-small mt-2 flex items-center gap-2 rounded-md bg-warning-soft px-3 py-1.5 text-warning-ink">
            Earlier briefing, from {r!.at.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}. Read-only.
            <button className="link ml-auto" onClick={() => viewRecap(null)}>Back to the current briefing</button>
          </p>
        )}
        {/* The headline is kept to two lines; "More" shows all of it plus what changed since and what wasn't checked. */}
        {/* The toggle sits at the end of the headline: over the cut-off second line (faded in) while clamped, inline after the text otherwise. */}
        <div className="relative mt-1 max-w-[80ch]">
          <p ref={head} className={cn('t-lead text-subtle', !more && 'line-clamp-2')}>
            {r ? <Linked text={r.headline} linear={linear} /> : <Linked text={M.summary} linear={linear} />}
            {(more || (!cut && extra)) && <button className="t-small link ml-2" onClick={() => setMore(!more)} aria-expanded={more}>{more ? 'Less' : 'What changed since'}</button>}
          </p>
          {!more && cut && (
            <button onClick={() => setMore(true)} aria-expanded={false} data-tip={extra ? 'The whole headline, plus what changed since and what wasn\'t checked' : 'The whole headline'}
              className="t-lead link absolute right-0 bottom-0 bg-linear-to-r from-transparent via-canvas via-30% to-canvas pl-10">More</button>
          )}
        </div>
        {(tabs[0][2] + nowAsks.length > 0 || (urgent > 0 && !nowAsks.length)) && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {tabs[0][2] + nowAsks.length > 0 && <span className="tag" data-tone="brand">{tabs[0][2] + nowAsks.length} need you</span>}
            {urgent > 0 && !nowAsks.length && <span className="tag" data-tone="danger">{urgent} urgent</span>}
          </div>
        )}
        {more && (newerRun || missing.length > 0 || failed.length > 0) && (
          <p className="t-small mt-2 max-w-[80ch] text-muted-foreground">
            {newerRun && <>Since then: <Linked text={M.summary} linear={linear} /></>}
            {missing.length > 0 && <span data-tip={r!.sources_missing.map((m) => `${m.source}: ${m.note}`).join('\n')}> Not checked: {missing.join(', ')}.</span>}
            {failed.length > 0 && <span className="text-danger-ink"> {failed.join(', ')} failed in the last refresh.</span>}
          </p>
        )}
        {r?.merged_notes?.length ? (
          <p className="t-small mt-1.5 text-brand-ink">Updated with notes from {r.merged_notes.map((n) => `${n.title} (${hm(new Date(n.at))})`).join(', ')}. Changed entries say "Updated".</p>
        ) : null}
        {nowAsks.length > 0 && r && (
          <section aria-label="Right now" className="mt-4">
            {/* Collapsible, remembered in this browser; folded, it still names who is waiting. */}
            <h2 className="label">
              <button type="button" aria-expanded={!nowShut} onClick={() => { setNowShut(!nowShut); store.set('homi-now-shut', !nowShut); }}
                className="-ml-1 flex max-w-full min-w-0 items-center gap-2 rounded px-1 hover:text-foreground">
                <CaretRight weight="bold" className={cn('size-3 flex-none text-faint transition-transform', !nowShut && 'rotate-90')} />
                Right now<span className="tab-count">{nowAsks.length}</span>
                {nowShut && <span className="t-small min-w-0 truncate font-normal normal-case tracking-normal text-muted-foreground">{[...new Set(nowAsks.map((i) => r.waiting_on_you[i].who))].join(', ')}</span>}
              </button>
            </h2>
            {!nowShut && <div className="px-1"><Needs r={r} linear={linear} old={old} now={nowAsks} /></div>}
          </section>
        )}
        {(
          <div className="tabs mt-3 items-center">
            <div role="tablist" className="flex gap-6 max-[1200px]:gap-4">
              {tabs.map(([id, label, n]) => (
                <button key={id} role="tab" aria-selected={view === id} className="tab" onClick={() => setMain(id)}>{label}{id === 'needs' && n > 0 ? <span className="tag num self-center px-1.5" data-tone="brand">{n}</span> : <span className="tab-count">{n}</span>}</button>
              ))}
            </div>
            {/* The source filter shares the tab row only where it fits; narrower, it gets its own line under the tabs. */}
            {view === 'updates' && <SourceFilter className="max-[1360px]:hidden" />}
            {view === 'needs' && people.length > 0 && (
              <IconBtn label={allShut ? 'Expand all' : 'Collapse all'} className="ml-auto mb-1 text-muted-foreground" onClick={() => setFolded(allShut ? [] : people)}>
                {allShut ? <ArrowsOutLineVertical /> : <ArrowsInLineVertical />}
              </IconBtn>
            )}
          </div>
        )}
      </div>
      {view === 'links' ? <div role="tabpanel" className="card mt-3 flex min-h-0 flex-1 flex-col"><Connections /></div> : (
        /* -mx-2 px-3: room for an opened row's raised card (-mx-3) without a sideways scrollbar; rows stay where px-1 put them. */
        <div role="tabpanel" className="card-body -mx-2 px-3">
          {view === 'updates' && <SourceFilter className="mt-2 -mb-1 justify-end min-[1361px]:hidden" />}
          {view === 'updates' ? <Updates /> : !r ? (uncovered(M).length ? <WaitingList /> : <Empty title="Nobody is waiting on you." />) : view === 'needs' ? <Needs r={r} linear={linear} old={old} skip={nowAsks} folded={folded} setFolded={setFolded} /> : <Streams r={r} linear={linear} old={old} />}
          <ClosedSection sections={view === 'needs' ? NEEDS_CLOSED : view === 'streams' ? STREAMS_CLOSED : UPDATES_CLOSED} />
          {M.wrapup && view !== 'updates' && (
            <section className="border-t pt-4">
              <h2 className="label">Evening wrap-up</h2>
              <p className="entry-text mt-1">{M.wrapup}</p>
            </section>
          )}
        </div>
      )}
    </section>
  );
}

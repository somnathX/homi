// Top bar: logo and quick links · Ask · one status-and-refresh control · Settings.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Bell, CaretDown, CheckCircle, GearSix, MagnifyingGlass, Warning, XCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { HomiLogo, IconBtn, Linked, Logo, Spinner } from '@/components/bits';
import { MentionInput, MentionText } from '@/components/Mention';
import { QuickLinks } from '@/components/QuickLinks';
import { hm, linearInfo, mins, SOURCES, SOURCE_NAME, type Source } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { type Msg, type Notif, type NotifCat, notifCat, chatSend, continueInClaude, openNotif, readAllNotifs, recapNow, refresh, setClock12, setDock, setModal, useHomi } from '@/store';

const SUGGESTIONS = ['What needs me today?', 'Draft replies for the urgent ones', 'What did I close yesterday?'];

function AskBar() {
  const open = useHomi((s) => s.dockOpen), local = useHomi((s) => s.msgs), chat = useHomi((s) => s.M.chat), job = useHomi((s) => s.M.jobs.chat), isLive = useHomi((s) => s.M.live && s.helper === 'ok');
  // Live: today's conversation comes from the helper (survives a refresh); "Thinking…" while Ask's job runs.
  const msgs = useMemo(() => {
    if (!isLive) return local.slice(1);
    const list: Msg[] = chat.map((c, i) => ({ id: 1000 + i, me: c.me, text: c.text }));
    if (job?.status === 'running') list.push({ id: -1, me: false, text: 'Thinking… you can leave this page; the answer will be here.', wait: true });
    else if (job?.status === 'error' && Date.parse(job.done_at || job.at) > Date.parse(chat.at(-1)?.at || '0')) list.push({ id: -2, me: false, text: `Couldn't answer: ${job.error}` });
    return list;
  }, [isLive, local, chat, job]);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  // Only when a message is added or changes: every memory poll rebuilds the list, and that must not pull you back down.
  const last = msgs.at(-1);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs.length, last?.id, last?.text, open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { const t = e.target as Element; if (!box.current?.contains(t) && !t.closest('[data-row], [data-sonner-toast]')) setDock(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const M = useHomi((s) => s.M), linear = useMemo(() => linearInfo(M), [M]);
  const send = (v: string) => { if (v.trim()) { chatSend(v.trim()); setText(''); } };
  return (
    <div className="relative z-40 h-[38px] w-[560px] min-w-0 max-[900px]:w-auto max-[900px]:flex-1" ref={box}>
      <div className={cn('absolute inset-x-0 top-0 flex flex-col overflow-hidden rounded-[10px] border transition-colors', open ? 'border-border bg-popover shadow-xl' : 'border-border bg-background hover:border-input')}>
        <form className="flex h-9 items-center gap-2.5 pr-2 pl-3.5" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <MagnifyingGlass className="size-[15px] flex-none text-faint" />
          <MentionInput ref={input} value={text} onChange={setText} onFocus={() => setDock(true)} label="Ask Homi"
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDock(false); input.current?.blur(); } }}
            placeholder="Ask Homi anything, or tell it what to do" />
          {open ? <Button size="icon-xs" aria-label="Send" type="submit" disabled={!text.trim()}><ArrowUp weight="bold" /></Button> : <kbd className="t-meta rounded-[5px] bg-muted px-1.5 font-sans leading-[18px] text-muted-foreground">⌘K</kbd>}
        </form>
        {open && (
          <>
            <div ref={list} className="flex max-h-[50vh] flex-col gap-4 overflow-auto border-t px-4 py-4" aria-live="polite">
              {!msgs.length && (
                <div>
                  <p className="t-small text-muted-foreground">Ask about anything in Slack, Teams, Gmail, Calendar, Notion, Drive or Linear. Homi can draft replies, add todos and set follow-ups. It never sends anything.</p>
                  <ul className="mt-3 space-y-0.5">
                    {SUGGESTIONS.map((q) => <li key={q}><button className="t-body -mx-2 w-[calc(100%+16px)] rounded-md px-2 py-1.5 text-left text-subtle hover:bg-accent" onClick={() => chatSend(q)}>{q}</button></li>)}
                  </ul>
                </div>
              )}
              {msgs.map((m) => m.me
                ? <div key={m.id} className="t-body max-w-[85%] self-end rounded-2xl rounded-br-md bg-muted px-3.5 py-2 whitespace-pre-wrap"><MentionText text={m.text} /></div>
                : <div key={m.id} className={cn('t-body max-w-[92%] whitespace-pre-wrap', m.wait ? 'working' : 'text-foreground')}>{m.wait && <Spinner />}<Linked text={m.text} linear={linear} /></div>)}
            </div>
            <div className="t-meta flex items-center justify-between border-t py-1.5 pr-2 pl-4 text-muted-foreground">
              <span>Reads your seven sources. Never sends.</span>
              <Button variant="ghost" size="xs" onClick={continueInClaude}>Continue in Claude Code</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// One control for "is Homi up to date?": shows the state, opens the refresh menu.
// Menu: check everything, one source (each row shows its own state; extra requests queue), rebuild the briefing, connection.
function StatusMenu() {
  const helper = useHomi((s) => s.helper), busy = useHomi((s) => s.busy), progress = useHomi((s) => s.progress), recapping = useHomi((s) => !!s.recapping);
  const st = useHomi((s) => s.srcState), M = useHomi((s) => s.M), now = useHomi((s) => s.now), version = useHomi((s) => s.health?.version);
  const [open, setOpen] = useState(false);
  const ago = (d?: Date) => { if (!d) return 'not yet'; const m = mins(now - +d); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
  const text = recapping ? 'Rebuilding the briefing…' : progress ?? (helper !== 'ok' ? (helper === 'auth' ? 'Needs token' : helper === 'off' ? 'Helper offline' : 'Connecting…')
    : !M.live ? 'Demo data' : !M.lastRun ? 'Not checked yet' : `${now - +M.lastRun < 30 * 60e3 ? 'Fresh' : 'Updated'} · ${hm(M.lastRun)}`);
  const working = busy || recapping, down = helper === 'auth' || helper === 'off';
  const allRunning = busy && SOURCES.every((x) => st[x] && st[x] !== 'queued');
  const row = 'flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left hover:bg-accent';
  const state = (src: Source) => {
    const x = st[src];
    if (x === 'running') return <span className="working t-meta"><Spinner className="size-3" />Refreshing</span>;
    if (x === 'queued') return <span className="t-meta text-muted-foreground">Queued</span>;
    if (x === 'done') return <span className="t-meta text-success">Updated</span>;
    if (x === 'error' || M.sourceStatus[src] === 'error') return <span className="t-meta text-danger-ink">Failed</span>;
    return <span className="t-meta num text-muted-foreground">{ago(M.sourceAt[src])}</span>;
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="t-small flex h-8 items-center gap-1.5 rounded-md px-2 whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`${text}. Open refresh menu`}>
          {working ? <Spinner className="size-3" /> : <span className={cn('size-[7px] rounded-full', down ? 'bg-destructive' : 'bg-success')} />}
          <span role="status">{text}</span>
          <CaretDown className="size-2.5 text-faint" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[300px] p-1.5">
        <button className={row} onClick={() => refresh()}>
          <span className="flex-1"><span className="t-body block font-medium">Check everything</span>
            <span className="t-meta block text-muted-foreground">{allRunning ? progress : `All ${SOURCES.length} sources, about a minute`}</span></span>
          {allRunning && <Spinner />}
        </button>
        <div className="my-1.5 h-px bg-border" />
        {SOURCES.map((src) => (
          <button key={src} className={cn(row, 'py-1.5')} onClick={() => st[src] !== 'running' && refresh([src])} aria-busy={st[src] === 'running'}>
            <Logo src={src} />
            <span className="t-body flex-1">{SOURCE_NAME[src]}</span>
            {state(src)}
          </button>
        ))}
        <div className="my-1.5 h-px bg-border" />
        <button className={row} onClick={() => !recapping && recapNow()}>
          <span className="flex-1"><span className="t-body block font-medium">{recapping ? 'Rebuilding the briefing…' : 'Rebuild the briefing'}</span>
            <span className="t-meta block text-muted-foreground">Rereads everything. A few minutes, heavier on your plan</span></span>
          {recapping && <Spinner />}
        </button>
        <button className={cn(row, 'py-1.5')} onClick={() => { setOpen(false); setModal('activity'); }}>
          <span className="t-small flex-1 text-muted-foreground">Activity log</span><span className="t-meta text-brand-ink">Open</span>
        </button>
        <div className="my-1.5 h-px bg-border" />
        <button className={cn(row, 'py-1.5')} onClick={() => { setOpen(false); setModal('connect'); }}>
          <span className="t-small flex-1 text-muted-foreground">{helper === 'ok' ? `Helper connected · v${version}` : helper === 'auth' ? 'Helper needs its token' : helper === 'off' ? "Can't reach the helper" : 'Connecting to the helper…'}</span>
          <span className="t-meta text-brand-ink">{helper === 'ok' ? 'Change token' : 'Fix'}</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

// The bell: everything Homi finished in the background, newest first. Click one to open where it happened.
const LEVEL = { ok: [CheckCircle, 'text-success'], warn: [Warning, 'text-warning'], error: [XCircle, 'text-destructive'] } as const;
const when = (at: string) => { const d = new Date(at); return d.toDateString() === new Date().toDateString() ? hm(d) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + hm(d); };
function Notifications() {
  const all = useHomi((s) => s.notifs), [open, setOpen] = useState(false), [cat, setCat] = useState<NotifCat | 'all'>('all');
  const unread = all.filter((n) => !n.read).length, notifs = cat === 'all' ? all : all.filter((n) => notifCat(n) === cat);
  const cats = ([['all', 'All'], ['asked', 'You asked'], ['meetings', 'Meetings'], ['background', 'Background']] as const)
    .map(([id, label]) => [id, label, all.filter((n) => !n.read && (id === 'all' || notifCat(n) === id)).length] as const);
  const go = (n: Notif) => { setOpen(false); openNotif(n); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className="relative text-muted-foreground hover:text-foreground">
          <Bell />
          {unread > 0 && <span className="num absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] leading-none font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[380px] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="t-body font-semibold">Notifications</span>
          {unread > 0 && <button onClick={readAllNotifs} className="t-meta text-brand-ink hover:underline">Mark all read</button>}
        </div>
        <div className="flex gap-1 border-b px-2 py-1.5" role="tablist" aria-label="Kind of notification">
          {cats.map(([id, label, n]) => (
            <button key={id} role="tab" aria-selected={cat === id} onClick={() => setCat(id)}
              className={cn('t-meta flex h-7 items-center gap-1.5 rounded-md px-2 text-muted-foreground hover:bg-accent hover:text-foreground', cat === id && 'bg-accent font-medium text-foreground')}>
              {label}{n > 0 && <span className="num text-brand-ink">{n}</span>}
            </button>
          ))}
        </div>
        {notifs.length === 0
          ? <p className="t-small px-3 py-6 text-center text-muted-foreground">{cat === 'all' ? 'Nothing yet. When Homi finishes something you asked for, it shows up here.' : 'Nothing here.'}</p>
          : <ul className="max-h-[420px] overflow-y-auto py-1">
              {notifs.map((n) => {
                const [Icon, tone] = LEVEL[n.level];
                return (
                  <li key={n.id}>
                    <button onClick={() => go(n)} disabled={!n.to && n.read} className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-accent disabled:hover:bg-transparent">
                      <Icon className={cn('mt-0.5 size-4 flex-none', tone)} weight="fill" />
                      <span className="min-w-0 flex-1">
                        <span className={cn('t-small block break-words', n.read ? 'text-muted-foreground' : 'font-medium text-foreground')}>{n.text}</span>
                        <span className="t-meta num text-faint">{when(n.at)}{n.to ? ' · Open' : ''}</span>
                      </span>
                      {!n.read && <span className="dot mt-1.5 bg-brand" aria-label="New" />}
                    </button>
                  </li>
                );
              })}
            </ul>}
        <button onClick={() => { setOpen(false); setModal('activity'); }} className="t-small flex w-full items-center justify-between border-t px-3 py-2 text-muted-foreground hover:bg-accent hover:text-foreground">
          Activity log: everything you asked and Homi did<span className="t-meta text-brand-ink">Open</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

// Top-right clock (hours and minutes), ticking on its own. Click it to switch 24-hour / 12-hour (also in Settings).
function Clock() {
  const clock12 = useHomi((s) => s.clock12), [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const text = now.toLocaleTimeString([], { hour: clock12 ? 'numeric' : '2-digit', minute: '2-digit', hour12: clock12 });
  return (
    <button onClick={() => setClock12(!clock12)} data-tip={clock12 ? 'Switch to 24-hour' : 'Switch to 12-hour'}
      className="t-body num ml-2 flex h-[18px] items-center border-l pl-4 font-semibold whitespace-nowrap text-foreground tabular-nums hover:text-muted-foreground max-[900px]:hidden">
      <time dateTime={now.toISOString()}>{text}</time>
    </button>
  );
}

export function TopBar() {
  return (
    <header className="sticky top-0 z-30 bg-canvas/85 backdrop-blur-md">
      <div className="flex h-[60px] items-center gap-4 px-6 max-[900px]:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5"><HomiLogo /><span className="t-title mr-2 max-[900px]:hidden">Homi</span><QuickLinks /></div>
        <AskBar />
        <div className="flex flex-1 items-center justify-end gap-0.5">
          <span className="max-[900px]:hidden"><StatusMenu /></span>
          <Notifications />
          <IconBtn label="Settings" keys="," onClick={() => setModal('settings')}><GearSix /></IconBtn>
          <Clock />
        </div>
      </div>
    </header>
  );
}

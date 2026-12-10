// Page shell: top bar, then two columns on one screen: the Brief (Right now, then Waiting on you · Your work · For your information · Connections) and the right rail
// (Next up, then Day · Plan · Notes). Each scrolls on its own; the page never does.
import { useEffect, useRef, useState } from 'react';
import { ArrowLineLeft, CalendarBlank, ListChecks, NotePencil } from '@phosphor-icons/react';
import { hm, mins, store } from '@/lib/homi';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { Toaster } from '@/components/ui/sonner';
import { Brief } from '@/components/Brief';
import { HoverTips } from '@/components/bits';
import { ActivityLog } from '@/components/Activity';
import { showLinks } from '@/components/Graph';
import { Dialogs } from '@/components/Dialogs';
import { Scratchpad } from '@/components/Notes';
import { SideCard } from '@/components/Plan';
import { MeetingDialog, NextUp } from '@/components/Schedule';
import { Settings } from '@/components/Settings';
import { TopBar } from '@/components/TopBar';
import { connect, loadMemory, dismiss, getNotes, setSideTab, showMatrix, toggleFold, toggleFoldAll, explain, focusNewTodo, isDark, makeTodo, reply, setDock, setMain, setModal, setPad, useHomi, visible, type MainView } from '@/store';

const set = useHomi.setState, get = useHomi.getState;

// The rail is a fixed width; the Brief takes whatever is left. Dragging the gutter changes the rail.
const RAIL_DEFAULT = 400, RAIL_LIMIT = [320, 600] as const;
const clamp = (n: number, [a, b]: readonly [number, number]) => Math.min(b, Math.max(a, Math.round(n)));
function useRailWidth() {
  const [w, setW] = useState(() => clamp(store.get<{ rail?: number }>('homi-cols', {}).rail || RAIL_DEFAULT, RAIL_LIMIT));
  const commit = (rail: number) => { store.set('homi-cols', { rail }); setW(rail); };
  return [w, commit] as const;
}

// The line in the gutter. Drag left to widen the column on the right, right to narrow it. Double-click restores the default.
function Split({ label, right, value, reset, min, max, onChange }: { label: string; right: number; value: number; reset: number; min: number; max: number; onChange: (n: number) => void }) {
  const origin = useRef(0);
  const drag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    origin.current = e.clientX;
    const start = value, el = e.currentTarget;
    try { el.setPointerCapture(e.pointerId); } catch { /* the pointer already left */ }
    const prevCursor = document.body.style.cursor, prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
    const move = (ev: Event) => onChange(clamp(start - ((ev as PointerEvent).clientX - origin.current), [min, max]));
    const up = () => { document.body.style.cursor = prevCursor; document.body.style.userSelect = prevSelect; el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0} data-tip="Drag to resize. Double-click to reset."
      style={{ right }} onPointerDown={drag} onDoubleClick={() => onChange(reset)}
      onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0; if (d) { e.preventDefault(); onChange(clamp(value + d, [min, max])); } }}
      className="absolute inset-y-0 z-20 hidden w-4 cursor-col-resize touch-none min-[1200px]:block before:absolute before:inset-y-3 before:left-1/2 before:w-0.5 before:-translate-x-1/2 before:rounded-full before:bg-transparent hover:before:bg-foreground/30 focus-visible:before:bg-foreground/40 active:before:bg-foreground/50" />
  );
}

function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = get(), typing = (document.activeElement as HTMLElement | null)?.matches('input, textarea, [contenteditable]');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setDock(true); return; }
      if (s.modal || s.padOpen || s.meeting) return; // dialogs and the drawer handle their own keys (Esc closes them)
      if (e.key === 'Escape') {
        if (s.dockOpen) return setDock(false);
        if (typing) return (document.activeElement as HTMLElement).blur();
        if (s.open) set({ open: null });
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || typing) return;
      const views: MainView[] = s.M.recap ? ['needs', 'streams', 'updates', 'links'] : ['needs', 'updates', 'links'], view = views.includes(s.main) ? s.main : 'needs';
      const go = (d: number) => setMain(views[(views.indexOf(view) + d + views.length) % views.length]);
      const items = visible(s), inbox = items.length > 0, i = items.findIndex((x) => x.id === s.sel), cur = items.find((x) => x.id === s.sel);
      const keys: Record<string, () => void> = {
        j: () => inbox && set({ sel: items[Math.min(items.length - 1, i + 1)]?.id ?? null }),
        k: () => inbox && set({ sel: items[Math.max(0, i - 1)]?.id ?? null }),
        Enter: () => cur && set({ open: s.open === cur.id ? null : cur.id }),
        1: () => cur && reply(cur, 'short'), 2: () => cur && reply(cur, 'friendly'), 3: () => cur && reply(cur, 'detailed'), r: () => cur && reply(cur, 'short'),
        e: () => cur && explain(cur), t: () => cur && makeTodo(cur), d: () => cur && dismiss(cur),
        '[': () => go(-1), ']': () => go(1),
        '/': () => setDock(true), n: focusNewTodo, s: () => setPad(true), m: showMatrix, '?': () => setModal('help'), g: () => showLinks(), '\\': toggleFoldAll, ',': () => setModal('settings'),
      };
      // Enter on a focused button or link is that control's own click, not "open the row".
      if (e.key === 'Enter' && (e.target as Element | null)?.closest?.('button, a, [role=button], [role=tab]')) return;
      if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

// A folded column: a slim card of icons with tiny counts. An icon opens a peek (the full card floating beside the rail,
// nothing else moves); the top arrow opens the column for good.
type RailItem = { key: string; icon: React.ReactNode; text?: string; sub?: string; dot?: boolean; title: string; peek: React.ReactNode; onPeek?: () => void };
function Rail({ label, unfold, items }: { label: string; unfold: () => void; items: RailItem[] }) {
  const btn = 'relative flex w-11 flex-col items-center gap-0.5 rounded-md py-2 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground [&_svg]:size-[18px]';
  return (
    <aside aria-label={label} className="card hidden flex-1 items-center gap-1 py-2 min-[1200px]:flex">
      <button onClick={unfold} data-tip={`Open ${label}`} aria-label={`Open ${label}`} className={btn}><ArrowLineLeft /></button>
      <span className="my-1 h-px w-6 bg-border" />
      {items.map((x) => (
        <Popover key={x.key} onOpenChange={(o) => o && x.onPeek?.()}>
          <PopoverTrigger data-tip={x.title} aria-label={x.title} className={btn}>
            {x.icon}{x.text && <span className="t-meta num font-medium">{x.text}</span>}{x.sub && <span className="t-meta num text-faint">{x.sub}</span>}
            {x.dot && <span className="dot absolute top-1.5 right-2 bg-warning" />}
          </PopoverTrigger>
          <PopoverContent side="left" align="start" sideOffset={10} className="flex h-[min(720px,calc(100vh-96px))] w-[380px] p-0 [&_.card]:border-0">{x.peek}</PopoverContent>
        </Popover>
      ))}
    </aside>
  );
}

export default function App() {
  const theme = useHomi((s) => s.theme), waiting = useHomi((s) => s.M.recap?.waiting_on_you.length ?? s.M.items.filter((i) => i.category === 'waiting').length);
  useKeyboard();
  const folded = useHomi((s) => s.folded), now = useHomi((s) => s.now), meetings = useHomi((s) => s.M.meetings).filter((m) => !m.removed), todos = useHomi((s) => s.M.todos);
  const next = meetings.find((m) => +m.end > now && m.response !== 'declined');
  const away = next ? mins(+next.start - now) : 0, unanswered = meetings.some((m) => +m.end > now && m.response === 'needs_action');
  const todayRail: RailItem[] = [{
    key: 'today', icon: <CalendarBlank />, text: next ? hm(next.start) : '–', dot: unanswered,
    sub: next ? (+next.start <= now ? 'now' : away >= 60 ? `in ${Math.floor(away / 60)}h` : `in ${away}m`) : undefined,
    title: (next ? `Next: ${next.title} at ${hm(next.start)}` : 'No more meetings today') + (unanswered ? '. Some invites are not answered.' : ''), peek: <SideCard />, onPeek: () => setSideTab('day'),
  }];
  const railItems: RailItem[] = [...todayRail,
    { key: 'plan', icon: <ListChecks />, text: String(todos.filter((t) => !t.done).length), title: 'Plan', peek: <SideCard />, onPeek: () => setSideTab('plan') },
    { key: 'notes', icon: <NotePencil />, text: String(getNotes().length), title: 'Notes', peek: <SideCard />, onPeek: () => setSideTab('notes') },
  ];
  // Theme: auto follows the OS; the class is also set before first paint by public/theme-init.js.
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)'), apply = () => document.documentElement.classList.toggle('dark', isDark(theme));
    apply(); mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => { document.title = waiting ? `(${waiting}) New Tab · Homi` : 'New Tab · Homi'; }, [waiting]);
  // Clock + helper check every 30 s, and when the tab comes back into view.
  useEffect(() => {
    connect();
    const tick = () => { set({ now: Date.now() }); if (!get().busy) connect(); };
    const id = setInterval(tick, 30000), vis = () => { if (document.hidden) return; tick(); if (get().helper === 'ok') loadMemory().catch(() => {}); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, []);
  const live = useHomi((s) => s.M.live), helperState = useHomi((s) => s.helper);
  const [railW, setRailW] = useRailWidth(), mainRef = useRef<HTMLElement>(null);
  const shownW = folded.side ? 52 : railW;
  // Leave the Brief at least 480px. The gutter is 24px and the page padding is 24px each side.
  const maxRail = Math.max(RAIL_LIMIT[0], Math.min(RAIL_LIMIT[1], (mainRef.current?.clientWidth ?? 1600) - 48 - 24 - 480));
  // No or wrong token: open the token dialog once, instead of leaving a red dot to notice.
  useEffect(() => { if (helperState === 'auth' && !sessionStorage.getItem('homi-asked-token')) { sessionStorage.setItem('homi-asked-token', '1'); setModal('connect'); } }, [helperState]);

  return (
    <>
      <TopBar />
      {/* Columns: Brief | rail (Next up, then Day · Plan · Notes). On wide screens the rail folds to a 52px strip, giving the Brief the room. */}
      <main ref={mainRef} style={{ '--c2': `${shownW}px` } as React.CSSProperties}
        className="relative grid h-[calc(100vh-60px)] min-h-[680px] grid-cols-[minmax(0,1fr)_var(--c2)] gap-6 px-6 pb-5 max-[1199px]:grid-cols-[minmax(0,1fr)_340px] max-[1199px]:gap-4 max-[1199px]:px-4 max-[900px]:h-auto max-[900px]:grid-cols-1 max-[900px]:[&_.card]:max-h-[80vh]">
        <div className="flex min-h-0 min-w-0 flex-col"><Brief /></div>
        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          {folded.side && <Rail label="Day, Plan and Notes" unfold={() => toggleFold('side')} items={railItems} />}
          <div className={cn('flex min-h-0 flex-1 flex-col gap-4', folded.side && 'min-[1200px]:hidden')}><NextUp /><SideCard /></div>
        </div>
        {!folded.side && <Split label="Resize the rail" right={24 + railW - 4} value={railW} reset={RAIL_DEFAULT} min={RAIL_LIMIT[0]} max={maxRail} onChange={setRailW} />}
      </main>
      <Scratchpad />
      <Dialogs />
      <ActivityLog />
      <Settings />
      <MeetingDialog />
      {!live && <div className="t-meta fixed bottom-2 left-3 rounded-md bg-muted px-2 py-1 text-muted-foreground">Demo data</div>}
      <Toaster theme={isDark(theme) ? 'dark' : 'light'} position="bottom-center" />
      <HoverTips />
    </>
  );
}

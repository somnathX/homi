// App state and every action. Live mode talks to the helper; demo mode edits local data so the page is fully clickable.
import { create } from 'zustand';
import { toast } from 'sonner';
import { act, AuthError, cap, explainRows, helper, mapMemory, SOURCES, store } from '@/lib/homi';
export { explainRows };
import type { Cat, Draft, Explained, Health, Item, Job, Memory, Source, Todo, Tone } from '@/lib/homi';
import { demoDraft, demoMemory } from '@/lib/demo';

export type Modal = null | 'connect' | 'settings' | 'help' | 'activity';
export type MainView = 'needs' | 'streams' | 'updates' | 'links';
export type Theme = 'auto' | 'light' | 'dark';
export interface Msg { id: number; me: boolean; text: string; wait?: boolean }

interface State {
  M: Memory; helper: 'ok' | 'auth' | 'off' | null; health: Health | null; busy: boolean; recapping: number | null;
  progress: string | null; liveAt: string | null;
  srcState: Record<string, string>; // per source while refreshing: running | done | error | queued
  userName: string; main: MainView; closed: Cat[]; source: Source | null; sel: string | null; open: string | null;
  drafts: Record<string, Draft>; draftEdits: Record<string, boolean>; explain: Record<string, Explained>;
  notifs: Notif[]; closedLog: Closed[];
  view: 'list' | 'matrix'; modal: Modal; folded: { today: boolean; side: boolean }; recapView: string | null; sideTab: SideTab; now: number; meeting: string | null; dockOpen: boolean; padOpen: boolean; msgs: Msg[]; theme: Theme; clock12: boolean; focusTodo: number;
  graphFocus?: string | null; // the entry Connections should open on (set by a "Linked to" mark), cleared once used
}

const initial: State = {
  M: demoMemory(), helper: null, health: null, busy: false, recapping: null, srcState: {}, progress: null, liveAt: null,
  notifs: tidyNotifs(), closedLog: [],
  main: (({ inbox: 'updates', today: 'needs' } as Record<string, MainView>)[store.get<string>('homi-main', 'needs')] ?? store.get<MainView>('homi-main', 'needs')), closed: store.get<Cat[]>('homi-closed', ['noise']), userName: store.get<string>('homi-name', ''), source: null, sel: null, open: null, drafts: {}, draftEdits: {}, explain: {},
  view: store.get<'list' | 'matrix'>('homi-plan-view', 'list'), modal: null, folded: store.get('homi-folded', { today: false, side: false }), recapView: null, sideTab: store.get<SideTab>('homi-side-tab', 'day'), now: Date.now(), meeting: null, dockOpen: false, padOpen: false, theme: store.get<Theme>('homi-theme', 'auto'), clock12: store.get('homi-clock12', false), focusTodo: 0,
  msgs: [{ id: 0, me: false, text: 'Ask about anything in Slack, Teams, Gmail, Calendar, Notion, Drive or Linear. I can also draft replies, add todos, set follow-ups and watch channels. I never send anything.' }],
};

export const useHomi = create<State>(() => initial);
const get = useHomi.getState, set = useHomi.setState;

// ---------- derived ----------
// Needs you = the briefing's asks, then waiting items the briefing doesn't already cover (by item_id).
// Updates = FYI, then Watched, then Noise (folded unless opened), filtered by source. `visible` is the list j/k walks.
export const UPDATES: { id: Cat; label: string }[] = [{ id: 'fyi', label: 'FYI' }, { id: 'watched', label: 'Watched' }, { id: 'noise', label: 'Noise' }];
export const uncovered = (M: Memory) => { const ids = new Set(M.recap?.waiting_on_you.map((w) => w.item_id).filter(Boolean)); return M.items.filter((i) => i.category === 'waiting' && !ids.has(i.id)); };
export const updates = (s: Pick<State, 'M' | 'source'>, cat: Cat) => s.M.items.filter((i) => i.category === cat && (!s.source || i.source === s.source));
export const visible = (s: State) => (s.main === 'needs' ? uncovered(s.M) : s.main === 'updates' ? UPDATES.flatMap((u) => (s.closed.includes(u.id) ? [] : updates(s, u.id))) : []);
export const live = () => get().M.live && get().helper === 'ok';
// Demo-mode edits: change a copy of the data, then publish it.
const editM = (fn: (M: Memory) => void) => { const M = structuredClone(get().M); fn(M); set({ M }); };

// ---------- helper connection ----------
export async function connect() {
  try { const h = await helper<Health>('/health'); set({ helper: 'ok', health: h }); }
  catch (e) { set({ helper: e instanceof AuthError ? 'auth' : 'off' }); }
  const { helper: st, health } = get();
  if (st === 'ok' && health) {
    if (health.last_run && health.last_run.at !== get().liveAt) await loadMemory().catch(() => {});
    if (health.refreshing && !get().busy) watchRefresh();
    if (health.recapping && !get().recapping) watchRecap();
    if (running()) watchAsks();
    if (jobsRunning()) watchJobs();
    // Jobs that finished while no Homi tab was watching (a voice note to import, say) are picked up here.
    if (get().M.live) announceJobs();
  }
  return get().helper;
}
// Closed entries and items (who closed what, and why) come with every memory load; older helpers just give none.
export type Closed = { at: string; kind: 'entry' | 'item' | 'todo'; key?: string; section: 'waiting' | 'where' | 'today' | 'updates' | 'plan'; what: string; who?: string; source?: string; link?: string; by: 'you' | 'homi' | 'briefing' | 'meeting'; how?: string; asked?: string; meeting?: string };
export async function loadMemory() {
  const [m, c] = await Promise.all([helper('/memory'), helper<Closed[]>('/closed?days=2').catch(() => [])]);
  set({ closedLog: Array.isArray(c) ? c : [] });
  applyMemory(m);
}
function applyMemory(m: any) {
  if (!m.last_run) return;
  const { M, drafts, explain } = mapMemory(m), s = get();
  // A draft you're editing stays as you typed it; otherwise the helper's latest draft wins.
  const keepLocal = Object.fromEntries(Object.entries(s.drafts).filter(([id]) => s.draftEdits[id]));
  set({
    M, liveAt: m.last_run.at,
    drafts: { ...drafts, ...keepLocal }, explain: { ...s.explain, ...explain },
    open: M.items.some((i) => i.id === s.open) ? s.open : null,
    sel: M.items.some((i) => i.id === s.sel) ? s.sel : null,
  });
}
// Your edits: the helper answers with the new memory, which we render.
async function edit(path: string, body: unknown) {
  try { applyMemory(await helper(path, 'POST', body)); return true; }
  catch (e) { toast.error(e instanceof TypeError ? "Couldn't reach the helper" : 'Homi refused that change'); await loadMemory().catch(() => {}); return false; }
}

// ---------- refresh ----------
// only: refresh just these sources (from the refresh menu); default all.
export async function refresh(only?: Source[]) {
  if (get().helper === 'ok') {
    // While a refresh runs, the helper queues the new request; we show those sources as queued.
    const r = await helper('/refresh', 'POST', only ? { sources: only } : {}).catch(() => null);
    if (r?.queued) set((s) => ({ srcState: { ...s.srcState, ...Object.fromEntries((only ?? SOURCES).filter((x) => s.srcState[x] !== 'running').map((x) => [x, 'queued'])) } }));
    return watchRefresh();
  }
  if (get().busy) return;
  set({ busy: true, progress: `Reading ${SOURCES.length} sources…` });
  const order = ['Calendar', 'Drive', 'Gmail', 'Linear', 'Notion', 'Slack', 'Teams'];
  for (let i = 0; i < order.length; i++) { await new Promise((r) => setTimeout(r, 450)); set({ progress: i < order.length - 1 ? `${order[i]} done · ${order.length - 1 - i} to go` : 'Writing the brief…' }); }
  await new Promise((r) => setTimeout(r, 700));
  editM((M) => { M.lastRun = new Date(); });
  set({ busy: false, progress: null });
  toast('Brief updated (demo)');
}
// Poll /status while a refresh runs; reload memory as each source lands.
let watching = false;
async function watchRefresh() {
  if (watching) return;
  watching = true;
  set({ busy: true });
  let doneSeen = 0;
  for (;;) {
    let st: any;
    try { st = await helper('/status'); } catch { break; }
    const vals = Object.values(st.sources).filter((x) => x !== 'skipped'), done = vals.filter((x) => x === 'done' || x === 'error').length;
    set({ srcState: { ...Object.fromEntries(Object.entries(st.sources as Record<string, string>).filter(([, x]) => x !== 'skipped' && x !== 'idle')), ...Object.fromEntries((st.queued || []).map((x: string) => [x, 'queued'])) } });
    set({ progress: st.step === 'combining' ? 'Writing the brief…' : vals.length === 1 ? `Reading ${cap(Object.entries(st.sources).find(([, x]) => x !== 'skipped')![0])}…` : `Reading sources · ${done}/${vals.length}` });
    if (done > doneSeen) { doneSeen = done; await loadMemory().catch(() => {}); }
    if (!st.running && !(st.queued || []).length) {
      const failed = Object.entries(st.sources).filter(([, x]) => x === 'error').map(([k]) => cap(k));
      notify(`refresh@${Date.now()}`, failed.length ? `Brief updated · ${failed.join(', ')} failed` : 'Brief updated', failed.length ? 'warn' : 'ok', { main: 'needs' }, false, 'background');
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  set({ busy: false, progress: null, srcState: {} });
  watching = false;
  await loadMemory().catch(() => {});
}

// ---------- recap (one deep Claude run over all sources; a few minutes) ----------
export async function recapNow() {
  if (get().recapping) return;
  if (!live()) { toast('Connect the helper to rebuild the briefing. This one is demo data.'); return; }
  try { await helper('/recap', 'POST'); } catch { toast.error("Couldn't reach the helper"); return; }
  watchRecap(true);
}
async function watchRecap(mine = false) {
  set({ recapping: Date.now() });
  for (;;) {
    await new Promise((r) => setTimeout(r, 4000));
    let st: any;
    try { st = await helper('/status'); } catch { break; }
    if (st.recap !== 'running') {
      notify(`recap@${Date.now()}`, st.recap === 'error' ? `Briefing failed: ${String(st.recap_error).slice(0, 90)}` : 'Briefing rebuilt', st.recap === 'error' ? 'error' : 'ok', { main: 'needs' }, false, mine ? 'asked' : 'background');
      break;
    }
  }
  set({ recapping: null });
  await loadMemory().catch(() => {});
}

// Ask about / correct one recap entry. The helper runs it in the background and keeps it as pending in memory,
// so the question survives a page refresh; we poll memory until it's answered.
export type RecapSection = 'waiting' | 'where' | 'today';
export const askId = (r: { keys?: Record<string, string[]> }, section: RecapSection, index: number) => r.keys?.[section]?.[index] ?? `${section}:${index}`;
// Also keeps polling while a draft is being saved into Slack or Gmail.
const running = () => Object.values(get().M.recap?.asks || {}).some((a) => a.status === 'running') || Object.values(get().M.recap?.notes || {}).flat().some((n) => n.draft?.saving);
let watchingAsks = false;
export async function watchAsks() {
  if (watchingAsks) return;
  watchingAsks = true;
  while (running()) {
    await new Promise((r) => setTimeout(r, 3000));
    const before = get().M.recap?.where_we_are.length, was = Object.entries(get().M.recap?.asks || {}).filter(([, a]) => a.status === 'running');
    try { await loadMemory(); } catch { break; }
    const r = get().M.recap;
    if (r && before !== undefined && r.where_we_are.length < before) toast('Removed a workstream from the briefing');
    // Each comment Homi finished answering gets a notification that opens its list.
    for (const [id, a] of was) {
      const now = r?.asks?.[id];
      if (now?.status === 'running') continue;
      // The answer goes in the notification itself. If Homi removed the entry, the notification opens the activity log (the entry is gone).
      const sec = Object.entries(r?.keys || {}).find(([, ids]) => ids.includes(id))?.[0];
      const rc = r as any, gone = (rc?.removed || []).find((x: any) => x.note?.q === a.q), ans: string = gone?.note?.a || (rc?.notes?.[id] || []).filter((n: any) => n.q === a.q).at(-1)?.a || '';
      const to: Target = gone || !sec ? { activity: true } : sec === 'today' ? { side: 'plan' } : { main: sec === 'where' ? 'streams' : 'needs' };
      notify(`ask:${id}@${a.at}`, now?.status === 'error' ? `Homi couldn't answer "${a.q.slice(0, 50)}": ${String(now.error).slice(0, 60)}`
        : `Homi: ${ans ? ans.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').slice(0, 220) : `answered "${a.q.slice(0, 60)}"`}${gone ? ' (entry removed from the briefing)' : ''}`, now?.status === 'error' ? 'error' : 'ok', to);
    }
  }
  watchingAsks = false;
}
// A post about one briefing entry, sent with its id (the index is only a fallback). If the briefing changed and the
// entry is gone, the helper answers 409 or 404: say so and show the current briefing.
async function entryPost(path: string, body: Record<string, unknown>) {
  try { const r = await helper(path, 'POST', body); if (!r?.error) return true; }
  catch (e) { if ((e as { status?: number }).status !== 404) throw e; }
  toast('That entry changed in the meantime. Showing the current briefing.');
  await loadMemory().catch(() => {});
  return false;
}
// Tick a recap entry as done (or not). Shown at once; the helper keeps it so the next recap drops the entry.
export async function recapDone(section: RecapSection, index: number, done: boolean) {
  const r = get().M.recap; if (!r) return;
  const id = askId(r, section, index), d = { ...(r.done || {}) };
  if (done) d[id] = new Date().toISOString(); else delete d[id];
  // The todo made from this entry closes or reopens with it.
  const todos = get().M.todos.map((t) => (t.recapId === id ? { ...t, done } : t));
  set({ M: { ...get().M, recap: { ...r, done: d }, todos } });
  if (!live()) return;
  try { if (await entryPost('/recap/done', { id, section, index, done })) await loadMemory(); } catch (e) { toast.error(`Couldn't save: ${String((e as Error).message).slice(0, 80)}`); }
}
export async function recapAsk(section: RecapSection, index: number, text: string) {
  if (!live()) { toast('Connect the helper to comment on the briefing. This one is demo data.'); return; }
  const r = get().M.recap; if (!r) return;
  try { if (await entryPost('/recap/ask', { id: askId(r, section, index), section, index, text })) { await loadMemory(); watchAsks(); } }
  catch (e) { toast.error(`Couldn't save: ${String((e as Error).message).slice(0, 80)}`); }
}

// ---------- background jobs (item actions, Ask, meeting prep, RSVP, voice notes) ----------
// The helper runs them and records them in memory.jobs; we poll while any run, and react once when each finishes.
// Finished jobs that were already finished when the page loaded are not announced again.
const jobsRunning = () => Object.values(get().M.jobs).some((j) => j.status === 'running');
const announced = new Set<string>(); let firstJobsLoad = true, watchingJobs = false;
function announceJobs() {
  for (const [key, j] of Object.entries(get().M.jobs)) {
    if (j.status === 'running') continue;
    const tag = `${key}@${j.done_at}`;
    if (announced.has(tag)) continue;
    announced.add(tag);
    if (j.kind === 'note' && j.status === 'done') importNote(key, j.result?.text, !firstJobsLoad); // imported once per job, even across reloads
    // Jobs that finished while no Homi tab was open go to the bell quietly; the rest also pop a toast.
    // Voice notes toast from importNote, so their notification is always quiet.
    const [text, level] = jobNotice(j), to = jobTarget(j);
    notify(tag, text, level, to, firstJobsLoad || j.kind === 'note');
  }
  firstJobsLoad = false;
}
export async function watchJobs() {
  if (watchingJobs) return;
  watchingJobs = true;
  announceJobs();
  while (jobsRunning()) {
    await new Promise((r) => setTimeout(r, 2500));
    try { await loadMemory(); } catch { break; }
    announceJobs();
  }
  watchingJobs = false;
}
async function startJob(path: string, body: unknown) {
  try { const r = await helper(path, 'POST', body); await loadMemory(); watchJobs(); return r; }
  catch (e) { toast.error(`Couldn't start that: ${String((e as Error).message).slice(0, 80)}`); return null; }
}
const ERR_LABEL: Record<string, string> = { reply: 'draft the reply', explain: 'explain that', save_draft: 'save the draft', instruct: 'do that', chat: 'answer', prep: 'prepare the meeting', rsvp: 'change your RSVP', note: 'clean up the note', notes: 'process the transcript', todo_ask: 'check that todo' };
function jobNotice(j: Job): [string, Notif['level']] {
  const M = get().M, item = M.items.find((x) => x.id === j.item)?.need, mt = M.meetings.find((x) => x.id === (j.meeting || j.target))?.title;
  const todo = M.todos.find((x) => x.id === (j as any).todo)?.text, about = (s?: string) => (s ? `: ${s.slice(0, 70)}` : '');
  if (j.status === 'error') return [`Homi couldn't ${ERR_LABEL[j.kind] || 'finish that'}${about(item || mt || todo)}. ${String(j.error).slice(0, 80)}`, 'error'];
  switch (j.kind) {
    case 'reply': return [`Reply drafted${about(item)}`, 'ok'];
    case 'explain': return [`Explained${about(item)}`, 'ok'];
    case 'instruct': return [`Homi answered${about(item)}`, 'ok'];
    case 'save_draft': return j.result?.saved ? [`Draft saved. Send it from ${j.result.note || 'the app'}.`, 'ok'] : [`Not saved: ${j.result?.note}`, 'warn'];
    case 'chat': return ['Homi answered your question', 'ok'];
    case 'todo_ask': return [`Checked your sources${about(todo)}`, 'ok'];
    case 'prep': { const sk: string[] = j.result?.skipped || []; return [`Meeting prep ready${about(mt)}${sk.length ? `. Skipped ${sk.map(cap).join(', ')}: it did not answer in time.` : ''}`, sk.length ? 'warn' : 'ok']; }
    case 'notes': return [`Meeting notes ready${about(mt)}. Waiting on you, Your work and Today are updated.`, 'ok'];
    case 'rsvp': return j.result?.ok ? [j.result.note || 'RSVP changed', 'ok'] : [`RSVP not changed: ${j.result?.note}`, 'warn'];
    case 'note': return ['Voice note cleaned up', 'ok'];
    default: return ['Homi finished', 'ok'];
  }
}
function jobTarget(j: Job): Target | undefined {
  if (j.meeting) return { meeting: j.meeting };
  if (j.item) return { item: j.item };
  if (j.kind === 'rsvp' && j.target) return get().M.meetings.some((m) => m.id === j.target) ? { meeting: j.target } : { item: j.target };
  if (j.kind === 'chat') return { dock: true };
  if (j.kind === 'todo_ask') return { side: 'plan' };
  if (j.kind === 'note') return { side: 'notes' };
}

// ---------- notifications (the bell in the top bar) ----------
// Everything Homi finishes in the background lands here, kept in this browser (newest 300), each with where it opens.
export type Target = { meeting: string } | { item: string } | { dock: true } | { main: MainView } | { side: 'plan' | 'notes' } | { activity: true };
// Three kinds: what you asked for (replies, answers, RSVPs, a briefing you rebuilt), meetings (prep, notes), and
// background (scheduled refreshes and briefings). Background ones never pop a toast or count as new unless they failed,
// and only the latest of each kind is kept, so the hourly refresh can't flood the list.
export type NotifCat = 'asked' | 'meetings' | 'background';
export interface Notif { id: string; at: string; text: string; level: 'ok' | 'warn' | 'error'; to?: Target; read?: boolean; cat?: NotifCat }
export function notifCat(n: Notif): NotifCat { return n.cat ?? (/^(refresh|recap)@/.test(n.id) ? 'background' : (n.to as { meeting?: string })?.meeting ? 'meetings' : 'asked'); }
const saveNotifs = (notifs: Notif[]) => { store.set('homi-notifs', notifs); set({ notifs }); };
export function notify(id: string, text: string, level: Notif['level'] = 'ok', to?: Target, quiet = false, cat?: NotifCat) {
  let list = store.get<Notif[]>('homi-notifs', []);
  if (list.some((n) => n.id === id)) return; // another Homi tab already has it
  const n: Notif = { id, at: new Date().toISOString(), text, level, to };
  n.cat = notifCat({ ...n, cat });
  const bg = n.cat === 'background' && level !== 'error';
  if (bg) { n.read = true; const kind = id.split('@')[0]; list = list.filter((x) => !(notifCat(x) === 'background' && x.level !== 'error' && x.id.split('@')[0] === kind)); }
  saveNotifs([n, ...list].slice(0, 300));
  if (quiet || bg) return;
  (level === 'error' ? toast.error : level === 'warn' ? toast.warning : toast.success)(text, to ? { action: { label: 'Open', onClick: () => openNotif(n) } } : undefined);
}
export function openNotif(n: Notif) {
  saveNotifs(store.get<Notif[]>('homi-notifs', []).map((x) => (x.id === n.id ? { ...x, read: true } : x)));
  const to = n.to as any;
  if (!to) return;
  if (to.meeting) openMeeting(to.meeting);
  else if (to.item) { const it = get().M.items.find((x) => x.id === to.item); if (it) showItem(it.id); else toast('That item is no longer in your inbox.'); }
  else if (to.dock) setDock(true);
  else if (to.activity) setModal('activity');
  else if (to.main) setMain(to.main);
  else if (to.side) { setSideTab(to.side); if (get().folded.side) toggleFold('side'); }
}
export const readAllNotifs = () => saveNotifs(store.get<Notif[]>('homi-notifs', []).map((x) => ({ ...x, read: true })));
// Keep the bell in step with other Homi tabs.
// On load: background ones that worked count as read and only the latest of each kind stays (cleans up lists from before the kinds existed).
function tidyNotifs() {
  const seen = new Set<string>(), list = store.get<Notif[]>('homi-notifs', []).filter((n) => {
    if (notifCat(n) !== 'background' || n.level === 'error') return true;
    const kind = n.id.split('@')[0]; if (seen.has(kind)) return false; seen.add(kind); return true;
  }).map((n) => (notifCat(n) === 'background' && n.level !== 'error' ? { ...n, read: true } : n));
  store.set('homi-notifs', list);
  return list;
}
addEventListener('storage', (e) => { if (e.key === 'homi-notifs') set({ notifs: store.get<Notif[]>('homi-notifs', []) }); });

export const jobFor = (M: Memory, key: string) => (M.jobs[key]?.status === 'running' ? M.jobs[key] : null);

// Voice notes: the cleaned text is appended to Notes (kept in this browser), once per job.
// Only voice notes recorded on THIS page are added (other tabs, other addresses and test calls to the helper are ignored).
function importNote(key: string, text: string | undefined, announce: boolean) {
  const done: string[] = store.get('homi-notes-imported', []), mine: string[] = store.get('homi-notes-mine', []);
  if (done.includes(key) || !mine.includes(key)) return;
  store.set('homi-notes-imported', [...done, key].slice(-100));
  if (text?.trim()) appendNote(text);
  else if (announce) toast("Nothing worth keeping in that voice note, so Notes wasn't changed.");
}
// Notes: a list of entries in this browser, each with the time it was added. The old single text box becomes
// the first entry ("Earlier") the first time this runs.
export interface NoteEntry { id: string; text: string; at: string | null; voice?: boolean }
export function getNotes(): NoteEntry[] {
  let n = store.get<NoteEntry[] | null>('homi-notes', null);
  if (!n) { const old: string = store.get('homi-pad-text', ''); n = old.trim() ? [{ id: 'n' + Date.now(), text: old.trim(), at: null }] : []; store.set('homi-notes', n); }
  return n;
}
export function setNotes(n: NoteEntry[]) { store.set('homi-notes', n); dispatchEvent(new CustomEvent('homi-notes')); }
export function addNote(text: string, voice = false) {
  if (!text.trim()) return;
  setNotes([{ id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), text: text.trim(), at: new Date().toISOString(), voice }, ...getNotes()]);
}
export function appendNote(text: string) {
  addNote(text, true);
  toast.success('Voice note added to Notes');
}
export async function cleanVoiceNote(raw: string) {
  if (!raw.trim()) return;
  if (!live()) { appendNote(raw); return; }
  const r = await startJob('/notes/clean', { text: raw });
  if (r?.job) store.set('homi-notes-mine', [...store.get<string[]>('homi-notes-mine', []), r.job].slice(-100));
}

// ---------- RSVP (only when you click Yes / Maybe / No) ----------
export async function rsvp(target: string, response: 'accepted' | 'tentative' | 'declined', kind: 'meetings' | 'items') {
  if (!live()) { toast(`RSVP ${response} (demo)`); return; }
  await startJob(`/${kind}/${encodeURIComponent(target)}/rsvp`, { response });
}

// ---------- meetings ----------
export const openMeeting = (meeting: string | null) => set({ meeting });
// Prepare me: one Claude run over all sources for this meeting (1–3 min). Cached for the day by the helper.
// Pasted meeting transcript → notes (background job; kept with the meeting, read by the next recap and prep).
export async function processTranscript(id: string, text: string) {
  if (!live()) { toast('Connect the helper to process a transcript. This is demo data.'); return false; }
  return !!(await startJob(`/meetings/${encodeURIComponent(id)}/notes`, { text }));
}
export async function prepMeeting(id: string, force = false) {
  if (jobFor(get().M, `prep:${id}`)) return;
  if (!live()) { if (force) toast('Connect the helper for real meeting prep. This is demo data.'); return; }
  await startJob(`/meetings/${encodeURIComponent(id)}/prep`, { force });
}

// ---------- inbox ----------
// Fold or unfold one Updates section (FYI, Watched, Noise); remembered. Noise starts folded.
// Your name from the helper's config, kept locally so the greeting shows it before the helper answers.
export const setUserName = (name: string) => { store.set('homi-name', name || ''); useHomi.setState({ userName: name || '' }); };
export const toggleSection = (c: Cat) => { const closed = get().closed.includes(c) ? get().closed.filter((x) => x !== c) : [...get().closed, c]; store.set('homi-closed', closed); set({ closed }); };
export const pickSource = (src: Source | null) => set((s) => ({ source: !src || s.source === src ? null : src, open: null, sel: null }));
export const toggleOpen = (id: string) => set((s) => ({ sel: id, open: s.open === id ? null : id }));
const openItem = (id: string) => set({ open: id, sel: id });

// Item actions run as background jobs in the helper; the result lands on the item (draft, explanation).
function itemJob(item: Item, body: Record<string, unknown>) {
  if (jobFor(get().M, `item:${item.id}`)) return;
  openItem(item.id);
  startJob(`/items/${encodeURIComponent(item.id)}/action`, body);
}
export function reply(item: Item, tone: Tone, force = false) {
  if (!live()) { openItem(item.id); set((s) => ({ drafts: { ...s.drafts, [item.id]: { tone, text: demoDraft(item, tone) } } })); return; }
  set((s) => ({ draftEdits: { ...s.draftEdits, [item.id]: false } }));
  itemJob(item, { action: 'reply', tone, force });
}
export const setDraftText = (id: string, text: string) => set((s) => ({ drafts: { ...s.drafts, [id]: { ...s.drafts[id], text } }, draftEdits: { ...s.draftEdits, [id]: true } }));
export function explain(item: Item, force = false) {
  if (get().explain[item.id] && !force) { openItem(item.id); return; } // already explained: reuse it
  if (!live()) {
    openItem(item.id);
    set((s) => ({ explain: { ...s.explain, [item.id]: [['Background', item.soFar], ['Positions', '(demo) The team favours shipping today; one minor known issue.'], ['Open questions', '(demo) Rollback plan if the export bug is worse than expected?'], ['Expected from you', item.next]] } }));
    return;
  }
  itemJob(item, { action: 'explain', force });
}
export function saveDraft(item: Item) {
  const app = item.source === 'gmail' ? 'Gmail' : 'Slack', d = get().drafts[item.id];
  if (!d) return;
  if (!live()) { toast(`Saved as a ${app} draft (demo)`); return; }
  set((s) => ({ draftEdits: { ...s.draftEdits, [item.id]: false } }));
  itemJob(item, { action: 'save_draft', text: d.text });
}
// A comment on an inbox item, same rule as briefing entries and todos: plain text is kept, @homi asks Homi (answer lands in the thread).
export function commentItem(item: Item, text: string) {
  if (live()) { if (asksHomi(text)) itemJob(item, { action: 'instruct', instruction: text }); else edit(`/items/${encodeURIComponent(item.id)}/action`, { action: 'comment', text }).then(() => loadMemory()); return; }
  if (asksHomi(text)) { toast('Connect the helper to ask Homi. This is demo data.'); return; }
  editM((M) => { const x = M.items.find((y) => y.id === item.id); if (x) x.comments = [...(x.comments || []), { q: text, a: '', at: new Date().toISOString() }]; });
}
export async function makeTodo(item: Item) {
  if (!live()) {
    editM((M) => M.todos.splice(Math.max(0, M.todos.findIndex((t) => !t.top)), 0, { id: 't' + Date.now(), text: item.need, imp: item.urgent ? 5 : 3, eff: 2, by: 'claude', target: item.urgent ? 'today' : null }));
    toast('Added to your plan'); return;
  }
  try { await act(item.id, { action: 'todo' }); await loadMemory(); toast('Added to your plan'); } catch (e) { toast.error((e as Error).message); }
}
export function dismiss(item: Item) {
  const s = get(), vis = visible(s), vi = vis.findIndex((x) => x.id === item.id), idx = s.M.items.findIndex((x) => x.id === item.id);
  editM((M) => M.items.splice(idx, 1));
  const rest = visible(get());
  set({ open: s.open === item.id ? null : s.open, sel: rest[Math.min(vi, rest.length - 1)]?.id ?? null });
  if (live()) act(item.id, { action: 'dismiss' }).catch(() => { toast.error("Couldn't save the dismiss"); loadMemory(); });
  toast('Dismissed', { action: { label: 'Undo', onClick: () => {
    if (live()) act(item.id, { action: 'undismiss' }).then(loadMemory);
    else editM((M) => M.items.splice(idx, 0, item));
  } } });
}

// ---------- todos, plan, follow-ups ----------
export function setDone(t: Todo, done: boolean) {
  // Shown at once, recap tick included (the helper does the same and is reloaded after).
  editM((M) => {
    const x = M.todos.find((y) => y.id === t.id); if (x) x.done = done;
    if (t.recapId && M.recap) { const d = { ...(M.recap.done || {}) }; if (done) d[t.recapId] = new Date().toISOString(); else delete d[t.recapId]; M.recap.done = d; }
  });
  if (live()) edit('/todos', { op: 'update', id: t.id, done });
}
export function closeTodo(t: Todo) { setDone(t, true); toast(`Done: ${unlink(t.text)}`, { action: { label: 'Undo', onClick: () => setDone(t, false) } }); }
export function removeTodo(t: Todo) {
  if (live()) { edit('/todos', { op: 'delete', id: t.id }); toast('Deleted', { action: { label: 'Undo', onClick: () => edit('/todos', { op: 'restore', id: t.id }) } }); return; }
  const i = get().M.todos.findIndex((x) => x.id === t.id);
  editM((M) => M.todos.splice(i, 1));
  toast('Deleted', { action: { label: 'Undo', onClick: () => editM((M) => M.todos.splice(i, 0, t)) } });
}
export function toggleTop(t: Todo) {
  const ids = get().M.todos.filter((x) => x.top && !x.done).map((x) => x.id), next = t.top ? ids.filter((x) => x !== t.id) : [...ids, t.id];
  if (next.length > 3) { toast('Top 3 is full. Unstar one first.'); return; }
  if (live()) edit('/plan', { top3: next }); else editM((M) => { const x = M.todos.find((y) => y.id === t.id); if (x) x.top = !x.top; });
}
// A comment on a todo. Plain text is just saved; text with @homi starts a background check (answer lands in the thread).
export const asksHomi = (text: string) => /@homi\b/i.test(text);
export function commentTodo(t: Todo, text: string) {
  if (live()) { if (asksHomi(text)) startJob(`/todos/${encodeURIComponent(t.id)}/ask`, { text }); else edit('/todos', { op: 'comment', id: t.id, text }); return; }
  if (asksHomi(text)) { toast('Connect the helper to ask Homi. This is demo data.'); return; }
  editM((M) => { const x = M.todos.find((y) => y.id === t.id); if (x) x.comments = [...(x.comments || []), { q: text, a: '', at: new Date().toISOString() }]; });
}
export function keepTodo(t: Todo) {
  if (live()) edit('/todos', { op: 'touch', id: t.id }); else editM((M) => { const x = M.todos.find((y) => y.id === t.id); if (x) x.stale = false; });
}
// Add a recap step to the plan (links stripped; skipped if the same todo is already open).
// The todo text a recap entry becomes (links stripped; the helper keeps the first 300 characters).
// Todo text keeps its [label](url) links (Plan shows them); comparisons ignore them.
export const planText = (t: string) => t.trim().slice(0, 600);
const unlink = (t: string) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
const bare = (t: string) => unlink(t).toLowerCase();
// Is this recap entry already in Plan (open or done)? By the entry's id when it has one, else by text.
export const inPlan = (M: Memory, t: string, ref?: string) => M.todos.some((x) => (ref && x.recapId === ref) || bare(x.text) === bare(t));
export type PlanEntry = string | { text: string; ref?: string };
export function addToPlan(entries: PlanEntry[]) {
  const M = get().M;
  const fresh = entries.map((e) => (typeof e === 'string' ? { text: e } : e)).map((e) => ({ ...e, text: planText(e.text) })).filter((e) => e.text && !inPlan(M, e.text, e.ref));
  fresh.forEach((e) => addTodo(e.text, e.ref));
  toast(fresh.length ? `Added ${fresh.length} to your plan` : 'Already in your plan');
}
// ref: the recap entry the todo comes from, so closing either one closes the other.
export function addTodo(text: string, ref?: string) {
  if (live()) edit('/todos', { op: 'add', text, recap_id: ref });
  else editM((M) => M.todos.push({ id: 't' + Date.now(), text, imp: 3, eff: 2, by: 'me', recapId: ref ?? null }));
}
// Move a todo to a day (YYYY-MM-DD) or to no date. Shown at once; the helper keeps it.
export function setTarget(t: Todo, date: string | null) {
  const day = new Date().toLocaleDateString('en-CA');
  editM((M) => { const x = M.todos.find((y) => y.id === t.id); if (x) { x.date = date; x.target = !date ? null : date < day ? 'overdue' : date === day ? 'today' : date; } });
  if (live()) edit('/todos', { op: 'update', id: t.id, target_date: date });
}
export function tidyTodos() {
  if (!live()) { toast('Connect the helper to merge duplicates. This is demo data.'); return; }
  startJob('/todos/tidy', {});
}
export function rescore(t: Todo, imp: number, eff: number, save: boolean) {
  editM((M) => { const x = M.todos.find((y) => y.id === t.id); if (x) Object.assign(x, { imp, eff, scoredBy: 'me' }); });
  if (!save) return;
  if (live()) edit('/todos', { op: 'update', id: t.id, importance: imp, effort: eff });
  toast(`Re-scored "${t.text}". Homi won't change it.`);
}
export function dismissFollowup(id: string) {
  if (live()) edit('/followups', { op: 'dismiss', id }); else editM((M) => { M.followups = M.followups.filter((f) => f.id !== id); });
}

// ---------- chat ----------
let msgId = 1;
function addMsg(text: string, me: boolean, wait = false) { const id = msgId++; set((s) => ({ msgs: [...s.msgs, { id, me, text, wait }] })); return id; }
// Ask: live, the conversation is kept by the helper (memory.chat_log) and answered as a background job.
export async function chatSend(text: string) {
  set({ dockOpen: true });
  if (live()) {
    if (jobFor(get().M, 'chat')) { toast('Homi is still answering your last question.'); return; }
    editM((M) => { M.chat = [...M.chat, { me: true, text, at: new Date().toISOString() }]; }); // shows at once; the helper's copy replaces it
    await startJob('/chat', { text });
    return;
  }
  addMsg(text, true);
  await new Promise((r) => setTimeout(r, 450));
  const add = text.match(/^add todo (.+)/i), watch = text.match(/^watch (#\S+)/i);
  if (add) { addTodo(add[1]); addMsg(`Added "${add[1]}" to your plan.`, false); }
  else if (watch) addMsg(`Watching ${watch[1]}. Everything there will show under Watched.`, false);
  else addMsg("(demo) Connect the helper and I'll answer this from Slack, Teams, Gmail, Calendar, Notion, Drive and Linear.", false);
}
export async function continueInClaude() {
  if (!live()) { toast('Connect the helper first'); return; }
  const c = await helper('/continue').catch(() => ({}) as any);
  if (!c.command) { toast('Ask Homi something first. Then you can continue that conversation in Claude.'); return; }
  await navigator.clipboard.writeText(c.command).catch(() => {});
  toast.success("Copied. Paste it in Terminal to continue today's conversation in Claude Code.");
}

// ---------- ui ----------
export const setModal = (modal: Modal) => set({ modal });
export const setDock = (dockOpen: boolean) => set({ dockOpen });
export const setPad = (padOpen: boolean) => set({ padOpen });
export const setView = (view: 'list' | 'matrix') => { store.set('homi-plan-view', view); set({ view }); };
export type SideTab = 'day' | 'plan' | 'notes';
export const setSideTab = (sideTab: SideTab) => { store.set('homi-side-tab', sideTab); set({ sideTab }); };
// The priority matrix (key m): the Plan tab in Matrix view, opening its column if it was folded.
export function showMatrix() { setSideTab('plan'); setView('matrix'); if (get().folded.side) toggleFold('side'); }
// Key n: the Plan tab's quick add, opening the tab and its column if needed. PlanList focuses it and clears the flag.
export function focusNewTodo() { setSideTab('plan'); if (get().folded.side) toggleFold('side'); set((s) => ({ view: 'list', focusTodo: s.focusTodo + 1 })); }
export function setTheme(theme: Theme) { store.set('homi-theme', theme); set({ theme }); }
export function setClock12(clock12: boolean) { store.set('homi-clock12', clock12); set({ clock12 }); }
export function setMain(main: MainView) { store.set('homi-main', main); set({ main }); }
// Show one inbox item opened: a waiting one under Needs you (inline under its briefing entry if it has one), others in Updates.
export function showItem(id: string) {
  const it = get().M.items.find((i) => i.id === id); if (!it) return;
  setMain(it.category === 'waiting' ? 'needs' : 'updates');
  set({ source: null, open: id, sel: id, closed: get().closed.filter((c) => c !== it.category) });
}
// Key \\ : fold both side columns (focus on the Brief), or open both if they are already folded.
export function toggleFoldAll() { const f = get().folded, v = !(f.today && f.side), folded = { today: v, side: v }; store.set('homi-folded', folded); set({ folded }); }
// Show an earlier recap (its ISO time), or null for the latest.
export function viewRecap(at: string | null) { set({ recapView: at }); }
// Fold the Today column or the Plan + Notes column into a slim rail of icons (wide screens only), or open it again.
export function toggleFold(col: 'today' | 'side') { const folded = { ...get().folded, [col]: !get().folded[col] }; store.set('homi-folded', folded); set({ folded }); }
export const isDark = (t: Theme) => t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
export function saveToken(token: string) { store.set('homi-token', token.trim()); return connect(); }
export const waitingCounts = (M: Memory) => Object.fromEntries(SOURCES.map((s) => [s, M.items.filter((i) => i.category === 'waiting' && i.source === s).length])) as Record<Source, number>;

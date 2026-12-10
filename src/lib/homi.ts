// Types, the helper API (127.0.0.1:4848) and the memory.json → page mapping. Demo data lives in demo.ts.
export const SOURCES = ['slack', 'gmail', 'calendar', 'notion', 'drive', 'linear', 'teams', 'gitlab'] as const;
export type Source = (typeof SOURCES)[number];
export type Cat = 'waiting' | 'fyi' | 'watched' | 'noise';
export type Tone = 'short' | 'friendly' | 'detailed';

export type Kind = 'request' | 'approval' | 'review' | 'decision' | 'proposal' | 'commitment_mine' | 'commitment_theirs' | 'blocker' | 'risk' | 'deadline' | 'incident' | 'update';
export interface Item { id: string; source: Source; category: Cat; kind?: Kind; who: string; where: string; age: string; need: string; due?: string | null; urgent?: boolean; soFar: string; next: string; link?: string; people?: string[]; at?: string; comments?: { q: string; a: string; at: string }[] }
export interface Meeting { id: string; start: Date; end: Date; title: string; link?: string | null; prep: string; organizer?: string; attendees?: string[]; response?: string; description?: string; event_link?: string; removed?: boolean }
// A prep point: older preps are plain strings; newer ones carry their citations.
export type PrepPoint = string | { text: string; sources: { title: string; url: string }[] };
export interface Prep { at: string; skipped?: string[]; purpose: string; your_role: string; outcome: string; context: PrepPoint[]; decided: PrepPoint[]; open: PrepPoint[]; tell: PrepPoint[]; ask: PrepPoint[]; gather: PrepPoint[]; risks: PrepPoint[]; links: { title: string; url: string }[] }
// Notes Homi made from a meeting transcript Som pasted.
export interface MeetingNotes { earlier?: Omit<MeetingNotes, 'earlier'>[]; at: string; skipped?: string[]; title: string; start: string; link?: string | null; summary: string[]; decisions: string[]; open: string[]; my_actions: { todo: string; due: string | null }[]; others_actions: { who: string; what: string; due: string | null }[] }
export interface Todo { id: string; doneAt?: string | null; text: string; recapId?: string | null; imp: number; eff: number; by: 'me' | 'claude'; from?: string | null; fromWho?: string; created?: string; date?: string | null; merged?: { text: string; from_who?: string }[]; done?: boolean; top?: boolean; target?: string | null; looksDone?: string; stale?: boolean; scoredBy?: 'me' | 'claude'; comments?: { q: string; a: string; at: string }[] }
export interface Followup { id: string; what: string; at: string; status: 'pending' | 'nudge'; note: string | null; item_id: string | null }
export interface Recap {
  at: Date; window: string; sources_checked: string[]; sources_missing: { source: string; note: string }[]; headline: string;
  where_we_are: { project: string; todo?: string; status?: 'blocked' | 'at_risk' | 'needs_you' | 'on_track' | 'fyi'; summary?: string; points: string[] }[]; waiting_on_you: { who: string; when: string; ask: string; source: Source; link: string; item_id: string | null; todo?: string; stream?: string | null; where?: string | null }[];
  today: string[]; today_todos?: string[]; offer: string | null; kind?: string; spoken?: string;
  // What this recap removed from the previous one, and why.
  done?: Record<string, string>; // entry id → when Som ticked it
  merged_notes?: { title: string; at: string }[]; // meeting notes folded into this recap after it was written
  dropped?: { section: 'waiting' | 'where' | 'today'; what: string; reason: string }[];
  notes?: Record<string, { q: string; a: string; at: string; action: string; draft?: { to: string; text: string; saving?: boolean; saved?: string; error?: string | null } }[]>;
  keys?: Record<'waiting' | 'where' | 'today', string[]>;
  asks?: Record<string, { q: string; at: string; status: 'running' | 'error'; error?: string }>;
  updated?: Record<string, string>;
}
export interface Job { kind: string; status: 'running' | 'done' | 'error'; at: string; done_at?: string; label?: string; q?: string; item?: string; meeting?: string; target?: string; response?: string; result?: any; error?: string }
export interface ChatEntry { me: boolean; text: string; at: string }
export interface Memory { live: boolean; jobs: Record<string, Job>; chat: ChatEntry[]; sourceAt: Partial<Record<Source, Date>>; recap: Recap | null; recapHistory: Recap[]; meetingPrep: Record<string, Prep>; meetingNotes: Record<string, MeetingNotes>; summary: string; since: Date | null; wrapup: string | null; sourceStatus: Partial<Record<Source, string>>; lastRun: Date; meetings: Meeting[]; items: Item[]; todos: Todo[]; followups: Followup[] }
export interface Draft { tone: Tone; text: string; saved_to?: string | null }
export type Explained = [string, string][];
export interface Health { ok: boolean; version: string; last_run: { at: string; kind: string; sources: Record<string, string> } | null; refreshing: boolean; recapping?: boolean }

export const SOURCE_NAME: Record<Source, string> = { slack: 'Slack', gmail: 'Gmail', calendar: 'Calendar', notion: 'Notion', drive: 'Drive', linear: 'Linear', teams: 'Teams', gitlab: 'GitLab' };
export const LOGO: Record<Source, string> = { slack: 'brands/slack.svg', gmail: 'brands/gmail.svg', calendar: 'brands/googlecalendar.svg', notion: 'brands/notion.svg', drive: 'brands/googledrive.svg', linear: 'brands/linear.svg', teams: 'brands/teams.svg', gitlab: 'brands/gitlab.svg' };
// https://linear.app/<workspace>/issue/ and the team keys (TRA, ENG…) from Linear links Homi has seen, so bare IDs like TRA-163 can be linked.
// Every link anywhere in memory (items, recap, todos, notes, meeting prep…), scanned once per memory snapshot,
// so a bare "TRA-163" or "MR !795" is linked wherever it shows, not only next to the item that carried its URL.
// ponytail: an MR number seen in two GitLab projects links to the first one found.
type LinkIndex = { linear: { base: string; keys: Set<string> } | null; refs: Map<string, string> };
const scanned = new WeakMap<object, LinkIndex>();
export function linkIndex(M: object): LinkIndex {
  let v = scanned.get(M); if (v) return v;
  let base: string | null = null; const keys = new Set<string>(), refs = new Map<string, string>();
  for (const u of JSON.stringify(M).match(/https?:\/\/[^\s"\\<>()[\]]+/g) ?? []) {
    const li = u.match(/^(https:\/\/linear\.app\/[^/]+\/issue\/)([A-Za-z][A-Za-z0-9]*)-(\d+)/);
    if (li) { base ||= li[1]; keys.add(li[2].toUpperCase()); if (!refs.has(`${li[2].toUpperCase()}-${li[3]}`)) refs.set(`${li[2].toUpperCase()}-${li[3]}`, u); }
    const mr = u.match(/\/merge_requests\/(\d+)/); if (mr && !refs.has(`MR${mr[1]}`)) refs.set(`MR${mr[1]}`, u);
  }
  scanned.set(M, v = { linear: base ? { base, keys } : null, refs });
  return v;
}
export const linearInfo = (M: object) => linkIndex(M).linear;
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const hm = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
export const mins = (ms: number) => Math.max(0, Math.round(ms / 60000));

export const store = {
  get<T>(k: string, d: T): T { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};

// ---------- Helper API ----------
const HELPER = 'http://127.0.0.1:4848';
export class AuthError extends Error {}
// Design work only (npm run dev): with localStorage "homi-stub" set to true, read a local copy of memory
// (.stub/memory.json, git-ignored) instead of the helper, so the page shows real data without a token. Removed from builds.
async function stub(path: string, method: string): Promise<any> {
  const mem = await (await fetch('/.stub/memory.json', { cache: 'no-store' })).json();
  if (path === '/memory') return mem;
  if (path === '/health') return { ok: true, version: 'stub', last_run: mem.last_run, refreshing: false, recapping: false };
  if (path === '/status') return { running: false, sources: {}, queued: [], errors: {}, recap: 'idle' };
  if (path === '/closed') return fetch('/.stub/closed.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => []);
  if (path === '/activity') return fetch('/.stub/activity.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => []);
  return method === 'GET' ? {} : mem;
}
export async function helper<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (import.meta.env.DEV && store.get('homi-stub', false)) return stub(path.split('?')[0], method);
  const r = await fetch(HELPER + path, {
    method, cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body),
    headers: { Authorization: `Bearer ${store.get('homi-token', '')}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
  });
  if (r.status === 409) return r.json();
  if (r.status === 401 || r.status === 403) throw new AuthError('auth');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `helper ${r.status}`), { status: r.status });
  return j;
}
// A file from the helper (the briefing's voice), as a blob.
export async function helperBlob(path: string): Promise<Blob> {
  const r = await fetch(HELPER + path, { cache: 'no-store', headers: { Authorization: `Bearer ${store.get('homi-token', '')}` } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `helper ${r.status}`);
  return r.blob();
}
export const act = (id: string, body: Record<string, unknown>) => helper(`/items/${encodeURIComponent(id)}/action`, 'POST', body);

// ---------- memory.json → page shape ----------
const ago = (iso: string) => { const m = mins(Date.now() - Date.parse(iso)); return isNaN(m) ? '' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
const CAT: Record<string, Cat> = { waiting_on_you: 'waiting', fyi: 'fyi', watched: 'watched', noise: 'noise' };
export const explainRows = (e: any): Explained => [['Background', e.background], ['Positions', e.positions], ['Open questions', e.open_questions], ['Expected from you', e.expected]];

export function mapMemory(m: any): { M: Memory; drafts: Record<string, Draft>; explain: Record<string, Explained> } {
  const day = new Date().toLocaleDateString('en-CA'), top = new Set<string>(m.plan?.top3 || []);
  const drafts: Record<string, Draft> = {}, explain: Record<string, Explained> = {};
  for (const i of m.items) { if (i.draft) drafts[i.id] = { ...i.draft }; if (i.explain) explain[i.id] = explainRows(i.explain); }
  return {
    drafts, explain,
    M: {
      live: true,
      recap: m.recap ? { ...m.recap, at: new Date(m.recap.at) } : null,
      recapHistory: (m.recap_history || []).map((x: any) => ({ ...x, at: new Date(x.at) })),
      sourceAt: Object.fromEntries(Object.entries(m.cursors || {}).map(([k, v]) => [k, new Date(v as string)])),
      meetingPrep: m.meeting_prep || {},
      meetingNotes: m.meeting_notes || {},
      jobs: m.jobs || {},
      chat: m.chat_log || [],
      summary: m.summary || 'No summary yet.',
      since: m.day_since ? new Date(m.day_since) : null,
      wrapup: m.wrapup || null,
      sourceStatus: m.last_run.sources || {},
      lastRun: new Date(m.last_run.at),
      meetings: m.meetings.map((x: any) => ({ ...x, start: new Date(x.start), end: new Date(x.end || x.start) })),
      items: m.items.filter((i: any) => i.status === 'open').sort((a: any, b: any) => (b.last_activity || '').localeCompare(a.last_activity || '')).map((i: any) => ({
        id: i.id, source: i.source, category: CAT[i.category] || 'fyi', kind: i.kind, who: i.people?.[0] || i.where, where: i.where, age: ago(i.last_activity), people: i.people || [], at: i.last_activity,
        need: i.title, due: i.due, urgent: i.urgent, soFar: i.so_far, next: i.next, link: i.link, comments: i.comments || [] })),
      todos: m.todos.filter((t: any) => !t.deleted).map((t: any) => ({ id: t.id, text: t.text, recapId: t.recap_id ?? null, imp: t.importance, eff: t.effort, by: t.created_by, done: t.done, top: top.has(t.id),
        doneAt: t.done_at || null, from: t.source_item ? String(t.source_item).split(':')[0] : t.recap_id ? 'briefing' : null, fromWho: t.from_who || m.items.find((i: any) => i.id === t.source_item)?.people?.[0] || '', created: t.created, date: t.target_date ?? null, merged: t.merged || [],
        target: !t.target_date ? null : t.target_date < day ? 'overdue' : t.target_date === day ? 'today' : t.target_date,
        looksDone: t.looks_done?.reason, stale: Date.now() - Date.parse(t.last_touched) > 3 * 864e5, scoredBy: t.scored_by, comments: t.comments || [] })),
      followups: (m.followups || []).filter((f: any) => f.status === 'pending' || f.status === 'nudge'),
    },
  };
}

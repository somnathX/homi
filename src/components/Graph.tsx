// Connections: how your work fits together. Briefing entries, inbox items, todos and meeting preps are joined by
//   · the links they share (the same Linear issue, MR, Slack thread, doc…),
//   · the people they involve (Alex, Priya…), and
//   · the workstream an ask belongs to (the briefing tags each ask with one).
// Two views: Clusters (each connected group as one readable card) and Map (the graph). Click to hop, drag chips to
// arrange (remembered), search, arrow keys to walk, act from the side panel. A tab in the Brief; "Linked to N" on an
// entry opens the Map on it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowSquareOut, ArrowsIn, ArrowCounterClockwise, CalendarBlank, Check, CornersIn, CornersOut, Graph as GraphIcon, GridFour, Hourglass, Kanban, LinkSimple, ListChecks, MagnifyingGlass,
  Minus, PaperPlaneRight, Plus, Sun, Tray, User, X, type Icon } from '@phosphor-icons/react';
import { hostLabel, LINK_LOGO } from '@/components/bits';
import { LOGO, SOURCES, store, type Item, type Memory, type Source, type Todo } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { addToPlan, askId, dismiss, inPlan, makeTodo, openMeeting, recapAsk, recapDone, reply, setDone, setMain, setSideTab, showItem, toggleFold, toggleFoldAll, useHomi, type RecapSection } from '@/store';

type Group = 'waiting' | 'where' | 'today' | 'item' | 'todo' | 'meeting';
type Kind = 'entry' | 'link' | 'person';
type Tone = 'danger' | 'warning' | 'brand' | 'success' | 'muted';
type Tag = { text: string; tone: Tone };
type Ref = { t: 'recap'; section: RecapSection; index: number; todo: string } | { t: 'item'; item: Item } | { t: 'todo'; todo: Todo } | { t: 'meeting'; id: string };
type Node = { id: string; kind: Kind; group?: Group; label: string; sub?: string; url?: string; logo?: string; tag?: Tag; fresh?: boolean; stale?: boolean; ref?: Ref; go?: () => void; comp: number; x: number; y: number; w: number; h: number };
type EdgeKind = 'link' | 'person' | 'stream';
type Edge = [string, string, EdgeKind];
const GROUP: Record<Group, { name: string; color: string; icon: Icon }> = {
  waiting: { name: 'Waiting on you', color: 'var(--color-warning)', icon: Hourglass },
  where: { name: 'Your work', color: 'var(--color-brand)', icon: Kanban },
  today: { name: 'Today', color: 'var(--color-success)', icon: Sun },
  item: { name: 'Inbox', color: 'var(--color-muted-foreground)', icon: Tray },
  todo: { name: 'Plan', color: 'var(--color-foreground)', icon: ListChecks },
  meeting: { name: 'Meetings', color: 'var(--color-violet)', icon: CalendarBlank },
};
const TONE: Record<Tone, { bg: string; fg: string }> = {
  danger: { bg: 'var(--color-danger-soft)', fg: 'var(--color-danger-ink)' }, warning: { bg: 'var(--color-warning-soft)', fg: 'var(--color-warning-ink)' },
  brand: { bg: 'var(--color-brand-soft)', fg: 'var(--color-brand-ink)' }, success: { bg: 'var(--color-success-soft)', fg: 'var(--color-success-ink)' },
  muted: { bg: 'var(--color-muted)', fg: 'var(--color-muted-foreground)' },
};
const STATUS: Record<string, Tag> = { blocked: { text: 'Blocked', tone: 'danger' }, at_risk: { text: 'At risk', tone: 'warning' }, needs_you: { text: 'Needs you', tone: 'brand' }, on_track: { text: 'On track', tone: 'success' } };

const MD = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
// One key per thing a link points at, so two links to the same issue, MR or Slack thread meet in one chip.
export function linkKey(u: string) {
  const li = u.match(/linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/); if (li) return `linear:${li[1].toUpperCase()}`;
  const sl = u.match(/slack\.com\/archives\/(\w+)\/p(\d+)/); if (sl) { const t = u.match(/thread_ts=([\d.]+)/); return `slack:${sl[1]}:${t ? t[1].replace('.', '') : sl[2]}`; }
  const gl = u.match(/^https?:\/\/([^/]*gitlab[^/]*\/.+?\/-\/(?:merge_requests|issues)\/\d+)/); if (gl) return `gitlab:${gl[1]}`;
  const gd = u.match(/google\.com\/.*\/d\/([\w-]+)/); if (gd) return `gdoc:${gd[1]}`;
  if (u.includes('mail.google.com')) return u;
  try { const x = new URL(u); return x.origin + x.pathname.replace(/\/$/, ''); } catch { return u; }
}
// A link with no name of its own gets what it is: "Slack thread", not just "Slack".
const KIND: Record<string, string> = { Slack: 'Slack thread', Teams: 'Teams chat', Gmail: 'Email', Calendar: 'Calendar event', Notion: 'Notion page', Drive: 'Drive file', GitLab: 'GitLab', GitHub: 'GitHub', source: 'Link' };
const GENERIC = new Set(Object.values(KIND));
const refLabel = (u: string) => u.match(/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/)?.[1].toUpperCase() || (u.match(/merge_requests\/(\d+)/) ? `MR !${u.match(/merge_requests\/(\d+)/)![1]}` : KIND[hostLabel(u)] || 'Link');
const plain = (s: string) => s.replace(MD, '$1');
const short = (s: string, n = 30) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const isSource = (s?: string | null): s is Source => !!s && (SOURCES as readonly string[]).includes(s);
const invert = (src?: string) => !!src && /linear|notion/.test(src); // black logos need flipping in dark mode
// People: "Alex Morgan (Acme)" and "alex morgan" are one person. Channels, bots and you are not people here.
const personName = (s: string) => s.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
const personKey = (s: string) => `person:${personName(s).toLowerCase()}`;
const NOT_PEOPLE = /^(#|som\b|you\b|me\b|dev team|team\b|.*\bbot\b|github|gitlab|jira|linear|notion|google|calendar|slack)/i;
const splitPeople = (s?: string | null) => (s || '').split(/\s*(?:\/|,|&|\band\b)\s*/).map(personName).filter((p) => p.length > 1 && !NOT_PEOPLE.test(p) && !p.includes('@'));
const initials = (s: string) => s.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

// Text width for chip sizing, measured with the page font (falls back to a rough guess).
let ctx: CanvasRenderingContext2D | null = null;
const textW = (s: string, px: number, weight = 500) => {
  ctx ||= document.createElement('canvas').getContext('2d');
  if (!ctx) return s.length * px * 0.55;
  ctx.font = `${weight} ${px}px "Inter Variable", Inter, system-ui, sans-serif`;
  return ctx.measureText(s).width;
};
const ENTRY = { h: 34, label: 24 }, HUB = { h: 24, label: 18 };
const tagW = (t?: Tag) => (t ? textW(t.text, 10, 600) + 12 + 6 : 0);
const sizeOf = (n: Pick<Node, 'kind' | 'label' | 'tag' | 'logo'>) => n.kind !== 'entry'
  ? { w: 8 + (n.kind === 'person' ? 18 : 14) + 5 + textW(short(n.label, HUB.label), 11) + tagW(n.tag) + 9, h: HUB.h }
  : { w: 5 + 24 + 8 + textW(short(n.label, ENTRY.label), 12) + (n.logo ? 20 : 0) + tagW(n.tag) + 12, h: ENTRY.h };

type Opts = { shared: boolean; people: boolean; hidden: Set<string> };
// Everything connected → nodes, edges and connected groups (no positions yet).
export function connections(M: Memory, o: Opts): { nodes: Node[]; edges: Edge[]; counts: Record<string, number>; comps: number } {
  type Thing = { id: string; group: Group; label: string; sub?: string; logo?: string; tag?: Tag; fresh?: boolean; stale?: boolean; ref: Ref; texts: string[]; urls: string[]; people: string[]; stream?: string | null; go: () => void };
  const things: Thing[] = [], r = M.recap, now = Date.now(), since = r ? +r.at : now - 864e5, day = 864e5;
  const toBrief = (main: 'needs' | 'streams') => () => setMain(main);
  const upd = (section: RecapSection, i: number) => !!r?.updated?.[askId(r, section, i)];
  r?.waiting_on_you.forEach((w, i) => things.push({ id: `w${i}`, group: 'waiting', label: plain(w.todo || w.who), sub: `${w.who}, ${w.when}: ${plain(w.ask)}`, logo: LOGO[w.source],
    tag: /overdue/i.test(w.ask) ? { text: 'Overdue', tone: 'danger' } : undefined, fresh: upd('waiting', i), ref: { t: 'recap', section: 'waiting', index: i, todo: w.todo || `${w.who}: ${w.ask}` },
    texts: [w.ask, w.todo || ''], urls: [w.link], people: splitPeople(w.who), stream: w.stream, go: toBrief('needs') }));
  r?.where_we_are.forEach((w, i) => things.push({ id: `p${i}`, group: 'where', label: w.project, sub: plain(w.summary || ''), tag: w.status ? STATUS[w.status] : undefined, fresh: upd('where', i),
    ref: { t: 'recap', section: 'where', index: i, todo: w.todo || `${w.project}: ${w.summary || ''}` }, texts: [w.summary || '', w.todo || '', ...w.points], urls: [], people: [], go: toBrief('streams') }));
  r?.today.forEach((t, i) => things.push({ id: `t${i}`, group: 'today', label: plain(r.today_todos?.[i] || t), sub: plain(t), fresh: upd('today', i),
    ref: { t: 'recap', section: 'today', index: i, todo: r.today_todos?.[i] || t }, texts: [t, r.today_todos?.[i] || ''], urls: [], people: [], go: toBrief('needs') }));
  M.items.filter((i) => i.category !== 'noise').forEach((i) => { const at = i.at ? +new Date(i.at) : 0; things.push({ id: `i${i.id}`, group: 'item', label: plain(i.need), sub: `${i.who} · ${i.where}`, logo: LOGO[i.source],
    tag: i.urgent ? { text: 'Urgent', tone: 'danger' } : i.category === 'waiting' ? { text: 'Waiting', tone: 'warning' } : undefined, fresh: at > since, stale: !!at && now - at > 3 * day,
    ref: { t: 'item', item: i }, texts: [i.need, i.soFar, i.next], urls: [i.link || ''], people: (i.people?.length ? i.people : [i.who]).flatMap(splitPeople), go: () => showItem(i.id) }); });
  M.todos.filter((t) => !t.done).forEach((t) => things.push({ id: `d${t.id}`, group: 'todo', label: plain(t.text), sub: t.fromWho ? `From ${t.fromWho}` : undefined, logo: isSource(t.from) ? LOGO[t.from] : undefined,
    tag: t.top ? { text: 'Today', tone: 'success' } : undefined, fresh: !!t.created && now - +new Date(t.created) < day, stale: !!t.stale, ref: { t: 'todo', todo: t },
    texts: [t.text], urls: [], people: splitPeople(t.fromWho), go: () => { setSideTab('plan'); if (useHomi.getState().folded.side) toggleFold('side'); } }));
  M.meetings.forEach((m) => {
    const p = M.meetingPrep[m.id]; if (!p) return;
    const pts = [p.context, p.decided, p.open, p.tell, p.ask, p.gather, p.risks].flat();
    things.push({ id: `m${m.id}`, group: 'meeting', label: m.title, sub: p.purpose, logo: LOGO.calendar, tag: { text: m.start.toLocaleDateString([], { weekday: 'short', day: 'numeric' }), tone: 'muted' }, ref: { t: 'meeting', id: m.id },
      texts: pts.map((x) => (typeof x === 'string' ? x : x.text)), urls: [...p.links.map((l) => l.url), ...pts.flatMap((x) => (typeof x === 'string' ? [] : x.sources.map((s) => s.url)))],
      people: splitPeople(m.organizer), go: () => openMeeting(m.id) });
  });

  const shown = things.filter((t) => !o.hidden.has(t.group));
  const hubs = new Map<string, { kind: 'link' | 'person'; url?: string; label: string; from: Set<string> }>();
  const add = (key: string, kind: 'link' | 'person', label: string, from: string, url?: string) => {
    const h = hubs.get(key) || { kind, url, label, from: new Set<string>() };
    if (GENERIC.has(h.label) && !GENERIC.has(label)) h.label = label; // a real name beats "Slack thread"
    h.from.add(from); hubs.set(key, h);
  };
  for (const t of shown) {
    const found: [string, string][] = t.urls.filter(Boolean).map((u) => [u, refLabel(u)]);
    for (const s of t.texts) for (const m of s.matchAll(MD)) found.push([m[2], m[1]]);
    for (const [url, label] of found) add(linkKey(url), 'link', label, t.id, url);
    if (o.people) for (const p of new Set(t.people)) add(personKey(p), 'person', p, t.id);
  }
  const kept = [...hubs.entries()].filter(([, h]) => !o.shared || h.from.size > 1);
  // Asks tagged with a workstream hang straight off it.
  const where = new Map(shown.filter((t) => t.group === 'where').map((t) => [t.label.toLowerCase(), t.id]));
  const direct: Edge[] = shown.flatMap((t) => (t.stream && where.get(t.stream.toLowerCase()) ? [[where.get(t.stream.toLowerCase())!, t.id, 'stream'] as Edge] : []));
  const used = new Set([...kept.flatMap(([, h]) => [...h.from]), ...direct.flatMap(([a, b]) => [a, b])]);
  const nodes = [
    ...shown.filter((t) => used.has(t.id)).map((t) => ({ id: t.id, kind: 'entry' as Kind, group: t.group, label: t.label, sub: t.sub, logo: t.logo, tag: t.tag, fresh: t.fresh, stale: t.stale, ref: t.ref, go: t.go })),
    ...kept.map(([k, h]) => ({ id: k, kind: h.kind as Kind, label: h.label, url: h.url, logo: h.url ? LINK_LOGO[hostLabel(h.url)] : undefined })),
  ].map((n) => ({ ...n, comp: 0, x: 0, y: 0, ...sizeOf(n) })) as Node[];
  const edges: Edge[] = [...kept.flatMap(([k, h]) => [...h.from].map((f) => [f, k, h.kind] as Edge)), ...direct];
  // Groups (union-find) form from links and workstreams only; people would glue everything into one blob. A person joins
  // the group holding most of their entries and brings along entries that have nothing else.
  const parent = new Map(nodes.map((n) => [n.id, n.id])), find = (x: string): string => { const p = parent.get(x)!; if (p === x) return x; const r2 = find(p); parent.set(x, r2); return r2; };
  const join = (a: string, b: string) => parent.set(find(a), find(b));
  edges.forEach(([a, b, k]) => k !== 'person' && join(a, b));
  const tied = new Set(edges.filter(([, , k]) => k !== 'person').flatMap(([a, b]) => [a, b]));
  for (const pn of nodes.filter((n) => n.kind === 'person')) {
    const mine = edges.filter(([, b, k]) => k === 'person' && b === pn.id).map(([a]) => a), votes = new Map<string, number>();
    mine.filter((e) => tied.has(e)).forEach((e) => votes.set(find(e), (votes.get(find(e)) || 0) + 1));
    const home = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? mine[0];
    if (home) { join(pn.id, home); mine.filter((e) => !tied.has(e)).forEach((e) => { join(e, home); tied.add(e); }); }
  }
  const roots = [...new Set(nodes.map((n) => find(n.id)))];
  nodes.forEach((n) => { n.comp = roots.indexOf(find(n.id)); });
  // Counts per kind (before hiding) for the filter chips.
  const counts: Record<string, number> = {};
  (o.hidden.size ? connections(M, { ...o, hidden: new Set() }).nodes : nodes).forEach((n) => { const k = n.kind === 'entry' ? n.group! : n.kind === 'person' ? 'people' : ''; if (k) counts[k] = (counts[k] || 0) + 1; });
  return { nodes, edges, counts, comps: roots.length };
}
// How many other things each entry shares a link or workstream with (the "Linked to N" mark on briefing rows). People don't count here.
export function linkedCounts(M: Memory) {
  const { nodes, edges } = connections(M, { shared: true, people: false, hidden: new Set() }), kind = new Map(nodes.map((n) => [n.id, n.kind]));
  const near = new Map<string, Set<string>>(), link = (a: string, b: string) => { near.set(a, (near.get(a) || new Set<string>()).add(b)); };
  const byHub = new Map<string, string[]>();
  for (const [a, b] of edges) { if (kind.get(b) === 'entry') { link(a, b); link(b, a); } else byHub.set(b, [...(byHub.get(b) || []), a]); }
  for (const ts of byHub.values()) for (const t of ts) ts.forEach((x) => x !== t && link(t, x));
  return new Map([...near].map(([k, v]) => [k, v.size]));
}

// Force layout for one connected group: chips push apart, edges pull together, everything drifts to the middle;
// then overlap passes push touching chips apart. Start positions come from each id, so the same data lays out the same.
// ponytail: O(n²) per step, fine to a few hundred chips; use a quadtree if the graph ever gets bigger.
function layoutGroup(nodes: Node[], edges: Edge[]) {
  const at = new Map(nodes.map((n, i) => [n.id, i])), n = nodes.length;
  nodes.forEach((d) => { const a = hash(d.id) * Math.PI * 2, r = 40 + hash(`${d.id}r`) * 30 * Math.sqrt(n); d.x = Math.cos(a) * r; d.y = Math.sin(a) * r * 0.7; });
  const E = edges.filter(([a, b]) => at.has(a) && at.has(b)).map(([a, b]) => [at.get(a)!, at.get(b)!]);
  for (let step = 0, heat = 1; step < 300; step++, heat *= 0.985) {
    const fx = new Float64Array(n), fy = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = nodes[i].x - nodes[j].x, dy = (nodes[i].y - nodes[j].y) * 1.3, d2 = Math.max(dx * dx + dy * dy, 100), f = 2200 / d2;
      fx[i] += dx * f; fy[i] += dy * f; fx[j] -= dx * f; fy[j] -= dy * f;
    }
    for (const [a, b] of E) {
      const dx = nodes[b].x - nodes[a].x, dy = nodes[b].y - nodes[a].y, d = Math.hypot(dx, dy) || 1, f = (d - 70) * 0.12;
      fx[a] += (dx / d) * f; fy[a] += (dy / d) * f; fx[b] -= (dx / d) * f; fy[b] -= (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      fx[i] -= nodes[i].x * 0.06; fy[i] -= nodes[i].y * 0.09;
      const m = Math.hypot(fx[i], fy[i]) || 1, s = Math.min(m, 18 * heat) / m;
      nodes[i].x += fx[i] * s; nodes[i].y += fy[i] * s;
    }
  }
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = nodes[i], b = nodes[j], ox = (a.w + b.w) / 2 + 14 - Math.abs(a.x - b.x), oy = (a.h + b.h) / 2 + 12 - Math.abs(a.y - b.y);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      if (ox < oy * 2) { const s = ((a.x < b.x ? -1 : 1) * ox) / 2; a.x += s; b.x -= s; } else { const s = ((a.y < b.y ? -1 : 1) * oy) / 2; a.y += s; b.y -= s; }
    }
    if (!moved) break;
  }
}
// Each group laid out on its own, then packed in rows (biggest first) into the canvas's shape.
function layout(nodes: Node[], edges: Edge[], comps: number, aspect: number) {
  if (!nodes.length) return;
  const groups = Array.from({ length: comps }, (_, c) => nodes.filter((n) => n.comp === c));
  const boxes = groups.map((g) => { layoutGroup(g, edges); const b = bounds(g, 0); g.forEach((n) => { n.x -= b.x; n.y -= b.y; }); return { g, w: b.w, h: b.h }; }).sort((a, b) => b.g.length - a.g.length);
  const gap = 70, rowW = Math.max(...boxes.map((b) => b.w), Math.sqrt(boxes.reduce((s, b) => s + (b.w + gap) * (b.h + gap), 0) * aspect));
  let x = 0, y = 0, rowH = 0;
  for (const b of boxes) {
    if (x > 0 && x + b.w > rowW) { x = 0; y += rowH + gap; rowH = 0; }
    b.g.forEach((n) => { n.x += x; n.y += y; });
    x += b.w + gap; rowH = Math.max(rowH, b.h);
  }
}
type Box = { x: number; y: number; w: number; h: number };
const bounds = (ns: Node[], pad: number): Box => {
  const l = Math.min(...ns.map((n) => n.x - n.w / 2)), r = Math.max(...ns.map((n) => n.x + n.w / 2)), t = Math.min(...ns.map((n) => n.y - n.h / 2)), b = Math.max(...ns.map((n) => n.y + n.h / 2));
  return { x: l - pad, y: t - pad, w: r - l + pad * 2, h: b - t + pad * 2 };
};
// A gently bent line between two chips, so parallel edges don't sit on top of each other.
const curve = (p: Node, q: Node) => { const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy = q.y - p.y; return `M${p.x},${p.y} Q${mx - dy * 0.12},${my + dx * 0.12} ${q.x},${q.y}`; };

export const useLinked = () => { const M = useHomi((s) => s.M); return useMemo(() => linkedCounts(M), [M]); };
// The "Linked to N" mark on a briefing row: opens the Map on that entry.
export function LinkedMark({ id, n }: { id: string; n?: number }) {
  if (!n) return null;
  return (
    <button className="inline-flex items-center gap-1 hover:text-foreground" data-tip="See what this is connected to" onClick={() => showLinks(id)}>
      <LinkSimple className="size-3.5" />Linked to {n}
    </button>
  );
}
export function showLinks(focus: string | null = null) { setMain('links'); useHomi.setState({ graphFocus: focus }); }

// ---------- drawing ----------
function Img({ src, x, y, size }: { src?: string; x: number; y: number; size: number }) {
  return src ? <image href={src} x={x} y={y} width={size} height={size} className={cn(invert(src) && 'dark:invert')} /> : null;
}
function TagPill({ tag, x, y }: { tag: Tag; x: number; y: number }) {
  const w = tagW(tag) - 6, t = TONE[tag.tone];
  return <g transform={`translate(${x},${y})`}><rect width={w} height={16} rx={8} fill={t.bg} /><text x={w / 2} y={11.5} textAnchor="middle" fill={t.fg} className="text-[10px] font-semibold">{tag.text}</text></g>;
}
function Chip({ n, me, lit, dim }: { n: Node; me: boolean; lit: boolean; dim: boolean }) {
  const x = -n.w / 2, y = -n.h / 2, ring = me ? 'var(--color-foreground)' : lit ? 'var(--color-muted-foreground)' : 'var(--color-border)';
  if (n.kind !== 'entry') {
    const lw = textW(short(n.label, HUB.label), 11), lx = x + (n.kind === 'person' ? 31 : 27);
    return (
      <g className={cn('transition-opacity duration-300', dim && 'opacity-25')}>
        <rect x={x} y={y} width={n.w} height={n.h} rx={n.kind === 'person' ? n.h / 2 : 7} fill={n.kind === 'person' ? 'var(--color-card)' : 'var(--color-muted)'} stroke={ring} strokeWidth={me ? 2 : 1} strokeDasharray={me || lit ? undefined : '3 2'} />
        {n.kind === 'person'
          ? <><circle cx={x + 12} cy={0} r={9} fill="var(--color-violet-soft)" /><text x={x + 12} y={3.5} textAnchor="middle" className="fill-violet-ink text-[9px] font-bold">{initials(n.label)}</text></>
          : n.logo ? <Img src={n.logo} x={x + 8} y={-7} size={14} /> : <LinkSimple x={x + 8} y={-7} width={14} height={14} color="var(--color-muted-foreground)" />}
        <text x={lx} y={4} className="fill-foreground text-[11px] font-medium">{short(n.label, HUB.label)}</text>
        {n.tag && <TagPill tag={n.tag} x={lx + lw + 6} y={-8} />}
      </g>
    );
  }
  const g = GROUP[n.group!], I = g.icon, lw = textW(short(n.label, ENTRY.label), 12);
  return (
    <g className={cn('transition-opacity duration-300', dim ? 'opacity-20' : n.stale && !me && 'opacity-60')} style={{ filter: me ? 'drop-shadow(0 4px 10px rgb(0 0 0 / 0.18))' : 'drop-shadow(0 1px 2px rgb(0 0 0 / 0.08))' }}>
      {n.fresh && <rect x={x - 3} y={y - 3} width={n.w + 6} height={n.h + 6} rx={n.h / 2 + 3} fill="none" stroke="var(--color-brand)" strokeOpacity={0.35} strokeWidth={3} />}
      <rect x={x} y={y} width={n.w} height={n.h} rx={n.h / 2} fill="var(--color-card)" stroke={ring} strokeWidth={me ? 2 : 1} strokeDasharray={n.stale && !me ? '4 3' : undefined} />
      <circle cx={x + 17} cy={0} r={12} fill={g.color} />
      <I x={x + 10} y={-7} width={14} height={14} color="var(--color-card)" weight="bold" />
      <text x={x + 37} y={4} className="fill-foreground text-[12px] font-medium">{short(n.label, ENTRY.label)}</text>
      {n.logo && <Img src={n.logo} x={x + 37 + lw + 6} y={-7} size={14} />}
      {n.tag && <TagPill tag={n.tag} x={x + 37 + lw + (n.logo ? 26 : 6)} y={-8} />}
      {n.fresh && <circle cx={x + n.w - 4} cy={y + 4} r={4} fill="var(--color-brand)" stroke="var(--color-card)" strokeWidth={1.5} />}
    </g>
  );
}
const HubIcon = ({ n, className }: { n: Node; className?: string }) => n.kind === 'person'
  ? <span className={cn('grid size-5 flex-none place-items-center rounded-full bg-violet-soft text-[9px] font-bold text-violet-ink', className)}>{initials(n.label)}</span>
  : n.logo ? <img src={n.logo} alt="" className={cn('size-3.5 flex-none', invert(n.logo) && 'dark:invert', className)} /> : <LinkSimple className={cn('size-3.5 flex-none text-muted-foreground', className)} />;
const Dot = ({ g, className }: { g: Group; className?: string }) => { const { color, icon: I, name } = GROUP[g]; return <span data-tip={name} className={cn('grid size-5 flex-none place-items-center rounded-full', className)} style={{ background: color }}><I className="size-3" weight="bold" color="var(--color-card)" /></span>; };

// ---------- the tab ----------
const POS_KEY = 'homi-graph-pos';
export function Connections() {
  const M = useHomi((s) => s.M), focus = useHomi((s) => s.graphFocus), roomy = useHomi((s) => s.folded.side);
  const [view, setView] = useState<'clusters' | 'map'>(() => store.get('homi-graph-view', 'clusters'));
  const [shared, setShared] = useState(true), [hidden, setHidden] = useState<Set<string>>(new Set()), [trail, setTrail] = useState<string[]>([]), [hover, setHover] = useState<string | null>(null);
  const [moves, setMoves] = useState<Record<string, [number, number]>>(() => store.get(POS_KEY, {}));
  const [q, setQ] = useState(''), [searchOpen, setSearchOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 640, h: 480 });
  useLayoutEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 640, h: el.clientHeight || 480 })); ro.observe(el); return () => ro.disconnect(); }, []);
  const aspect = Math.round((size.w / Math.max(size.h - 60, 200)) * 4) / 4; // re-layout only when the shape really changes
  const pickView = (v: 'clusters' | 'map') => { store.set('homi-graph-view', v); setView(v); };

  const graph = useMemo(() => connections(M, { shared, people: !hidden.has('people'), hidden }), [M, shared, hidden]);
  // Every memory poll makes a new M; lay out again (and move the camera) only when what is drawn changes.
  const sig = useMemo(() => graph.nodes.map((n) => `${n.id}:${n.label}:${n.tag?.text ?? ''}:${n.logo ?? ''}`).join('|') + '#' + graph.edges.map((e) => e.join('>')).join('|'), [graph]);
  const pos = useMemo(() => { layout(graph.nodes, graph.edges, graph.comps, aspect); return new Map(graph.nodes.map((n) => [n.id, [n.x, n.y] as const])); }, [sig, aspect]); // eslint-disable-line react-hooks/exhaustive-deps
  // Your drags (kept as offsets, so they survive new data) on top of the computed layout.
  const nodes = useMemo(() => graph.nodes.map((n) => {
    const p = pos.get(n.id) ?? [0, 0], d = moves[n.id];
    return { ...n, x: p[0] + (d?.[0] || 0), y: p[1] + (d?.[1] || 0) };
  }), [graph, pos, moves]);
  const { edges, counts, comps } = graph;
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const near = useMemo(() => { const m = new Map<string, string[]>(); for (const [a, b] of edges) { m.set(a, [...(m.get(a) || []), b]); m.set(b, [...(m.get(b) || []), a]); } return m; }, [edges]);
  // An entry's neighbours "one hop away": entries on its hubs, and entries tied to it directly (workstream).
  const hops = (id: string) => { const n = byId.get(id); if (!n) return []; const one = near.get(id) || []; return n.kind !== 'entry' ? one : [...new Set(one.flatMap((x) => (byId.get(x)!.kind === 'entry' ? [x] : (near.get(x) || []).filter((y) => y !== id))))]; };
  const reach = (id: string) => new Set([id, ...(near.get(id) || []), ...hops(id)]);
  const sel = trail.at(-1) ?? null, cur = sel ? byId.get(sel) : undefined;

  // Camera: what the view frames, eased from where it is to where it should be.
  const wide = size.w >= 760, panelW = cur && view === 'map' && wide ? 300 : 0, panelH = cur && view === 'map' && !wide ? Math.round(Math.min(280, size.h * 0.48)) : 0;
  const fit = (ns: Node[], withPanel: boolean): Box => {
    if (!ns.length) return { x: -size.w / 2, y: -size.h / 2, w: size.w, h: size.h };
    const b = bounds(ns, 40), top = 92, freeW = size.w - (withPanel && wide ? 324 : 0), freeH = size.h - top - (withPanel && !wide ? Math.round(Math.min(280, size.h * 0.48)) + 12 : 12);
    const s = Math.max(b.w / freeW, b.h / freeH, 1); // never larger than 1:1
    return { x: b.x + b.w / 2 - (freeW / 2) * s, y: b.y + b.h / 2 - (top + freeH / 2) * s, w: size.w * s, h: size.h * s };
  };
  const frame = (id: string | null) => fit(id && byId.has(id) ? [...reach(id)].map((x) => byId.get(x)!) : nodes, !!id);
  const [vb, setVb] = useState<Box>({ x: -320, y: -240, w: 640, h: 480 }), anim = useRef(0), vbRef = useRef(vb);
  vbRef.current = vb;
  const glide = (to: Box) => {
    cancelAnimationFrame(anim.current);
    const from = vbRef.current, t0 = performance.now(), ease = (t: number) => 1 - (1 - t) ** 3;
    const tick = (t: number) => { const k = ease(Math.min(1, (t - t0) / 420)); setVb({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, w: from.w + (to.w - from.w) * k, h: from.h + (to.h - from.h) * k }); if (k < 1) anim.current = requestAnimationFrame(tick); };
    anim.current = requestAnimationFrame(tick);
  };
  const go = (id: string | null, keep = true) => { if (id) pickView('map'); setTrail(id ? (keep ? [...trail.filter((x) => x !== id), id] : [id]) : []); setHover(null); glide(frame(id)); };
  const back = () => { const t = trail.slice(0, -1); setTrail(t); glide(frame(t.at(-1) ?? null)); };
  const openComp = (c: number) => { pickView('map'); setTrail([]); glide(fit(nodes.filter((n) => n.comp === c), false)); };
  useEffect(() => { if (view === 'map') glide(frame(sel && byId.has(sel) ? sel : null)); }, [pos, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus !== undefined) { if (focus && byId.has(focus)) go(focus, false); useHomi.setState({ graphFocus: undefined }); } }, [focus, pos]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  // Keys (Map): arrows walk to the nearest neighbour in that direction, Enter opens, Backspace goes back, Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useHomi.getState();
      if (e.metaKey || e.ctrlKey || e.altKey || (document.activeElement as HTMLElement | null)?.matches('input, textarea, [contenteditable]') || s.modal || s.meeting || s.padOpen || s.dockOpen) return;
      // Keys inside a dialog or popover, or on a focused button or link, belong to them.
      if ((e.target as Element | null)?.closest?.('button, a, [role=dialog], [data-radix-popper-content-wrapper]')) return;
      const dir = ({ ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] } as Record<string, [number, number]>)[e.key];
      if (dir && view === 'map') {
        e.preventDefault();
        if (!cur) { const first = nodes.filter((n) => n.kind === 'entry').sort((a, b) => (near.get(b.id)?.length || 0) - (near.get(a.id)?.length || 0))[0]; if (first) go(first.id); return; }
        const best = [...(near.get(cur.id) || []), ...hops(cur.id)].map((id) => byId.get(id)!).map((n) => {
          const dx = n.x - cur.x, dy = n.y - cur.y, d = Math.hypot(dx, dy) || 1, cos = (dx * dir[0] + dy * dir[1]) / d;
          return { n, score: cos > 0.35 ? d / cos : Infinity };
        }).sort((a, b) => a.score - b.score)[0];
        if (best && best.score < Infinity) go(best.n.id);
      } else if (e.key === 'Enter' && cur && view === 'map') { e.preventDefault(); if (cur.url) window.open(cur.url, '_blank', 'noopener'); else cur.go?.(); }
      else if (e.key === 'Escape' && trail.length) { e.stopPropagation(); go(null); }
      else if (e.key === 'Backspace' && trail.length > 1) back();
    };
    window.addEventListener('keydown', onKey, true); return () => window.removeEventListener('keydown', onKey, true);
  });

  // Pointer: drag empty canvas to pan, drag a chip to move it (remembered), click a chip to follow it.
  const drag = useRef<{ x: number; y: number; vb: Box; moved: boolean; node?: string; start?: [number, number] } | null>(null), svg = useRef<SVGSVGElement>(null);
  const z = vb.w / size.w;
  const zoom = (k: number, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2) => { cancelAnimationFrame(anim.current); setVb({ x: cx - (cx - vb.x) * k, y: cy - (cy - vb.y) * k, w: vb.w * k, h: vb.h * k }); };
  const onWheel = (e: React.WheelEvent) => { const r = svg.current!.getBoundingClientRect(); zoom(Math.exp(e.deltaY * 0.0015), vb.x + (e.clientX - r.left) * z, vb.y + (e.clientY - r.top) * z); };
  // Your arrangement, remembered in this browser: saved when a drag ends (not on every move) and on reset.
  const saveMoves = (m: Record<string, [number, number]>) => { store.set(POS_KEY, m); setMoves(m); };
  const endDrag = () => { const d = drag.current; drag.current = null; if (d?.node && d.moved) setMoves((m) => { store.set(POS_KEY, m); return m; }); return d; };

  const spot = hover ?? sel, lit = spot ? reach(spot) : null, spotNode = spot ? byId.get(spot) : undefined;
  const toggle = (k: string) => { const h = new Set(hidden); if (h.has(k)) h.delete(k); else h.add(k); setHidden(h); setTrail([]); };
  const results = q.trim() ? nodes.filter((n) => `${n.label} ${n.sub || ''}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const btn = 'grid size-8 place-items-center rounded-lg border bg-card text-muted-foreground shadow-sm hover:text-foreground';
  const pill = 't-small flex h-7 items-center gap-1.5 rounded-full border bg-card shadow-sm transition-colors hover:bg-accent';
  const filters: [string, string, React.ReactNode][] = [
    ...(Object.keys(GROUP) as Group[]).map((g) => [g, GROUP[g].name, <Dot key={g} g={g} />] as [string, string, React.ReactNode]),
    ['people', 'People', <span key="p" className="grid size-5 place-items-center rounded-full bg-muted"><User className="size-3" weight="bold" /></span>],
  ];

  return (
    <div ref={wrap} className="relative min-h-[460px] flex-1 overflow-hidden border-t bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:18px_18px]">
      {nodes.length === 0 ? (
        <div className="t-body absolute inset-0 grid place-items-center px-6 text-center text-muted-foreground">
          <div className="space-y-2"><LinkSimple className="mx-auto size-6" /><p>{hidden.size ? 'Nothing left with these filters.' : shared ? 'Nothing shares a link, person or workstream yet.' : 'Nothing has a link yet.'}</p>
            {shared && !hidden.size && <button className="link" onClick={() => setShared(false)}>Show all links</button>}</div>
        </div>
      ) : view === 'clusters' ? (
        <Clusters nodes={nodes} comps={comps} near={near} open={openComp} pick={(id) => go(id, false)} />
      ) : (
        <svg ref={svg} role="img" aria-label="Map of linked entries" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className="absolute inset-0 size-full cursor-grab touch-none select-none active:cursor-grabbing"
          onWheel={onWheel}
          onPointerDown={(e) => {
            cancelAnimationFrame(anim.current);
            const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id') || undefined;
            drag.current = { x: e.clientX, y: e.clientY, vb, moved: false, node: id, start: id ? moves[id] || [0, 0] : undefined };
          }}
          onPointerMove={(e) => {
            const d = drag.current; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true; if (!d.moved) return;
            if (d.node) setMoves((m) => ({ ...m, [d.node!]: [d.start![0] + dx * z, d.start![1] + dy * z] })); else setVb({ ...d.vb, x: d.vb.x - dx * z, y: d.vb.y - dy * z });
          }}
          onPointerUp={() => {
            const d = endDrag(); if (!d) return;
            if (!d.moved) go(d.node ?? null);
          }}
          onPointerLeave={endDrag}>
          {edges.map(([a, b, k]) => {
            // An edge is "on" when it touches the spotlit chip, or (for an entry) runs from one of its hubs to a neighbour.
            const p = byId.get(a)!, q2 = byId.get(b)!, on = !!lit && (a === spot || b === spot || (!!spotNode && spotNode.kind === 'entry' && lit.has(a) && (near.get(spot!) || []).includes(b)));
            if (p.comp !== q2.comp && !on) return null; // a person's ties into other groups show only when you point at them
            return <path key={`${a}>${b}`} d={curve(p, q2)} fill="none" stroke={on ? GROUP[p.group!].color : 'var(--color-border)'} strokeWidth={on ? 2 : k === 'stream' ? 1.75 : 1.25} strokeLinecap="round"
              strokeDasharray={!on && k === 'person' ? '2 4' : undefined} className={cn('transition-opacity duration-300', lit && !on && 'opacity-30', on && 'homi-flow')} />;
          })}
          {nodes.map((n) => (
            <g key={n.id} data-id={n.id} transform={`translate(${n.x},${n.y})`} className="cursor-pointer" onPointerEnter={() => !drag.current && setHover(n.id)} onPointerLeave={() => setHover(null)}>
              <title>{n.url ? `${n.label}\n${n.url}` : `${n.label}${n.sub ? `\n${n.sub}` : ''}${n.fresh ? '\nNew since the last briefing' : n.stale ? '\nNo activity for 3 days' : ''}`}</title>
              <Chip n={n} me={n.id === sel} lit={!!lit?.has(n.id)} dim={!!lit && !lit.has(n.id)} />
            </g>
          ))}
        </svg>
      )}

      {/* Top: view switch, search, Shared / All, then Back and the filters. */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-2" style={{ right: panelW ? panelW + 24 : 12 }}>
        <div className="flex items-center gap-2 [&>*]:pointer-events-auto">
          <div role="group" aria-label="View" className="flex h-8 flex-none rounded-lg border bg-card p-0.5 shadow-sm">
            {([['clusters', 'Groups', GridFour], ['map', 'Map', GraphIcon]] as const).map(([v, t, I]) => (
              <button key={v} aria-pressed={view === v} onClick={() => { pickView(v); if (v === 'map') requestAnimationFrame(() => glide(frame(sel))); }} className="t-small flex items-center gap-1.5 rounded-md px-2.5 text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background"><I className="size-3.5" />{t}</button>
            ))}
          </div>
          <div className="relative max-w-[280px] min-w-0 flex-1">
            <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setSearchOpen(true); }} onFocus={() => setSearchOpen(true)} onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
              onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { go(results[0].id, false); setQ(''); (e.target as HTMLInputElement).blur(); } if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur(); } }}
              placeholder="Find a person, issue or entry" aria-label="Find in Related" className="t-small h-8 w-full rounded-lg border bg-card pr-2 pl-8 shadow-sm outline-none placeholder:text-faint focus:border-ring" />
            {searchOpen && results.length > 0 && (
              <ul className="absolute top-9 right-0 left-0 z-10 max-h-72 overflow-y-auto rounded-lg border bg-card p-1 shadow-lg">
                {results.map((n) => (
                  <li key={n.id}><button onMouseDown={(e) => e.preventDefault()} onClick={() => { go(n.id, false); setQ(''); setSearchOpen(false); }} className="t-small flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent">
                    {n.kind === 'entry' ? <Dot g={n.group!} /> : <HubIcon n={n} />}<span className="min-w-0 flex-1 truncate">{n.label}</span><span className="t-meta text-faint">{n.kind === 'entry' ? GROUP[n.group!].name : n.kind === 'person' ? 'Person' : hostLabel(n.url!)}</span>
                  </button></li>
                ))}
              </ul>
            )}
          </div>
          <span className="flex-1" />
          <div role="group" aria-label="Which links" className="flex h-8 flex-none rounded-lg border bg-card p-0.5 shadow-sm">
            {([['shared', 'Linked only', 'Only things tied to something else'], ['all', 'Everything', 'Also things whose link nothing else shares']] as const).map(([v, t, tip]) => (
              <button key={v} data-tip={tip} aria-pressed={(v === 'shared') === shared} onClick={() => { setShared(v === 'shared'); setTrail([]); }} className="t-small rounded-md px-2.5 text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background">{t}</button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 [&>button]:pointer-events-auto">
          <span className="t-meta mr-0.5 text-muted-foreground">Show</span>
          {trail.length > 1 && view === 'map' && <button className={cn(pill, 'px-2.5 font-medium text-foreground')} onClick={back}><ArrowLeft className="size-3.5" />Back</button>}
          {filters.filter(([k]) => counts[k] > 0).map(([k, name, icon]) => {
            const off = hidden.has(k);
            return (
              <button key={k} onClick={() => toggle(k)} aria-pressed={!off} data-tip={off ? `Show ${name}` : `Hide ${name}`} className={cn(pill, 'pr-2.5 pl-1', off ? 'text-faint [&>span:first-child]:opacity-40' : 'text-foreground')}>
                {icon}<span className={cn(off && 'line-through')}>{name}</span><span className="num text-muted-foreground">{counts[k]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom-left (Map): zoom, show everything, reset your arrangement; full width in both views. */}
      <div className="absolute left-3 flex gap-1.5" style={{ bottom: panelH ? panelH + 24 : 12 }}>
        {view === 'map' && nodes.length > 0 && <>
          <button className={btn} aria-label="Zoom in" data-tip="Zoom in" onClick={() => zoom(0.8)}><Plus className="size-4" /></button>
          <button className={btn} aria-label="Zoom out" data-tip="Zoom out" onClick={() => zoom(1.25)}><Minus className="size-4" /></button>
          <button className={btn} aria-label="Show everything" data-tip="Show everything" onClick={() => go(null)}><ArrowsIn className="size-4" /></button>
          {Object.keys(moves).length > 0 && <button className={btn} aria-label="Reset layout" data-tip="Undo your arrangement" onClick={() => saveMoves({})}><ArrowCounterClockwise className="size-4" /></button>}
        </>}
        <button className={cn(btn, 'max-[1199px]:hidden')} aria-label={roomy ? 'Bring back Plan and Today' : 'Full width'} data-tip={roomy ? 'Bring back Plan and Today (\\)' : 'Full width: fold Plan and Today (\\)'} onClick={toggleFoldAll}>{roomy ? <CornersIn className="size-4" /> : <CornersOut className="size-4" />}</button>
      </div>
      {view === 'map' && !cur && nodes.length > 0 && <p className="t-meta pointer-events-none absolute right-3 bottom-4 text-muted-foreground max-[700px]:hidden">Click to follow · drag to move · arrows to walk · scroll to zoom</p>}

      {cur && view === 'map' && <Panel cur={cur} byId={byId} near={near} go={go} close={() => go(null)}
        className={wide ? 'top-3 right-3 bottom-3 w-[300px]' : 'right-3 bottom-3 left-3'} style={wide ? undefined : { height: panelH }} />}
    </div>
  );
}

// ---------- Clusters: each connected group as one card, most pressing first ----------
function Clusters({ nodes, comps, near, open, pick }: { nodes: Node[]; comps: number; near: Map<string, string[]>; open: (c: number) => void; pick: (id: string) => void }) {
  const cards = Array.from({ length: comps }, (_, c) => {
    const ns = nodes.filter((n) => n.comp === c), entries = ns.filter((n) => n.kind === 'entry'), deg = (n: Node) => near.get(n.id)?.length || 0;
    const lead = entries.find((n) => n.group === 'where') || entries.filter((n) => n.group === 'waiting').sort((a, b) => deg(b) - deg(a))[0] || [...entries].sort((a, b) => deg(b) - deg(a))[0];
    const tags = entries.flatMap((n) => (n.tag && n.tag.tone !== 'muted' && n.tag.tone !== 'success' ? [n.tag] : []));
    const urgency = tags.filter((t) => t.tone === 'danger').length * 3 + tags.filter((t) => t.tone === 'warning').length * 2 + entries.filter((n) => n.group === 'waiting').length * 2 + entries.length * 0.1;
    return { c, lead, entries, people: ns.filter((n) => n.kind === 'person'), links: ns.filter((n) => n.kind === 'link'), tags, urgency, fresh: entries.some((n) => n.fresh) };
  }).filter((x) => x.lead).sort((a, b) => b.urgency - a.urgency);
  return (
    <div className="absolute inset-x-0 top-[88px] bottom-0 overflow-y-auto px-3 pt-1 pb-14">
      <p className="t-small mb-2 px-0.5 text-muted-foreground">Things that share a project, ticket, thread or person, grouped into one card. Most urgent first.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {cards.map(({ c, lead, entries, people, links, tags, fresh }) => {
          const byGroup = (Object.keys(GROUP) as Group[]).map((g) => [g, entries.filter((n) => n.group === g)] as const).filter(([, l]) => l.length);
          const tagCount = Object.entries(tags.reduce<Record<string, Tag & { n: number }>>((a, t) => ({ ...a, [t.text]: { ...t, n: (a[t.text]?.n || 0) + 1 } }), {}));
          const rest = entries.filter((n) => n !== lead).slice(0, 4);
          // Why these are one card, in words: the shared tickets/threads first, then the people.
          const why = [...links.map((l) => l.label), ...people.map((p) => p.label.split(' ')[0])].slice(0, 3);
          return (
            <article key={c} className="group flex flex-col rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md">
              <button className="flex items-start gap-2.5 text-left" onClick={() => open(c)}>
                <Dot g={lead!.group!} className="mt-0.5 size-7 [&>svg]:size-4" />
                <span className="min-w-0 flex-1">
                  <span className="t-body line-clamp-2 leading-snug font-semibold text-foreground">{lead!.label}</span>
                  <span className="t-meta mt-0.5 block text-muted-foreground">
                    {entries.length} {entries.length === 1 ? 'item' : 'items'}{why.length > 0 && <> · tied by {why.join(', ')}</>}
                    {fresh && <span className="ml-1.5 inline-flex items-center gap-1 text-brand-ink"><span className="size-1.5 rounded-full bg-brand" />new</span>}
                  </span>
                </span>
                <span className="t-meta flex-none rounded-md px-1.5 py-0.5 text-muted-foreground group-hover:bg-accent group-hover:text-foreground">View on map</span>
              </button>
              {tagCount.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {tagCount.map(([text, t]) => <span key={text} className="rounded-full px-1.5 py-px text-[10px] font-semibold" style={{ background: TONE[t.tone].bg, color: TONE[t.tone].fg }}>{t.n > 1 ? `${t.n} ` : ''}{text}</span>)}
                </div>
              )}
              <ul className="mt-2 space-y-0.5">
                {rest.map((n) => (
                  <li key={n.id}><button onClick={() => pick(n.id)} className="t-small flex w-full items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-accent">
                    <Dot g={n.group!} className="size-4 [&>svg]:size-2.5" /><span className="min-w-0 flex-1 truncate text-foreground">{n.label}</span>{n.logo && <img src={n.logo} alt="" className={cn('size-3.5', invert(n.logo) && 'dark:invert')} />}
                  </button></li>
                ))}
                {entries.length - 1 > rest.length && <li className="t-meta px-1 text-muted-foreground">+{entries.length - 1 - rest.length} more</li>}
              </ul>
              {links.length > 0 && (
                <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t pt-2">
                  {links.slice(0, 3).map((l) => <a key={l.id} href={l.url} target="_blank" rel="noopener" data-tip={`Open ${l.label}`} className="chip max-w-[140px]"><HubIcon n={l} /><span className="truncate">{l.label}</span></a>)}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

// ---------- the side panel: what you picked, act on it, and what it touches ----------
function Actions({ n }: { n: Node }) {
  const M = useHomi((s) => s.M), [ask, setAsk] = useState(''), ref = n.ref;
  const b = 't-small inline-flex h-7 items-center gap-1 rounded-md border px-2 font-medium text-foreground hover:bg-accent disabled:opacity-50';
  const main = 't-small inline-flex h-7 items-center gap-1 rounded-md bg-foreground px-2.5 font-medium text-background hover:opacity-90';
  if (n.kind !== 'entry') return n.url ? <a className={main} href={n.url} target="_blank" rel="noopener">Open<ArrowSquareOut className="size-3.5" /></a> : null;
  if (!ref) return null;
  if (ref.t === 'recap') {
    const r = M.recap!, key = askId(r, ref.section, ref.index), done = !!r.done?.[key], planned = inPlan(M, ref.todo, key);
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          <button className={main} onClick={n.go}>Show in Homi</button>
          <button className={b} onClick={() => recapDone(ref.section, ref.index, !done)}><Check className="size-3.5" />{done ? 'Undo done' : 'Done'}</button>
          <button className={b} disabled={planned} onClick={() => addToPlan([{ text: ref.todo, ref: key }])}>{planned ? 'In plan' : <><Plus className="size-3.5" />Plan</>}</button>
        </div>
        <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (ask.trim()) { recapAsk(ref.section, ref.index, `@homi ${ask.trim()}`); setAsk(''); } }}>
          <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask Homi, or have it draft a reply" aria-label="Ask Homi about this" className="t-small h-7 min-w-0 flex-1 rounded-md border bg-card px-2 outline-none placeholder:text-faint focus:border-ring" />
          <button className={b} aria-label="Send to Homi" disabled={!ask.trim()}><PaperPlaneRight className="size-3.5" /></button>
        </form>
      </div>
    );
  }
  if (ref.t === 'item') return (
    <div className="flex flex-wrap gap-1.5">
      <button className={main} onClick={n.go}>Show in Homi</button>
      <button className={b} onClick={() => { showItem(ref.item.id); reply(ref.item, 'short'); }}>Draft reply</button>
      <button className={b} onClick={() => makeTodo(ref.item)}><Plus className="size-3.5" />Plan</button>
      <button className={b} onClick={() => dismiss(ref.item)}><X className="size-3.5" />Dismiss</button>
    </div>
  );
  if (ref.t === 'todo') return (
    <div className="flex flex-wrap gap-1.5"><button className={main} onClick={n.go}>Show in Plan</button><button className={b} onClick={() => setDone(ref.todo, true)}><Check className="size-3.5" />Done</button></div>
  );
  return <button className={main} onClick={n.go}>Open meeting prep</button>;
}
function Panel({ cur, byId, near, go, close, className, style }: { cur: Node; byId: Map<string, Node>; near: Map<string, string[]>; go: (id: string) => void; close: () => void; className: string; style?: React.CSSProperties }) {
  const g = cur.group ? GROUP[cur.group] : null;
  const nb = (near.get(cur.id) || []).map((id) => byId.get(id)!);
  const under = (h: Node) => (near.get(h.id) || []).filter((x) => x !== cur.id).map((x) => byId.get(x)!);
  // For an entry: its workstream ties first, then each link, then each person, with the other entries under them.
  const groups: { head: Node | null; title?: string; items: Node[] }[] = cur.kind !== 'entry' ? [{ head: null, title: `${cur.kind === 'person' ? 'Involved in' : 'Mentioned in'} ${nb.length}`, items: nb }] : [
    { head: null, title: cur.group === 'where' ? 'In this workstream' : 'Workstream', items: nb.filter((n) => n.kind === 'entry') },
    ...nb.filter((n) => n.kind === 'link').map((h) => ({ head: h, items: under(h) })),
    ...nb.filter((n) => n.kind === 'person').map((h) => ({ head: h, items: under(h) })),
  ];
  return (
    <aside aria-label="Selected" className={cn('absolute flex flex-col overflow-hidden rounded-xl border bg-card shadow-xl', className)} style={style}>
      <div className="flex items-start gap-3 border-b p-3">
        {cur.kind === 'entry' ? <Dot g={cur.group!} className="size-9 [&>svg]:size-4" />
          : <span className={cn('grid size-9 flex-none place-items-center rounded-full', cur.kind === 'person' ? 'bg-violet-soft' : 'bg-muted')}>{cur.kind === 'person' ? <span className="text-xs font-bold text-violet-ink">{initials(cur.label)}</span> : <HubIcon n={cur} className="size-4" />}</span>}
        <div className="min-w-0 flex-1">
          <p className="t-meta flex flex-wrap items-center gap-1.5 text-muted-foreground">
            {cur.kind === 'entry' ? g!.name : cur.kind === 'person' ? 'Person' : hostLabel(cur.url!)}
            {cur.tag && <span className="rounded-full px-1.5 py-px text-[10px] font-semibold" style={{ background: TONE[cur.tag.tone].bg, color: TONE[cur.tag.tone].fg }}>{cur.tag.text}</span>}
            {cur.fresh && <span className="text-brand-ink">· New</span>}{cur.stale && <span>· Quiet for 3+ days</span>}
          </p>
          <p className="t-body leading-snug font-medium text-foreground">{cur.label}</p>
          {cur.sub && <p className="t-small mt-0.5 line-clamp-3 text-subtle">{cur.sub}</p>}
          <div className="mt-2"><Actions n={cur} /></div>
        </div>
        <button className="t-meta -mt-1 -mr-1 rounded px-1.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={close} aria-label="Close">Esc</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.filter((x) => x.items.length).map(({ head, title, items }, i) => (
          <section key={head?.id ?? `t${i}`} className="mb-2">
            {head ? (
              <div className="flex items-center gap-1.5 px-2 py-1">
                <HubIcon n={head} />
                <button className="t-meta min-w-0 truncate font-semibold text-foreground hover:underline" onClick={() => go(head.id)}>{head.label}</button>
                {head.tag && <span className="rounded-full px-1.5 py-px text-[10px] font-semibold" style={{ background: TONE[head.tag.tone].bg, color: TONE[head.tag.tone].fg }}>{head.tag.text}</span>}
                {head.url && <a href={head.url} target="_blank" rel="noopener" aria-label={`Open ${head.label}`} data-tip="Open" className="ml-auto text-muted-foreground hover:text-foreground"><ArrowSquareOut className="size-3.5" /></a>}
              </div>
            ) : <p className="t-meta px-2 py-1 font-semibold text-muted-foreground">{title}</p>}
            <ul>
              {items.map((n) => (
                <li key={n.id}>
                  <button onClick={() => go(n.id)} className="t-small flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent">
                    {n.kind === 'entry' ? <Dot g={n.group!} className="mt-px" /> : <HubIcon n={n} className="mt-0.5" />}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5"><span className="truncate font-medium text-foreground">{n.label}</span>{n.kind === 'entry' && n.logo && <img src={n.logo} alt="" className={cn('size-3.5 flex-none', invert(n.logo) && 'dark:invert')} />}{n.fresh && <span className="size-1.5 flex-none rounded-full bg-brand" />}</span>
                      {n.sub && <span className="block truncate text-muted-foreground">{n.sub}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}

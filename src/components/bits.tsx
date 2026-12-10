// Shared pieces used by every section: logos, icon button, segmented control, card, linked text, RSVP.
// Their look comes from src/index.css (seg, tabs, quiet, spinner, t-* type scale).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LinkSimple } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { linkIndex, LOGO, SOURCE_NAME, type Source } from '@/lib/homi';
import { useHomi } from '@/store';
import { cn } from '@/lib/utils';

// Homi's logo: one electron orbit around a warm nucleus (after Homi J. Bhabha). The drawing lives in public/icon.svg.
export function HomiLogo({ className }: { className?: string }) {
  return <img src="icon.svg" alt="" aria-hidden draggable={false} className={cn('size-6 flex-none select-none', className)} />;
}

// A source's own logo (Slack, Gmail…).
export function Logo({ src, className }: { src: Source; className?: string }) {
  return <img src={LOGO[src]} alt={SOURCE_NAME[src]} data-tip={SOURCE_NAME[src]} draggable={false} className={cn('size-4 shrink-0 select-none', (src === 'linear' || src === 'notion') && 'dark:invert', className)} />;
}

// ---------- hover labels: ONE look everywhere ----------
// Any element with data-tip="…" gets the same compact dark label, drawn here once for the whole page (mounted in App).
// "\n" splits it: the first line is the main label, later lines are greyed details. data-tip-keys adds a shortcut hint.
// Never use the browser's title="" for hovers; it looks different and slow.
export function HoverTips() {
  const [tip, setTip] = useState<{ lines: string[]; keys: string | null; r: DOMRect } | null>(null);
  const box = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    let timer = 0, el: Element | null = null, shownAt = 0;
    const show = (t: EventTarget | null) => {
      // A logo's own name ("Slack") gives way to a fuller label around it, so one spot never shows two different tips.
      let next = t instanceof Element ? t.closest('[data-tip]') : null;
      if (next?.tagName === 'IMG') next = next.parentElement?.closest('[data-tip]') ?? next;
      if (next === el) return;
      const prev = el; el = next; clearTimeout(timer);
      if (!next) { if (prev) shownAt = Date.now(); setTip(null); return; }
      const go = () => { const v = next.getAttribute('data-tip') || ''; if (v) setTip({ lines: v.split('\n'), keys: next.getAttribute('data-tip-keys'), r: next.getBoundingClientRect() }); };
      // Moving from one label to the next shows it at once; the first one waits a moment.
      if (Date.now() - shownAt < 300) go(); else timer = window.setTimeout(go, 350);
    };
    const over = (e: PointerEvent) => show(e.target), focus = (e: FocusEvent) => show((e.target as Element)?.matches?.(':focus-visible') ? e.target : null);
    const hide = () => { clearTimeout(timer); if (el) shownAt = Date.now(); el = null; setTip(null); };
    document.addEventListener('pointerover', over); document.addEventListener('focusin', focus); document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide); window.addEventListener('scroll', hide, true);
    return () => { clearTimeout(timer); document.removeEventListener('pointerover', over); document.removeEventListener('focusin', focus); document.removeEventListener('focusout', hide); document.removeEventListener('pointerdown', hide); window.removeEventListener('scroll', hide, true); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Above the element, centred, kept inside the window; below it when there's no room above.
  useEffect(() => {
    if (!tip || !box.current) { setPos(null); return; }
    const b = box.current.getBoundingClientRect(), x = Math.min(Math.max(8, tip.r.left + tip.r.width / 2 - b.width / 2), innerWidth - b.width - 8);
    setPos({ x, y: tip.r.top - b.height - 6 < 8 ? tip.r.bottom + 6 : tip.r.top - b.height - 6 });
  }, [tip]);
  if (!tip) return null;
  return (
    <div ref={box} role="tooltip" className="hover-tip" style={pos ? { left: pos.x, top: pos.y } : { left: -9999, top: 0 }}>
      <span className="block font-medium">{tip.lines[0]}{tip.keys && <span className="ml-1.5 font-normal opacity-60">{tip.keys}</span>}</span>
      {tip.lines.slice(1).map((l, i) => <span key={i} className="block opacity-70">{l}</span>)}
    </div>
  );
}

export const Spinner = ({ className }: { className?: string }) => <span className={cn('spinner', className)} aria-hidden />;

// Icon-only button with a tooltip. `quiet` hides it until its row is hovered or focused.
export function IconBtn({ label, onClick, children, className, pressed, quiet, keys, disabled }: {
  label: string; onClick: () => void; children: ReactNode; className?: string; pressed?: boolean; quiet?: boolean; keys?: string; disabled?: boolean;
}) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={pressed} onClick={onClick} disabled={disabled} data-tip={label} data-tip-keys={keys}
      className={cn('text-muted-foreground hover:text-foreground', quiet && !pressed && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100', pressed && 'bg-accent text-foreground', className)}>
      {children}
    </Button>
  );
}

// Segmented control.
export function Seg<T extends string | number>({ options, isOn, onPick, label, disabled, className }: {
  options: readonly (readonly [T, ReactNode])[]; isOn: (v: T) => boolean; onPick: (v: T) => void; label: string; disabled?: boolean; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('seg', className)}>
      {options.map(([v, text]) => <button key={String(v)} type="button" className="seg-item" aria-pressed={isOn(v)} disabled={disabled} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}

// A section of the right rail: title, optional meta on the right, optional actions.
// Every panel on the page: icon + title + meta on the left, actions on the right, a body that scrolls on its own.
export function Card({ icon, title, meta, actions, children, label, className, bodyClassName }: {
  icon: ReactNode; title: string; meta?: ReactNode; actions?: ReactNode; children: ReactNode; label?: string; className?: string; bodyClassName?: string;
}) {
  return (
    <section aria-label={label || title} className={cn('card', className)}>
      <header className="card-head">
        <h2 className="card-title">{icon}{title}</h2>
        {meta != null && <span className="t-small num text-muted-foreground">{meta}</span>}
        {actions && <div className="ml-auto flex items-center gap-0.5">{actions}</div>}
      </header>
      <div className={cn('card-body', bodyClassName)}>{children}</div>
    </section>
  );
}

// "**6 people waiting**" → bold; everything else plain text (it comes from Claude; never rendered as HTML).
export function Rich({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i} className="font-semibold text-foreground">{part}</b> : part))}</>;
}

// Text from Claude → plain text with [label](url) links, bare https:// URLs, **bold**, and bare Linear IDs (TRA-163) linked to your workspace.
// Only http(s) links are rendered; nothing is ever injected as HTML.
const TOKEN = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|\b([A-Z][A-Z0-9]{1,6}-\d{1,6})\b|(?:\bMR\s?!?|(?<![\w!])!)(\d{1,6})\b|(https?:\/\/[^\s<>()[\]"']*[^\s<>()[\]"'.,;:!?])/g;
// Markdown links reduced to their labels, for places that can't hold a link (inside a button, a tooltip, a checkbox label).
export const unlinked = (t: string) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
// A short name for a bare URL: "MR !795", "TRA-279", else the app or site it points to.
const urlLabel = (u: string) => {
  const mr = u.match(/\/merge_requests\/(\d+)/), li = u.match(/linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/);
  if (mr) return `MR !${mr[1]}`; if (li) return li[1].toUpperCase();
  const app = hostLabel(u); return app !== 'source' ? app : (() => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } })();
};
// Bare references that can be linked because their URL was seen somewhere: "MR 1028" / "MR !1028" / "!1028" (GitLab) and "FAL-327" (Linear).
export function refsFrom(urls: (string | undefined)[]) {
  const refs = new Map<string, string>();
  for (const u of urls) {
    if (!u) continue;
    const mr = u.match(/\/merge_requests\/(\d+)/); if (mr) refs.set(`MR${mr[1]}`, u);
    const li = u.match(/linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/); if (li) refs.set(li[1].toUpperCase(), u);
  }
  return refs;
}
export function Linked({ text, linear: own, refs: mine }: { text: string; linear?: { base: string; keys: Set<string> } | null; refs?: Map<string, string> }) {
  // What the caller passed wins; every link seen anywhere in memory fills the gaps.
  const all = useHomi((s) => linkIndex(s.M)), linear = own ?? all.linear;
  const refs = { has: (k: string) => !!(mine?.has(k) || all.refs.has(k)), get: (k: string) => mine?.get(k) ?? all.refs.get(k) };
  const out: ReactNode[] = [];
  let last = 0, k = 0;
  for (const m of text.matchAll(TOKEN)) {
    out.push(text.slice(last, m.index));
    if (m[1]) out.push(<AppLink key={k++} href={m[2]}>{m[1]}</AppLink>);
    else if (m[3]) out.push(<b key={k++} className="font-semibold text-foreground">{m[3]}</b>);
    else if (m[4] && refs.has(m[4])) out.push(<AppLink key={k++} href={refs.get(m[4])!}>{m[4]}</AppLink>);
    else if (m[4] && linear && linear.keys.has(m[4].split('-')[0])) out.push(<AppLink key={k++} href={`${linear.base}${m[4]}`}>{m[4]}</AppLink>);
    else if (m[5] && refs.has(`MR${m[5]}`)) out.push(<AppLink key={k++} href={refs.get(`MR${m[5]}`)!}>{m[0]}</AppLink>);
    else if (m[6]) out.push(<AppLink key={k++} href={m[6]}>{urlLabel(m[6])}</AppLink>);
    else out.push(m[0]);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

// "Open in …" from the link itself, not from which reader found it.
// The app a link points to, as its logo; anything else gets a plain link glyph. Used in front of every link.
export const LINK_LOGO: Record<string, string> = {
  GitLab: 'brands/gitlab.svg', Linear: LOGO.linear, Slack: LOGO.slack, Gmail: LOGO.gmail, Calendar: LOGO.calendar, Notion: LOGO.notion, Drive: LOGO.drive, Teams: LOGO.teams,
};
// Source citations (meeting prep): one quiet pill per source, app icon + a short name; the full title is the tooltip.
// "Slack: Brian Lee in #squad-payments…" shows as "Brian Lee"; hovering shows "Brian Lee in #squad-payments…". Messages from the same Slack thread count once.
const splitTitle = (t: string) => { const m = t.replace(/^(slack|teams|gmail|calendar|notion|drive|linear|gitlab|google \w+)\s*:\s*/i, '').trim().match(/^(.*?)(?:\s+in\s+|\s*[,·]\s*)?(#[\w-]+)?$/); return { name: m?.[1] || t, channel: m?.[2] || '' }; };
const sourceKey = (u: string) => { const m = u.match(/slack\.com\/archives\/(\w+)\/p\d+.*thread_ts=([\d.]+)/); return m ? `${m[1]}:${m[2]}` : u; };
const uniqSources = (sources: { title: string; url: string }[], skip = '') => { const seen = new Set<string>(); return sources.filter((s) => { const k = sourceKey(s.url); if (seen.has(k) || skip.includes(s.url)) return false; seen.add(k); return true; }); };
// A citation's tooltip: who and where on the first line, what it is underneath ("Josh in #releases: KMS release thread").
const citeTip = (title: string) => { const i = title.indexOf(': '); return i > 0 ? `${title.slice(0, i)}\n${title.slice(i + 2)}` : title; };
// Compact citations at the end of a line: just the app icons, each a link with the full title on hover (meeting prep points).
export function Cites({ sources, skip = '' }: { sources: { title: string; url: string }[]; skip?: string }) {
  const list = uniqSources(sources, skip);
  if (!list.length) return null;
  return (
    <span className="ml-1 inline-flex gap-px align-[-3px] whitespace-nowrap">
      {list.slice(0, 4).map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener" aria-label={`Source: ${s.title}`} data-tip={citeTip(s.title)} className="cite"><LinkIcon url={s.url} bare /></a>)}
      {list.length > 4 && <span className="t-meta text-faint" data-tip={list.slice(4).map((s) => s.title).join('\n')}>+{list.length - 4}</span>}
    </span>
  );
}
export function Sources({ sources, skip = '' }: { sources: { title: string; url: string }[]; skip?: string }) {
  const list = uniqSources(sources, skip);
  if (!list.length) return null;
  const shown = list.slice(0, 3), more = list.slice(3);
  return (
    <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
      {shown.map((s) => { const t = splitTitle(s.title); return <a key={s.url} href={s.url} target="_blank" rel="noopener" data-tip={citeTip(s.title)} className="chip"><LinkIcon url={s.url} /><span className="min-w-0 truncate">{t.name}</span></a>; })}
      {more.length > 0 && <span className="t-meta text-faint" data-tip={more.map((s) => s.title).join('\n')}>+{more.length}</span>}
    </span>
  );
}

// bare: no "Slack"/"Linear" hover label of its own (when the parent shows a richer tooltip).
export function LinkIcon({ url, bare }: { url: string; bare?: boolean }) {
  const app = hostLabel(url), src = LINK_LOGO[app];
  return src ? <img src={src} alt="" data-tip={bare ? undefined : app} draggable={false} className={cn('mr-1 inline-block size-3.5 align-[-2px] select-none', (app === 'Linear' || app === 'Notion') && 'dark:invert')} />
    : <LinkSimple className="mr-0.5 inline-block size-3.5 align-[-2px]" aria-hidden />;
}
// A link with its app icon in front: [GitLab] MR !1024
export function AppLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener" className="link"><LinkIcon url={href} />{children}</a>;
}

export function hostLabel(url: string) {
  const h = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
  return h.includes('linear.app') ? 'Linear' : h.includes('slack.com') ? 'Slack' : h.includes('teams.microsoft') || h.includes('teams.live') ? 'Teams' : h.includes('mail.google') ? 'Gmail' : h.includes('calendar') || url.includes('/calendar/') ? 'Calendar'
    : h.includes('notion.') ? 'Notion' : h.includes('docs.google') || h.includes('drive.google') ? 'Drive' : h.includes('gitlab') ? 'GitLab' : h.includes('github') ? 'GitHub' : 'source';
}

// Going? Yes / Maybe / No: changes your RSVP in Google Calendar, only when you click. Shows the current answer.
export function RsvpButtons({ current, busy, onPick }: { current?: string; busy: boolean; onPick: (r: 'accepted' | 'tentative' | 'declined') => void }) {
  return (
    <div className="flex items-center gap-3">
      <span className="t-small text-muted-foreground">Going?</span>
      <Seg label="RSVP" disabled={busy} options={[['accepted', 'Yes'], ['tentative', 'Maybe'], ['declined', 'No']] as const} isOn={(v) => current === v} onPick={(v) => current !== v && onPick(v)} />
      {busy && <span className="working"><Spinner />Updating your calendar…</span>}
    </div>
  );
}

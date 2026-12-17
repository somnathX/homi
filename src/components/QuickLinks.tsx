// Quick links in the top bar: your own bookmarks as icon-only tiles (name on hover), each opening in a new tab (staging, the client's Jira, the GitLab group…).
// Drag a link by its handle (or focus the handle and press ↑/↓) to change the order. Stored in this browser (localStorage); the helper never sees them. + comes first; links that don't fit wrap onto a hidden second line (never half cut off), and the + list opens them all.
import { useLayoutEffect, useRef, useState } from 'react';
import { DotsSixVertical, PencilSimple, Plus, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { hostLabel, LINK_LOGO } from '@/components/bits';
import { cn } from '@/lib/utils';

type QL = { name: string; url: string };
const KEY = 'homi-links';
const load = (): QL[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
// Known apps get their logo; anything else gets Chrome's cached favicon (extension only, "favicon" permission), else a letter.
const ext = location.protocol === 'chrome-extension:';

// `big`: the icon-only tile in the top bar (18px, name on hover; on a light chip in dark mode so dark logos stay visible); otherwise 16px beside the name.
function Icon({ l, big = false }: { l: QL; big?: boolean }) {
  const [bad, setBad] = useState(false), logo = LINK_LOGO[hostLabel(l.url)];
  const src = logo || (ext && !bad ? `/_favicon/?pageUrl=${encodeURIComponent(l.url)}&size=32` : '');
  return src ? <img src={src} alt="" draggable={false} onError={() => setBad(true)} className={cn('select-none', big ? 'size-[18px] dark:size-5 dark:rounded-[5px] dark:bg-[#F4F1EE] dark:p-[2px]' : 'size-4')} />
    : <span className={cn('flex items-center justify-center rounded bg-muted font-semibold text-muted-foreground uppercase', big ? 'size-[18px] text-[11px] dark:size-5 dark:rounded-[5px]' : 't-meta size-4')}>{l.name[0]}</span>;
}

// Slide children to their new places when the order changes (FLIP: measure, then animate from the old spot). Children carry data-k.
function useSlide<T extends HTMLElement>(order: string) {
  const ref = useRef<T>(null), last = useRef<{ order: string; at: Map<string, DOMRect> } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) { last.current = null; return; }
    const kids = [...el.children].filter((c): c is HTMLElement => !!(c as HTMLElement).dataset.k);
    const at = new Map(kids.map((c) => [c.dataset.k!, c.getBoundingClientRect()]));
    const prev = last.current;
    if (prev && prev.order !== order && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      for (const c of kids) {
        const k = c.dataset.k!, a = prev.at.get(k), b = at.get(k)!;
        if (a && (a.left !== b.left || a.top !== b.top)) c.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    last.current = { order, at };
  });
  return ref;
}

export function QuickLinks() {
  const [links, setLinks] = useState(load), [name, setName] = useState(''), [url, setUrl] = useState(''), [edit, setEdit] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const order = links.map((l) => l.url).join('\n'), listRef = useSlide<HTMLUListElement>(order), barRef = useSlide<HTMLElement>(order);
  const save = (next: QL[]) => { setLinks(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private window: keep for this tab */ } };
  const add = () => {
    const u = /^[a-z]+:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    try { new URL(u); } catch { return; }
    const l = { name: name.trim() || host(u), url: u };
    save(edit === null ? [...links, l] : links.map((x, k) => (k === edit ? l : x))); reset();
  };
  const reset = () => { setName(''); setUrl(''); setEdit(null); };
  const startEdit = (i: number) => { setEdit(i); setName(links[i].name); setUrl(links[i].url); };
  // Move link `from` to position `to`; the link being edited keeps its edit state.
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= links.length) return;
    const next = [...links]; next.splice(to, 0, next.splice(from, 1)[0]); save(next);
    if (edit !== null) setEdit(next.indexOf(links[edit]));
  };
  return (
    <nav ref={barRef} aria-label="Quick links" className="flex h-8 min-w-0 flex-wrap items-center gap-0.5 overflow-hidden border-l pl-2.5 max-[900px]:hidden">
      <Popover onOpenChange={(o) => { if (!o) reset(); }}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={links.length ? 'Edit quick links' : 'Add quick links'} data-tip={links.length ? 'Edit quick links' : 'Add quick links'} className="flex-none text-muted-foreground hover:text-foreground">
            <Plus />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[320px] p-3">
          <p className="label">Quick links</p>
          {links.length > 0 && (
            <ul ref={listRef} className="mt-2 space-y-0.5">
              {links.map((l, i) => (
                // While dragging, the list makes room live: the dragged link takes the slot under the pointer and the others slide aside.
                <li key={l.url} data-k={l.url} draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDrag(null)}
                  onDragOver={(e) => { if (drag === null) return; e.preventDefault(); if (drag !== i) { move(drag, i); setDrag(i); } }} onDrop={(e) => { e.preventDefault(); setDrag(null); }}
                  className={cn('group/ql flex items-center gap-1 rounded-md bg-popover py-1 pr-0.5 pl-0.5 hover:bg-accent', edit === i && 'bg-accent', drag === i && 'bg-accent opacity-60')}>
                  <button type="button" aria-label={`Move ${l.name}. Use the up and down arrow keys.`} data-tip="Drag to reorder"
                    onKeyDown={(e) => { const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : null; if (to === null) return; e.preventDefault(); move(i, to);
                      requestAnimationFrame(() => (document.querySelectorAll<HTMLButtonElement>('[data-ql-handle]')[to] ?? null)?.focus()); }}
                    data-ql-handle className="grid h-6 w-4 flex-none cursor-grab place-items-center rounded text-faint opacity-0 group-hover/ql:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"><DotsSixVertical weight="bold" className="size-3.5" /></button>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-2.5 hover:underline"><Icon l={l} /><span className="t-body min-w-0 truncate">{l.name}</span></a>
                  <span className="t-meta mx-1.5 max-w-[110px] truncate text-faint">{host(l.url)}</span>
                  <Button variant="ghost" size="icon-xs" aria-label={`Edit ${l.name}`} data-tip="Edit" onClick={() => startEdit(i)}><PencilSimple /></Button>
                  <Button variant="ghost" size="icon-xs" aria-label={`Remove ${l.name}`} data-tip="Remove" onClick={() => { save(links.filter((_, k) => k !== i)); if (edit !== null) reset(); }}><X /></Button>
                </li>
              ))}
            </ul>
          )}
          <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input className="field" aria-label="Link address" placeholder="Address, e.g. jira.client.com/board" value={url} onChange={(e) => setUrl(e.target.value)} />
            <div className="flex gap-2">
              <input className="field" aria-label="Link name" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
              {edit !== null && <Button type="button" variant="ghost" onClick={reset}>Cancel</Button>}
              <Button type="submit" disabled={!url.trim()}>{edit === null ? 'Add' : 'Save'}</Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
      {links.map((l) => (
        <a key={l.url} data-k={l.url} href={l.url} target="_blank" rel="noopener noreferrer" aria-label={l.name} data-tip={`${l.name} · ${host(l.url)}`} className="flex size-8 flex-none items-center justify-center rounded-md hover:bg-accent">
          <Icon l={l} big />
        </a>
      ))}
    </nav>
  );
}

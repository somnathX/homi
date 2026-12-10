// Settings dialog: five panes. Everything except Appearance lives in the helper (~/.homi/config.json, instructions.md, recap-prompt.md).
import { useEffect, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Logo, Seg, Spinner } from '@/components/bits';
import { helper, SOURCES, SOURCE_NAME } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { setClock12, setModal, setTheme, setUserName, useHomi, type Theme } from '@/store';

const PANES = [['general', 'General'], ['profile', 'Profile'], ['sources', 'Sources'], ['instructions', 'Instructions'], ['schedule', 'Schedule and models'], ['usage', 'Usage']] as const;
type Pane = (typeof PANES)[number][0];
const CONN: Record<string, [string, string]> = {
  connected: ['bg-success', 'Connected'], 'needs-auth': ['bg-destructive', 'Sign-in needed'], pending: ['bg-warning', 'Starting up'], failed: ['bg-destructive', 'Failed'], missing: ['bg-destructive', 'Not added'],
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
interface Cfg { name: string; role: string; watched_channels: string[]; work_hours: { days: number[]; start: number; end: number }; models: Record<'worker' | 'recap' | 'prep' | 'chat', string>; timezone: string; voice: string; voices: string[] }
const VOICE_NAME: Record<string, string> = { bm_george: 'George (British)', bf_emma: 'Emma (British)', am_michael: 'Michael (American)', af_heart: 'Heart (American)' };
const MODEL_OPTS = [['haiku', 'Haiku'], ['sonnet', 'Sonnet'], ['opus', 'Opus']] as const;

// One setting: title, optional explanation, then the control.
function Setting({ title, hint, action, children }: { title: string; hint?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-b py-6 first:pt-0 last:border-b-0 last:pb-0">
      <div className="mb-3 flex items-start justify-between gap-4">
        <div><h3 className="t-body font-semibold">{title}</h3>{hint && <p className="t-small mt-0.5 max-w-[60ch] text-muted-foreground">{hint}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}
const saved = (what = 'Saved. Applies from the next refresh.') => toast.success(what);
const failed = () => toast.error("Couldn't save. Check the helper.");

function Channels({ cfg, save }: { cfg: Cfg; save: (p: Partial<Cfg>) => void }) {
  const [chans, setChans] = useState<string[] | null>(null), [bad, setBad] = useState(false), [open, setOpen] = useState(false), [q, setQ] = useState('');
  const load = (refresh: boolean) => { setChans(null); setBad(false); helper('/slack/channels' + (refresh ? '?refresh=1' : '')).then((c) => setChans(c.channels), () => setBad(true)); };
  useEffect(() => load(false), []);
  const add = (c: string) => { save({ watched_channels: [...cfg.watched_channels, c] }); setQ(''); };
  const typed = '#' + q.trim().replace(/^#/, '').toLowerCase();
  const options = (chans || []).filter((c) => !cfg.watched_channels.includes(c));
  return (
    <Setting title="Watched Slack channels" hint="Every thread in these channels shows up in the inbox under Watched."
      action={<Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => load(true)}>Reload list</Button>}>
      <div className="flex flex-wrap items-center gap-2">
        {cfg.watched_channels.map((c) => (
          <span key={c} className="t-small inline-flex h-8 items-center gap-1 rounded-md bg-muted pr-1 pl-2.5">
            {c}<button className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`Stop watching ${c}`} onClick={() => save({ watched_channels: cfg.watched_channels.filter((x) => x !== c) })}><X className="size-3.5" /></button>
          </span>
        ))}
        <Popover modal open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild><Button variant="outline" size="sm">{chans ? 'Add a channel' : bad ? 'Add a channel' : 'Loading your channels…'}</Button></PopoverTrigger>
          <PopoverContent className="w-72 p-0" align="start">
            <Command>
              <CommandInput value={q} onValueChange={setQ} placeholder={chans ? `Search ${chans.length} channels` : 'Search channels'} aria-label="Add a Slack channel to watch" />
              <CommandList>
                <CommandEmpty>{chans ? (q ? 'No match.' : "You're watching all of them.") : bad ? "Couldn't load your channels." : 'Loading your channels…'}</CommandEmpty>
                <CommandGroup>
                  {options.map((c) => <CommandItem key={c} value={c} onSelect={() => add(c)}>{c}</CommandItem>)}
                  {q.trim() && /^#[a-z0-9._-]{1,80}$/.test(typed) && !options.some((c) => c.includes(typed.slice(1))) && !cfg.watched_channels.includes(typed) && (
                    <CommandItem forceMount value={`add ${typed}`} onSelect={() => add(typed)}>Add {typed} anyway</CommandItem>
                  )}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
    </Setting>
  );
}

// Text settings with unsaved edits (by path), so closing Settings or switching pane can ask first.
const dirty = new Set<string>();
const leave = () => !dirty.size || confirm('Discard your unsaved changes?');
// A text file kept by the helper (standing instructions, recap prompt). If it can't be loaded, nothing is editable,
// so a Save can't replace the real file with an empty box.
function TextSetting({ title, hint, path, rows, placeholder, okText }: { title: string; hint: React.ReactNode; path: string; rows: number; placeholder?: string; okText: string }) {
  const [text, setText] = useState<string | null>(null), [was, setWas] = useState(''), [max, setMax] = useState(4000), [bad, setBad] = useState(false);
  useEffect(() => { helper(path).then((r) => { setText(r.text); setWas(r.text); setMax(r.max); }, () => setBad(true)); }, [path]);
  useEffect(() => { if (text !== null && text !== was) dirty.add(path); else dirty.delete(path); return () => { dirty.delete(path); }; }, [text, was, path]);
  if (bad) return <Setting title={title} hint={hint}><p className="t-body text-muted-foreground">Couldn't load this from the helper. Close Settings and try again.</p></Setting>;
  return (
    <Setting title={title} hint={hint}
      action={<span className="flex gap-2">
        <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={text === null}
          onClick={() => confirm(`Replace your ${title.toLowerCase()} with Homi's default?`) && helper(path, 'DELETE').then((r) => { setText(r.text); setWas(r.text); saved('Back to the default.'); }, failed)}>Reset to default</Button>
        <Button size="sm" disabled={text === null || text === was} onClick={() => helper(path, 'PUT', { text }).then((r) => { setText(r.text); setWas(r.text); saved(okText); }, failed)}>Save</Button>
      </span>}>
      <textarea rows={rows} value={text ?? ''} disabled={text === null} maxLength={max} onChange={(e) => setText(e.target.value)} aria-label={title} placeholder={placeholder} className="field t-small resize-y" />
    </Setting>
  );
}

// Usage: Claude Code's API-equivalent cost per run. On a claude.ai plan it isn't billed per run; it shows how hard Homi works the plan.
const LABEL: Record<string, string> = { refresh: 'Hourly refresh', recap: 'Briefing', 'recap-ask': 'Questions on the briefing', notes: 'Meeting notes', 'notes-merge': 'Notes into the briefing', chat: 'Ask and item actions', prep: 'Meeting prep', rsvp: 'RSVP', note: 'Voice notes', other: 'Other' };
function Usage() {
  type Tok = { cost: number; runs: number; input?: number; output?: number; cache_read?: number; cache_write?: number };
  const [u, setU] = useState<Record<string, Tok & { by: Record<string, Tok> }> | null>(null);
  useEffect(() => { helper('/usage').then(setU, () => setU({})); }, []);
  if (!u) return <p className="working"><Spinner />Loading usage…</p>;
  const days = Object.keys(u).sort().reverse(), today = new Date().toLocaleDateString('en-CA');
  const sum = (ks: string[]) => ks.reduce((n, k) => n + u[k].cost, 0), week = days.slice(0, 7);
  const t = u[today], usd = (n: number) => `$${n.toFixed(2)}`;
  const k = (n = 0) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
  const tokIn = (x: Tok) => k((x.input || 0) + (x.cache_read || 0) + (x.cache_write || 0));
  const stats: [string, string, string][] = [
    ['Today', usd(t?.cost ?? 0), `${t?.runs ?? 0} runs`],
    ['Last 7 days', usd(sum(week)), `${week.reduce((n, d) => n + u[d].runs, 0)} runs`],
    ['Daily average', usd(week.length ? sum(week) / week.length : 0), `over ${week.length || 0} day${week.length === 1 ? '' : 's'}`],
  ];
  return (
    <>
      <Setting title="Usage" hint="The cost Claude Code reports for each run, as if it were billed through the API. On your claude.ai plan nothing is charged per run; this shows how much of the plan Homi uses.">
        <dl className="grid grid-cols-3 gap-6">
          {stats.map(([label, value, note]) => <div key={label}><dt className="t-small text-muted-foreground">{label}</dt><dd className="t-display num mt-1">{value}</dd><dd className="t-meta num mt-0.5 text-muted-foreground">{note}</dd></div>)}
        </dl>
      </Setting>
      {t && (
        <Setting title="Today, by type">
          <table className="t-small w-full">
            <thead><tr className="text-left text-muted-foreground"><th className="pb-2 font-normal">Type</th><th className="pb-2 text-right font-normal">Runs</th><th className="pb-2 text-right font-normal">Tokens in</th><th className="pb-2 text-right font-normal">Tokens out</th><th className="pb-2 text-right font-normal">Cost</th></tr></thead>
            <tbody className="num">
              {Object.entries(t.by).sort((a, b) => b[1].cost - a[1].cost).map(([key, v]) => (
                <tr key={key} className="border-t"><td className="py-2">{LABEL[key] || key}</td><td className="py-2 text-right">{v.runs}</td><td className="py-2 text-right">{v.input !== undefined ? tokIn(v) : '–'}</td><td className="py-2 text-right">{v.input !== undefined ? k(v.output) : '–'}</td><td className="py-2 text-right">{usd(v.cost)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="t-meta mt-3 text-muted-foreground">Every run is also logged with its tokens, time and model in ~/.homi/runs.jsonl.</p>
        </Setting>
      )}
    </>
  );
}

function Sources({ cfg, save }: { cfg: Cfg; save: (p: Partial<Cfg>) => void }) {
  const health = useHomi((s) => s.health);
  const [errors, setErrors] = useState<Record<string, string>>({}), [conns, setConns] = useState<Record<string, string> | null | 'error'>(null);
  const check = () => { setConns(null); helper('/connections').then(setConns, () => setConns('error')); };
  useEffect(() => { helper('/status').then((st) => setErrors(st.errors || {}), () => {}); check(); }, []);
  return (
    <>
      <Setting title="Connections" hint="Homi uses the connectors on your claude.ai account (claude.ai → Settings → Connectors). GitLab has no connector there: Homi reads your GitLab To-Do list with the glab command-line tool, so run glab auth login once to fix it."
        action={<Button variant="ghost" size="xs" className="text-muted-foreground" onClick={check}>Check again</Button>}>
        {conns === 'error' ? <p className="t-body text-muted-foreground">Couldn't check. Is Claude Code signed in?</p> : (
          <ul className="rows">
            {SOURCES.map((s) => {
              const last = health?.last_run?.sources?.[s], err = errors[s], st = conns ? CONN[conns[s]] || CONN.failed : null;
              return (
                <li key={s} className="flex items-center gap-3 py-2.5">
                  <Logo src={s} className="size-[18px]" />
                  <div className="min-w-0 flex-1"><p className="t-body">{SOURCE_NAME[s]}</p>
                    <p className={cn('t-meta truncate', err ? 'text-danger-ink' : 'text-muted-foreground')}>{err ? `Last refresh failed: ${err}` : last === 'done' ? 'Last refresh worked' : last ? `Last refresh: ${last}` : 'Not refreshed yet'}</p></div>
                  {st ? <span className="t-small flex items-center gap-2 text-muted-foreground"><span className={cn('dot', st[0])} />{st[1]}</span> : <Spinner />}
                </li>
              );
            })}
          </ul>
        )}
      </Setting>
      <Channels cfg={cfg} save={save} />
    </>
  );
}

function Schedule({ cfg, save }: { cfg: Cfg; save: (p: Partial<Cfg>) => void }) {
  const wh = cfg.work_hours;
  const hour = (v: number, on: (n: number) => void, label: string) => (
    <Select value={String(v)} onValueChange={(x) => on(+x)}>
      <SelectTrigger size="sm" className="num w-[92px]" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{Array.from({ length: 24 }, (_, i) => <SelectItem key={i} value={String(i)} className="num">{String(i).padStart(2, '0')}:00</SelectItem>)}</SelectContent>
    </Select>
  );
  return (
    <>
      <Setting title="Automatic refresh" hint={`Hourly on the days and between the hours you choose (Mac time, ${cfg.timezone}). The first run each day also rebuilds the briefing.`}>
        <div className="flex flex-wrap items-center gap-3">
          <Seg label="Days" options={DAYS.map((d, i) => [i, d] as const)} isOn={(i) => wh.days.includes(i)} onPick={(i) => save({ work_hours: { ...wh, days: wh.days.includes(i) ? wh.days.filter((x) => x !== i) : [...wh.days, i] } })} />
          <span className="t-body flex items-center gap-2 text-muted-foreground">from {hour(wh.start, (v) => save({ work_hours: { ...wh, start: v } }), 'From')} to {hour(wh.end, (v) => save({ work_hours: { ...wh, end: v } }), 'To')}</span>
        </div>
      </Setting>
      {([['worker', 'Reader model', 'Used by the hourly readers. Haiku is fastest and lightest on your plan; Opus reads most carefully.'],
        ['recap', 'Briefing model', 'Used once a morning and when you rebuild the briefing. Opus is closest to your Claude chat recap.'],
        ['chat', 'Ask model', 'Answers in Ask (⌘K) and the actions on an item: reply drafts, explanations, todos.'],
        ['prep', 'Meeting model', 'Meeting prep, meeting notes from a transcript, and checking a todo.']] as const).map(([k, title, hint]) => (
        <Setting key={k} title={title} hint={hint}>
          <Seg label={title} options={MODEL_OPTS} isOn={(m) => cfg.models[k] === m} onPick={(m) => save({ models: { ...cfg.models, [k]: m } })} />
        </Setting>
      ))}
    </>
  );
}

// Text field saved when it loses focus (or on Enter).
const TextField = ({ value, max, placeholder, label, onSave }: { value: string; max: number; placeholder: string; label: string; onSave: (v: string) => void }) => (
  <Input key={value} defaultValue={value} maxLength={max} placeholder={placeholder} aria-label={label} className="max-w-md"
    onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== value) onSave(v); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
);
const ZONES = Intl.supportedValuesOf('timeZone');
function Profile({ cfg, save }: { cfg: Cfg; save: (p: Partial<Cfg>) => void }) {
  return (
    <>
      <Setting title="Your name" hint="Used in the greeting, and so Homi knows which messages mention you.">
        <TextField value={cfg.name} max={60} placeholder="e.g. Alex Morgan" label="Your name" onSave={(name) => save({ name })} />
      </Setting>
      <Setting title="Your role" hint="Told to Homi on every run, so it judges what matters the way someone in your job would.">
        <TextField value={cfg.role} max={120} placeholder="e.g. Engineering manager for the payments team" label="Your role" onSave={(role) => save({ role })} />
      </Setting>
      <Setting title="Time zone" hint="For your work hours, the briefing window and times in the briefing.">
        <Select value={cfg.timezone} onValueChange={(timezone) => save({ timezone })}>
          <SelectTrigger size="sm" className="w-64" aria-label="Time zone"><SelectValue /></SelectTrigger>
          <SelectContent className="max-h-72">{(ZONES.includes(cfg.timezone) ? ZONES : [cfg.timezone, ...ZONES]).map((z) => <SelectItem key={z} value={z}>{z.replace(/_/g, ' ')}</SelectItem>)}</SelectContent>
        </Select>
      </Setting>
      <Setting title="Briefing voice" hint="The voice that reads your spoken briefing. Made on this Mac; nothing leaves it.">
        <Seg label="Briefing voice" options={cfg.voices.map((v) => [v, VOICE_NAME[v] || v] as const)} isOn={(v) => cfg.voice === v} onPick={(voice) => save({ voice })} />
      </Setting>
    </>
  );
}

function General() {
  const theme = useHomi((s) => s.theme), clock12 = useHomi((s) => s.clock12), health = useHomi((s) => s.health), helperState = useHomi((s) => s.helper);
  return (
    <>
      <Setting title="Appearance" hint="Auto follows your Mac.">
        <Seg label="Appearance" options={[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as const} isOn={(t) => theme === t} onPick={(t: Theme) => setTheme(t)} />
      </Setting>
      <Setting title="Clock" hint="The clock in the top bar. Clicking it also switches.">
        <Seg label="Clock" options={[['24', '24-hour'], ['12', '12-hour']] as const} isOn={(v) => (v === '12') === clock12} onPick={(v) => setClock12(v === '12')} />
      </Setting>
      <Setting title="Keyboard shortcuts" hint="Press ? anywhere to see them." action={<Button variant="outline" size="sm" onClick={() => setModal('help')}>Show shortcuts</Button>}>{null}</Setting>
      <Setting title="Helper" hint={helperState === 'ok' ? `Connected. Version ${health?.version ?? '?'} on 127.0.0.1:4848.` : 'The helper runs on this Mac and does all the reading. It is not connected.'}
        action={<Button variant="outline" size="sm" onClick={() => setModal('connect')}>{helperState === 'ok' ? 'Change token' : 'Connect'}</Button>}>{null}</Setting>
    </>
  );
}

function Panes({ pane }: { pane: Pane }) {
  const helperState = useHomi((s) => s.helper);
  const [cfg, setCfg] = useState<Cfg | null>(null), [bad, setBad] = useState(false);
  useEffect(() => { if (helperState === 'ok') helper('/config').then(setCfg, () => setBad(true)); }, [helperState]);
  const save = (patch: Partial<Cfg>) => helper('/config', 'PUT', patch).then((c) => { setCfg(c); setUserName(c.name); saved(); }, failed);
  if (pane === 'general') return <General />;
  if (helperState !== 'ok') return <div><p className="t-body text-muted-foreground">These settings live in the Homi helper on this Mac. Connect it first.</p><Button size="sm" className="mt-3" onClick={() => setModal('connect')}>Connect the helper</Button></div>;
  if (bad) return <p className="t-body text-muted-foreground">Couldn't load settings from the helper.</p>;
  if (pane === 'usage') return <Usage />;
  if (pane === 'instructions') return (
    <>
      <TextSetting title="What Homi should remember" path="/instructions" rows={6} okText="Saved. Homi uses it from the next refresh."
        hint="Standing instructions read on every refresh, briefing and chat. Homi starts you with a few defaults; change them to fit you. You can also say “remember that…” in Ask."
        placeholder={'- Alice is my manager; anything from her is urgent\n- Ignore Drive comments on old decks\n- Never bother me about #random'} />
      <TextSetting title="Briefing prompt" path="/recap-prompt" rows={12} okText="Saved. Used from the next briefing."
        hint={<>How Homi should think when it writes your briefing. It is used word for word; Homi only adds the time window, the sources and the layout. For an engineering-heavy example, see <a className="underline" href="https://github.com/somnathX/homi/blob/main/docs/prompts/engineering-leader.md" target="_blank" rel="noreferrer">engineering-leader.md</a>.</>} />
    </>
  );
  if (!cfg) return <p className="working"><Spinner />Loading…</p>;
  return pane === 'sources' ? <Sources cfg={cfg} save={save} /> : pane === 'profile' ? <Profile cfg={cfg} save={save} /> : <Schedule cfg={cfg} save={save} />;
}

export function Settings() {
  const open = useHomi((s) => s.modal === 'settings');
  const [pane, setPane] = useState<Pane>('general');
  return (
    <Dialog open={open} onOpenChange={(o) => !o && leave() && setModal(null)}>
      <DialogContent className="grid h-[min(640px,calc(100vh-48px))] grid-cols-[200px_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-[860px]">
        <nav className="border-r bg-rail p-4" aria-label="Settings sections">
          <DialogTitle className="t-title px-2.5 pt-1.5 pb-4">Settings</DialogTitle>
          <DialogDescription className="sr-only">Homi settings</DialogDescription>
          <ul className="space-y-0.5">
            {PANES.map(([id, label]) => (
              <li key={id}><button onClick={() => pane !== id && leave() && setPane(id)} aria-current={pane === id}
                className={cn('t-body w-full rounded-md px-2.5 py-1.5 text-left text-muted-foreground hover:text-foreground', pane === id && 'bg-accent font-medium text-foreground')}>{label}</button></li>
            ))}
          </ul>
        </nav>
        <div className="overflow-auto px-8 py-8">{open && <Panes key={pane} pane={pane} />}</div>
      </DialogContent>
    </Dialog>
  );
}

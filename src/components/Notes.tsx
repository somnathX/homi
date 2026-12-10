// The Notes tab of the Plan · Notes card (timestamped notes, typed or by voice) + the scratchpad drawer (draw or type). Saved in this browser only.
import { useEffect, useRef, useState } from 'react';
import { CaretRight, Copy, Microphone, PencilSimpleLine, Plus, Stop, User, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { HomiLogo, IconBtn, Seg, Spinner } from '@/components/bits';
import { hm, store } from '@/lib/homi';
import { cn } from '@/lib/utils';
import { addNote, addToPlan, cleanVoiceNote, getNotes, setNotes, setPad, useHomi, type NoteEntry } from '@/store';

const COLORS = [['ink', 'Ink'], ['#0f63ff', 'Blue'], ['#da3b3b', 'Red'], ['#dc880a', 'Yellow'], ['#17a25f', 'Green']] as const;
let saveTimer: ReturnType<typeof setTimeout>;
function usePadText() {
  const [text, setText] = useState(() => store.get('homi-pad-text', ''));
  useEffect(() => {
    const sync = (e: Event) => setText((e as CustomEvent<string>).detail);
    addEventListener('homi-note', sync);
    return () => removeEventListener('homi-note', sync);
  }, []);
  const update = (v: string) => { dispatchEvent(new CustomEvent('homi-note', { detail: v })); clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set('homi-pad-text', v), 300); };
  return [text, update] as const;
}

// Voice note: Chrome's speech recognition writes down what you say (it sends the audio to Google for that);
// on Stop, Homi cleans the text up in the background and adds it to Notes.
// Chrome speech-to-text, live. onDone gets the raw text when you press Stop (Notes cleans it; meeting notes keep it as it is).
export function useDictation(onDone: (text: string) => void = cleanVoiceNote, label = 'Voice note') {
  const [on, setOn] = useState(false), [heard, setHeard] = useState('');
  const rec = useRef<any>(null), finals = useRef(''), interim = useRef(''), wanted = useRef(false);
  // Closing the dialog or switching tabs while listening stops the microphone (otherwise onend restarts it forever).
  useEffect(() => () => { wanted.current = false; rec.current?.abort(); }, []);
  const start = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { toast.error("This browser can't do speech-to-text. Use Chrome."); return; }
    const r = new SR();
    r.continuous = true; r.interimResults = true; r.lang = navigator.language || 'en-US';
    r.onresult = (e: any) => {
      let tail = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finals.current += (finals.current ? ' ' : '') + t.trim(); else tail += t;
      }
      interim.current = tail;
      setHeard((finals.current + ' ' + tail).trim());
    };
    r.onerror = (e: any) => {
      if (e.error === 'no-speech') return;
      wanted.current = false; setOn(false);
      toast.error(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Microphone access is blocked for this page. Allow it in the address bar and try again.' : `${label} stopped: ${e.error}`);
    };
    r.onend = () => { if (wanted.current) { try { r.start(); } catch { /* already restarting */ } } }; // Chrome stops after a pause; keep listening until you press Stop
    finals.current = ''; interim.current = ''; setHeard(''); wanted.current = true; rec.current = r; setOn(true);
    r.start();
  };
  const stop = () => {
    wanted.current = false; setOn(false);
    rec.current?.stop();
    // The words still being recognised count too; Chrome only finalises them after stop(), too late for this.
    const text = (finals.current + ' ' + interim.current).trim();
    setHeard('');
    if (text) onDone(text); else toast("Didn't catch anything.");
  };
  return { on, heard, start, stop };
}

function useNotes() {
  const [notes, setLocal] = useState<NoteEntry[]>(getNotes);
  useEffect(() => { const sync = () => setLocal(getNotes()); addEventListener('homi-notes', sync); return () => removeEventListener('homi-notes', sync); }, []);
  return notes;
}
const sod = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const stamp = (iso: string | null, today: boolean) => (!iso ? 'Earlier' : today ? hm(new Date(iso)) : `${new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${hm(new Date(iso))}`);

// One note, in the same plain-row style as Plan: the text (four lines; click to edit), then one quiet line with the time
// and how it was made ("Typed", or "Voice note, cleaned up by Homi"). Add to Plan, copy and delete float on hover.
function NoteRow({ n, today }: { n: NoteEntry; today: boolean }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(n.text);
  const save = () => {
    setEditing(false);
    const all = getNotes();
    setNotes(draft.trim() ? all.map((x) => (x.id === n.id ? { ...x, text: draft.trim() } : x)) : all.filter((x) => x.id !== n.id));
  };
  const remove = () => {
    const all = getNotes(), i = all.findIndex((x) => x.id === n.id);
    setNotes(all.filter((x) => x.id !== n.id));
    toast('Note deleted', { action: { label: 'Undo', onClick: () => { const now = getNotes(); now.splice(i, 0, n); setNotes(now); } } });
  };
  return (
    <li className="group relative flex gap-3 py-2.5">
      <span className="flex h-[22px] w-5 flex-none items-center justify-center">{n.voice ? <Microphone className="size-3.5 text-muted-foreground" /> : <span className="dot bg-faint" />}</span>
      <div className="min-w-0 flex-1">
        {editing ? (
          <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save} onFocus={(e) => { const l = e.currentTarget.value.length; e.currentTarget.setSelectionRange(l, l); }} rows={Math.min(8, draft.split('\n').length + 1)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(n.text); setEditing(false); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); }}
            className="field resize-none" aria-label="Edit note" />
        ) : (
          <button className="entry-text line-clamp-4 block w-full text-left whitespace-pre-wrap text-foreground" data-tip="Click to edit" onClick={() => { setDraft(n.text); setEditing(true); }}>{n.text}</button>
        )}
        <p className="t-meta num mt-0.5 flex items-center gap-1.5 text-muted-foreground">
          {stamp(n.at, today)}<span className="text-faint">·</span>
          {n.voice ? <span className="flex items-center gap-1" data-tip="You spoke it; Homi cleaned up the transcript"><HomiLogo className="size-3" />Voice note</span> : <span className="flex items-center gap-1"><User className="size-3" weight="bold" />Typed</span>}
        </p>
      </div>
      {!editing && (
        <div className="absolute top-1.5 right-0 flex rounded-md border bg-background opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <IconBtn label="Add to Plan as a todo" onClick={() => addToPlan([n.text.split('\n')[0].slice(0, 200)])} className="size-7"><Plus /></IconBtn>
          <IconBtn label="Copy" onClick={() => navigator.clipboard?.writeText(n.text).then(() => toast('Copied'))} className="size-7"><Copy /></IconBtn>
          <IconBtn label="Delete note" onClick={remove} className="size-7"><X /></IconBtn>
        </div>
      )}
    </li>
  );
}

export const notesCount = () => getNotes().length;
// The Notes tab: the note field (voice and scratchpad beside it), today's notes, then older notes folded in "Earlier":
// yesterday by default, "Show older" reaches back 7 days, then 14, 28…, then everything.
export function NotesBody() {
  const notes = useNotes(), [text, setText] = useState(''), [open, setOpen] = useState(false), [days, setDays] = useState(1);
  const v = useDictation(), cleaning = useHomi((s) => Object.values(s.M.jobs).some((j) => j.kind === 'note' && j.status === 'running'));
  const add = () => { if (text.trim()) { addNote(text); setText(''); } };
  const start = sod(), from = start - days * 864e5, time = (n: NoteEntry) => (n.at ? Date.parse(n.at) : 0);
  const today = notes.filter((n) => time(n) >= start), older = notes.filter((n) => time(n) < start);
  const shown = older.filter((n) => time(n) >= from), rest = older.length - shown.length, span = days === 1 ? 'yesterday' : `last ${days} days`;
  return (
    <>
      <div className="flex items-start gap-1">
        {v.on ? (
          <div className="quiet flex-1">
            <p className="t-small flex items-center gap-2 font-medium text-destructive"><span className="dot animate-pulse bg-destructive" />Listening. Press stop when you are done.</p>
            <p className="t-body mt-1.5 max-h-24 overflow-auto">{v.heard || <span className="text-muted-foreground">Start talking.</span>}</p>
          </div>
        ) : (
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(5, text.split('\n').length)} aria-label="New note"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } }}
            placeholder="Add a note, then press Enter" className="field flex-1 resize-none" />
        )}
        <IconBtn label={v.on ? 'Stop and add to notes' : 'Record a voice note'} onClick={v.on ? v.stop : v.start} pressed={v.on} className={cn('mt-0.5', v.on && 'text-destructive hover:text-destructive')}>{v.on ? <Stop weight="fill" /> : <Microphone />}</IconBtn>
        <IconBtn label="Open the scratchpad" keys="S" onClick={() => setPad(true)} className="mt-0.5"><PencilSimpleLine /></IconBtn>
      </div>
      {cleaning && <p className="working mt-3"><Spinner />Turning your voice note into a clean note…</p>}
      <h3 className="label flex items-center gap-3 pt-3 pb-1.5 text-muted-foreground"><span className="w-5" />Today<span className="num -ml-1.5 font-normal text-faint">{today.length}</span></h3>
      <ul className="rows border-t">
        {today.map((n) => <NoteRow key={n.id} n={n} today />)}
        {!today.length && !cleaning && <li className="t-small py-2.5 pl-8 text-faint">Nothing yet today.</li>}
      </ul>
      {older.length > 0 && (
        <section className="mt-2 border-t">
          <button className="label flex w-full items-center gap-3 pt-2 pb-1.5 text-left text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)} aria-expanded={open}>
            <span className="flex w-5 flex-none justify-center"><CaretRight className={cn('size-3 transition-transform', open && 'rotate-90')} weight="bold" /></span>
            Earlier<span className="num -ml-1.5 font-normal text-faint">{shown.length} · {span}</span>
          </button>
          {open && (
            <ul className="rows border-t">
              {shown.map((n) => <NoteRow key={n.id} n={n} today={false} />)}
              {!shown.length && <li className="t-small py-2 pl-8 text-muted-foreground">No notes {days === 1 ? 'yesterday' : `in the ${span}`}.</li>}
              {rest > 0 && <li className="py-2 pl-8"><button className="t-small link" onClick={() => setDays(days >= 28 ? 36500 : days === 1 ? 7 : days * 2)}>{days >= 28 ? `Show all ${older.length}` : `Show older (last ${days === 1 ? 7 : days * 2} days)`}</button></li>}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

export function Scratchpad() {
  const open = useHomi((s) => s.padOpen);
  const [text, update] = usePadText();
  const [mode, setMode] = useState<'draw' | 'type'>('draw'), [tool, setTool] = useState<'pencil' | 'marker' | 'eraser'>('pencil'), [color, setColor] = useState<string>('ink');
  const canvas = useRef<HTMLCanvasElement>(null), drawing = useRef(false);

  const size = () => {
    const c = canvas.current; if (!c) return;
    const r = c.getBoundingClientRect(), dpr = devicePixelRatio || 1; if (!r.width) return;
    c.width = r.width * dpr; c.height = r.height * dpr;
    const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const img = store.get<string | null>('homi-pad-img', null);
    if (img) { const im = new Image(); im.onload = () => ctx.drawImage(im, 0, 0, r.width, r.height); im.src = img; }
  };
  useEffect(() => { if (!open) return; const id = requestAnimationFrame(size); addEventListener('resize', size); return () => { cancelAnimationFrame(id); removeEventListener('resize', size); }; }, [open]);

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget, ctx = c.getContext('2d')!;
    drawing.current = true; c.setPointerCapture(e.pointerId);
    ctx.beginPath(); ctx.moveTo(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.lineWidth = tool === 'marker' ? 14 : tool === 'eraser' ? 24 : 2.2;
    ctx.globalAlpha = tool === 'marker' ? 0.35 : 1;
    ctx.strokeStyle = color === 'ink' ? getComputedStyle(document.documentElement).getPropertyValue('--foreground') : color;
    ctx.lineCap = ctx.lineJoin = 'round';
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => { if (!drawing.current) return; const ctx = e.currentTarget.getContext('2d')!; ctx.lineTo(e.nativeEvent.offsetX, e.nativeEvent.offsetY); ctx.stroke(); };
  const up = () => { drawing.current = false; if (canvas.current) store.set('homi-pad-img', canvas.current.toDataURL()); };
  const clear = () => { const c = canvas.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); store.set('homi-pad-img', null); update(''); };

  return (
    <Sheet open={open} onOpenChange={setPad}>
      <SheetContent side="bottom" className="mx-auto h-[min(520px,66vh)] max-w-[1320px] gap-0 rounded-t-xl border-x" aria-describedby={undefined}>
        <SheetTitle className="sr-only">Scratchpad</SheetTitle>
        <SheetDescription className="sr-only">Draw or type. Saved in this browser.</SheetDescription>
        <div className="flex flex-wrap items-center gap-4 py-3 pr-14 pl-6">
          <span className="t-body font-semibold">Scratchpad</span>
          <Seg label="Mode" options={[['draw', 'Draw'], ['type', 'Type']] as const} isOn={(m) => mode === m} onPick={setMode} />
          {mode === 'draw' && <>
            <Seg label="Tool" options={[['pencil', 'Pencil'], ['marker', 'Marker'], ['eraser', 'Eraser']] as const} isOn={(t) => tool === t} onPick={setTool} />
            <div className="flex items-center gap-2" role="group" aria-label="Colour">
              {COLORS.map(([c, label]) => (
                <button key={c} aria-label={label} data-tip={label} aria-pressed={color === c} onClick={() => setColor(c)} style={{ background: c === 'ink' ? 'var(--foreground)' : c }}
                  className={cn('size-4 rounded-full', color === c && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')} />
              ))}
            </div>
          </>}
          <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={clear}>Clear</Button>
        </div>
        <div className="dot-grid relative mx-6 mb-6 flex-1 overflow-hidden rounded-lg border">
          <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up}
            className={cn('absolute inset-0 size-full touch-none cursor-crosshair', mode === 'type' && 'pointer-events-none')} />
          <textarea value={text} onChange={(e) => update(e.target.value)} aria-label="Scratchpad text" placeholder={mode === 'type' ? 'Type here' : ''}
            className={cn('t-lead absolute inset-0 size-full resize-none bg-transparent p-5 outline-none', mode === 'draw' && 'pointer-events-none')} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

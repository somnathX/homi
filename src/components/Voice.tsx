// Voice brief: the speaker button plays the current briefing read aloud. The briefing run writes a fresh spoken script
// (`spoken`) and the helper turns it into audio with Kokoro on this Mac, in the voice picked in Settings (helper/voice.js), so nothing
// leaves the machine. The audio is usually ready before you click; if not, the helper makes it (about 10 seconds).
// Captions: while it plays, the script shows at the bottom of the page one sentence at a time. Kokoro gives no word
// timings, so each sentence gets a share of the audio's length by its number of characters.
import { useEffect, useRef, useState } from 'react';
import { SpeakerHigh, Stop } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { IconBtn, Spinner } from '@/components/bits';
import { helperBlob, type Recap } from '@/lib/homi';

// Same script as helper/voice.js reads, so the captions match what you hear.
const plain = (t: string) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '');
const script = (r: Recap) => plain(r.spoken || [r.headline, ...r.waiting_on_you.slice(0, 3).map((a) => `${String(a.who).split(/[ ,]/)[0]}: ${a.todo || a.ask}.`)].join(' '));
const sentences = (t: string) => t.split(/(?<=[.!?]["')\]]*)\s+/).map((x) => x.trim().replace(/\.\.$/, ".")).filter(Boolean);

export function VoiceBrief({ r }: { r: Recap }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [line, setLine] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null), run = useRef(0);
  const lines = sentences(script(r));
  const stop = () => { run.current++; audio.current?.pause(); audio.current = null; setState('idle'); setLine(0); };
  useEffect(() => stop, []);
  const play = async () => {
    if (state !== 'idle') return stop();
    setState('loading');
    const mine = ++run.current;
    try {
      const blob = await helperBlob('/voice');
      if (mine !== run.current) return; // cancelled while it was loading
      const a = new Audio(URL.createObjectURL(blob));
      audio.current = a; a.onended = () => { URL.revokeObjectURL(a.src); stop(); };
      a.ontimeupdate = () => {
        const at = (a.currentTime / (a.duration || 1)) * lines.join('').length;
        let sum = 0, i = 0;
        while (i < lines.length - 1 && (sum += lines[i].length) <= at) i++;
        setLine(i);
      };
      await a.play(); setState('playing');
    } catch (e) { if (mine !== run.current) return; setState('idle'); toast("Couldn't play the briefing", { description: (e as Error).message }); }
  };
  return (
    <>
    <IconBtn label={state === 'playing' ? 'Stop' : state === 'loading' ? 'Getting the voice ready… (click to cancel)' : 'Brief me out loud'} onClick={play} pressed={state !== 'idle'} className="-my-1">
      {state === 'loading' ? <Spinner /> : state === 'playing' ? <Stop weight="fill" className="animate-pulse" /> : <SpeakerHigh />}
    </IconBtn>
    {state === 'playing' && lines.length > 0 && (
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-8 z-50 flex justify-center px-4">
        {/* No box: the canvas-coloured halo keeps the words readable over whatever sits underneath. Each new sentence rises in. */}
        <p key={line} className="max-w-[60ch] animate-in text-center text-[19px] leading-7 font-medium text-foreground duration-500 ease-out fade-in slide-in-from-bottom-2 [text-shadow:0_0_2px_var(--canvas),0_0_3px_var(--canvas),0_0_4px_var(--canvas),0_0_6px_var(--canvas),0_0_10px_var(--canvas),0_0_16px_var(--canvas),0_0_24px_var(--canvas),0_0_32px_var(--canvas)]">{lines[line]}</p>
      </div>
    )}
    </>
  );
}

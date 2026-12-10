// Connect (token) and keyboard shortcuts.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { saveToken, setModal, useHomi } from '@/store';

const KEYS: [string, [string[], string][]][] = [
  ['Anywhere', [[['⌘K', '/'], 'Ask Homi'], [['n'], 'New todo'], [['s'], 'Scratchpad'], [['m'], 'Priority matrix'], [['g'], 'Related'], [['\\'], 'Fold or open Plan and Today'], [[','], 'Settings'], [['[', ']'], 'Previous / next tab'], [['esc'], 'Close']]],
  ['In the inbox', [[['j', 'k'], 'Move down / up'], [['↵'], 'Open or close'], [['1', '2', '3'], 'Draft a short, friendly or detailed reply'], [['e'], 'Explain'], [['t'], 'Make todo'], [['d'], 'Dismiss']]],
];
const Key = ({ children }: { children: string }) => <kbd className="t-meta inline-grid h-6 min-w-6 place-items-center rounded-md border bg-muted px-1.5 font-sans font-medium text-subtle">{children}</kbd>;

export function Dialogs() {
  const modal = useHomi((s) => s.modal), helper = useHomi((s) => s.helper), version = useHomi((s) => s.health?.version);
  const close = (o: boolean) => { if (!o) setModal(null); };
  const [token, setToken] = useState(''), [err, setErr] = useState('');
  useEffect(() => { if (modal === 'connect') setErr(''); }, [modal]);
  const state = helper === 'auth' ? 'The helper is running, but this page has no token for it yet (or the token is wrong).' : helper === 'off' ? "Homi can't reach the helper on this Mac." : helper === 'ok' ? `Connected to helper ${version}.` : 'Checking…';

  return (
    <>
      <Dialog open={modal === 'connect'} onOpenChange={close}>
        <DialogContent className="gap-5 p-7 sm:max-w-[540px]">
          <DialogHeader className="gap-1"><DialogTitle className="t-title">Connect the Homi helper</DialogTitle><DialogDescription className="t-body">{state}</DialogDescription></DialogHeader>
          <ol className="t-body space-y-4">
            <li>
              <p><span className="font-medium">1. Start the helper.</span> <span className="text-muted-foreground">Once, in the folder you cloned Homi into; it then runs at every login.</span></p>
              <pre className="t-small mt-2 overflow-auto rounded-lg bg-muted px-3 py-2.5 font-mono select-all">npm run setup</pre>
            </li>
            <li>
              <p><span className="font-medium">2. Copy its token</span> <span className="text-muted-foreground">with this command, then paste it below.</span></p>
              <pre className="t-small mt-2 overflow-auto rounded-lg bg-muted px-3 py-2.5 font-mono select-all">npm run --silent token | pbcopy</pre>
            </li>
          </ol>
          <form className="flex gap-2" onSubmit={async (e) => {
            e.preventDefault();
            const st = await saveToken(token);
            if (st === 'ok') { setModal(null); setToken(''); toast.success('Helper connected'); }
            else setErr(st === 'auth' ? "That token didn't work." : 'Helper not reachable. Is it running?');
          }}>
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste the token" autoComplete="off" spellCheck={false} aria-label="Helper token" className="field h-9 py-0 font-mono" autoFocus />
            <Button type="submit" disabled={!token.trim()}>Connect</Button>
          </form>
          {err && <p role="alert" className="t-small -mt-2 text-danger-ink">{err}</p>}
        </DialogContent>
      </Dialog>

      <Dialog open={modal === 'help'} onOpenChange={close}>
        <DialogContent className="gap-6 p-7 sm:max-w-[640px]">
          <DialogHeader><DialogTitle className="t-title">Keyboard shortcuts</DialogTitle><DialogDescription className="sr-only">Keyboard shortcuts</DialogDescription></DialogHeader>
          <div className="grid grid-cols-2 gap-8">
            {KEYS.map(([group, keys]) => (
              <section key={group}>
                <h3 className="t-small mb-2 font-semibold">{group}</h3>
                <dl className="t-body space-y-2">{keys.map(([ks, what]) => <div key={what} className="flex items-center justify-between gap-4"><dd className="text-subtle">{what}</dd><dt className="flex flex-none gap-1">{ks.map((k) => <Key key={k}>{k}</Key>)}</dt></div>)}</dl>
              </section>
            ))}
          </div>
        </DialogContent>
      </Dialog>

    </>
  );
}

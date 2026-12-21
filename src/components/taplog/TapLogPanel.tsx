import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { clearTapLog, summarize, tapEvents, type TapSummary } from '@/utils/tapLog';

/* The Tap log: what gets tapped, where taps miss, and how many taps each page takes to reach. On this device only. */

const pageName = (p: string) => p.replace(/\//g, ' › ');

const Rows = ({ title, rows, empty }: { title: string; rows: { page: string; label: string; n: number }[]; empty?: boolean }) =>
  rows.length || empty ? (
    <section className="mt-4">
      <h3 className="font-display text-sm font-bold uppercase tracking-wide text-gold">{title}</h3>
      <ol className="mt-1 divide-y divide-line/50 rounded-lg border border-line/70 bg-night/50">
        {rows.map((r) => (
          <li key={r.page + r.label} className="flex items-baseline gap-2 px-3 py-1.5 text-[13px]">
            <span className="min-w-0 flex-1 truncate">
              <b className="font-semibold">{r.label}</b>
              <span className="text-muted-foreground"> · {pageName(r.page)}</span>
            </span>
            <span className="tabular-nums text-muted-foreground">{r.n}</span>
          </li>
        ))}
      </ol>
    </section>
  ) : null;

const TapLogPanel = ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => {
  const [stamp, setStamp] = useState(0);
  const [view, setView] = useState<'all' | 'p' | 'd'>('all');
  const [info, setInfo] = useState(false);
  const [copied, setCopied] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const events = useMemo(() => (open ? tapEvents() : []), [open, stamp]);
  const s: TapSummary = useMemo(() => summarize(events, view === 'all' ? undefined : view), [events, view]);

  const exportLog = async () => {
    const json = JSON.stringify({ exported: new Date().toISOString(), events }, null, 0);
    const file = new File([json], `retro-vault-taps-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Retro Vault tap log' });
        return;
      }
      await navigator.clipboard.writeText(json);
      setCopied('Copied');
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setCopied('Could not export');
    }
    window.setTimeout(() => setCopied(''), 1800);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        data-taplog-skip
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="mx-auto max-h-[88dvh] max-w-2xl overflow-y-auto rounded-t-2xl border-line bg-popover px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-6"
      >
        <SheetTitle className="flex min-h-[44px] items-center gap-2 pr-14 font-display text-xl font-extrabold uppercase italic">
          Tap log
          <button type="button" onClick={() => setInfo((v) => !v)} aria-label="About the tap log" aria-expanded={info} className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground">
            <Info className="h-4 w-4" aria-hidden="true" />
          </button>
        </SheetTitle>
        <SheetDescription className="text-[13px] text-muted-foreground">
          {s.taps} taps · {s.sessions} visits · {s.days} {s.days === 1 ? 'day' : 'days'}
        </SheetDescription>
        {info && (
          <p className="mt-2 rounded-md border border-line/70 bg-night/50 px-3 py-2 text-[12px] text-muted-foreground">
            Kept on this device only. Missed: taps on nothing tappable. Repeated: 3+ taps in a second. Taps to reach: taps
            from opening the site to first landing on the page. Bounced: left within 4 seconds.
          </p>
        )}

        <div className="mt-3 flex gap-1.5" role="tablist" aria-label="Device">
          {(['all', 'p', 'd'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn('h-8 flex-1 rounded-md border text-[13px] font-semibold', view === v ? 'border-gold/70 bg-gold/10 text-foreground' : 'border-line/70 text-muted-foreground')}
            >
              {v === 'all' ? 'All' : v === 'p' ? 'Phone' : 'Desktop'}
            </button>
          ))}
        </div>

        {s.pages.length > 0 && (
          <section className="mt-4">
            <h3 className="font-display text-sm font-bold uppercase tracking-wide text-gold">Pages</h3>
            <table className="mt-1 w-full rounded-lg border border-line/70 bg-night/50 text-[13px]">
              <thead className="text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="w-1/2 px-3 py-1 text-left font-semibold">Page</th>
                  <th className="px-1 py-1 text-right font-semibold">Visits</th>
                  <th className="px-1 py-1 text-right font-semibold">Taps to reach</th>
                  <th className="px-3 py-1 text-right font-semibold">Bounced</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/50">
                {s.pages.map((p) => (
                  <tr key={p.page}>
                    <td className="max-w-0 truncate px-3 py-1.5 font-semibold">{pageName(p.page)}</td>
                    <td className="px-1 text-right tabular-nums">{p.visits}</td>
                    <td className="px-1 text-right tabular-nums">{p.reach ?? '–'}</td>
                    <td className={cn('px-3 text-right tabular-nums', p.bounces > 0 && 'text-gold')}>{p.bounces || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <Rows title="Most tapped" rows={s.top} />
        <Rows title="Missed taps" rows={s.dead} />
        <Rows title="Repeated taps" rows={s.rage} />

        <div className="mt-5 flex gap-2">
          <button type="button" onClick={exportLog} className="h-11 flex-1 rounded-lg border border-gold/70 bg-gold/10 font-display font-bold uppercase tracking-wide">
            {copied || 'Export'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Clear the tap log on this device?')) (clearTapLog(), setStamp((n) => n + 1));
            }}
            className="h-11 rounded-lg border border-line/70 px-4 font-display font-bold uppercase tracking-wide text-muted-foreground"
          >
            Clear
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default TapLogPanel;

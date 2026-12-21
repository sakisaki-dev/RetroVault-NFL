import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { IS_NFL } from '@/config/edition';
import { useOddsState } from '@/utils/playoffOdds';
import { gradePicks, markSlotSeen, nudgeOf, setNudge, slotSeen, usePickemStore, useNudgeClock } from '@/utils/pickem';
import { A2HS_STATE_EVENT, a2hsShowing } from '@/utils/homeScreen';
import { goSeasonSection } from '@/utils/seasonLink';
import { reducedMotion } from '@/utils/motion';

const inText = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 >= 30 && m < 600 ? ' 30m' : ''}`;
};

const goPicks = () => {
  if (!/^#\/?season\b/i.test(window.location.hash)) window.location.hash = '#season';
  goSeasonSection('pickem', !reducedMotion());
};

/**
 * Pick'em's reminder: while unpicked games kick off within 24 hours the Season tab wears a dot (the nav reads useNudge),
 * and when the app opens or comes back to the foreground a small toast says so, once per kickoff slot. Loaded a moment
 * after first paint; it reads the schedule file the Season page uses (one shared request).
 */
let live: { slot: number; id: string | number } | null = null;

const Inner = () => {
  const { d: odds } = useOddsState(true);
  const store = usePickemStore();
  const check = useCallback(() => {
    const n = nudgeOf(odds, store);
    setNudge(n);
    void gradePicks(odds);
    // never over the Add to Home Screen card: wait until it closes (the listener below re-checks)
    if (!n || document.hidden || slotSeen(n.slot) || a2hsShowing() || live?.slot === n.slot) return;
    const label = `${n.count} game${n.count > 1 ? 's kick' : ' kicks'} off in ${inText(n.slot - Date.now())} · make your picks`;
    let tid: string | number = 0;
    const done = () => {
      if (live?.id !== tid) return;
      live = null;
      markSlotSeen(n.slot);
    };
    tid = toast.custom(
      (id) => (
        <div className="pe-toast">
          <button type="button" className="pe-toast__go" onClick={() => { toast.dismiss(id); goPicks(); }}>{label}</button>
          <button type="button" className="pe-toast__x" aria-label="Dismiss" onClick={() => toast.dismiss(id)}><X className="h-4 w-4" aria-hidden /></button>
        </div>
      ),
      { duration: 14_000, onDismiss: done, onAutoClose: done },
    );
    live = { slot: n.slot, id: tid };
  }, [odds, store]);
  useNudgeClock(check);
  useEffect(() => {
    const onA2hs = () => {
      if (a2hsShowing()) {
        // the install card opened over a reminder: take the reminder down, it comes back when the card closes
        const l = live;
        live = null;
        if (l) toast.dismiss(l.id);
      } else check();
    };
    window.addEventListener(A2HS_STATE_EVENT, onA2hs);
    return () => window.removeEventListener(A2HS_STATE_EVENT, onA2hs);
  }, [check]);
  return null;
};

const PickemWatcher = () => {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!IS_NFL) return;
    const t = window.setTimeout(() => setOn(true), 2500);
    return () => window.clearTimeout(t);
  }, []);
  return on ? <Inner /> : null;
};

export default PickemWatcher;

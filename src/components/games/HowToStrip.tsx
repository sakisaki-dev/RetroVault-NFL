import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { reducedMotion } from '@/utils/motion';
import './howToStrip.css';

const storeKey = (id: string) => `retroVault:games:howto:${id}`;

/** Seen = folded. Also honours the two older schemes (stageKit wrote 'closed', rosterKit used arcade:howto:<id>). */
const readSeen = (id: string) => {
  try {
    const v = localStorage.getItem(storeKey(id));
    if (v === '1' || v === 'closed') return true;
    if (v === 'open') return false;
    return localStorage.getItem(`arcade:howto:${id}`) === '1';
  } catch {
    return false;
  }
};

/**
 * The Arcade's one how-to: numbered steps in one strip above the game, used by every game. Open on the first
 * visit; "Got it" folds it into a small "How to play" button (remembered per browser under
 * retroVault:games:howto:<id>); the game is playable the whole time. `keys` adds a keyboard hint line
 * (hidden on touch screens).
 */
const HowToStrip = ({
  id,
  steps,
  accent = 'var(--gold)',
  closeLabel = 'Got it',
  keys,
  onOpenChange,
  collapse = false,
}: {
  id: string;
  steps: ReactNode[];
  accent?: string;
  closeLabel?: string;
  /** Keyboard shortcuts, shown under the steps on devices with a pointer */
  keys?: ReactNode;
  /** Told whenever the strip opens or folds (and once on mount) */
  onOpenChange?: (open: boolean) => void;
  /** Fold with a height collapse: the section gets .is-closing and unmounts when the game's CSS has closed the space */
  collapse?: boolean;
}) => {
  const [open, setOpen] = useState(() => !readSeen(id));
  // phone: the banner is one line until tapped (CSS keeps it a full strip on wider screens)
  const [more, setMore] = useState(false);
  // the "?" lives in the game header row (GamesTab's #gamebar-help) once the banner is folded
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('gamebar-help')), []);
  useEffect(() => {
    onOpenChange?.(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const [closing, setClosing] = useState(false);
  const close = () => {
    if (collapse && !reducedMotion()) {
      setClosing(true);
      window.setTimeout(() => { setOpen(false); setClosing(false); }, 320);
    } else setOpen(false);
    try {
      localStorage.setItem(storeKey(id), '1');
      localStorage.removeItem(`arcade:howto:${id}`);
    } catch {
      // storage unavailable: the strip just reopens next visit
    }
  };
  if (!open) {
    const btn = (
      <button type="button" className="howto-reopen howto-reopen--bar" onClick={() => setOpen(true)} aria-expanded={false} aria-controls={`howto-${id}`} aria-label="How to play" title="How to play">
        <span aria-hidden="true">?</span>
      </button>
    );
    if (slot) return createPortal(btn, slot);
    return (
      <div className="howto-min">
        <button type="button" className="howto-reopen" onClick={() => setOpen(true)} aria-expanded={false} aria-controls={`howto-${id}`}>
          <span aria-hidden="true">?</span> How to play
        </button>
      </div>
    );
  }
  return (
    <section id={`howto-${id}`} className={`howto${more ? ' is-open' : ''}${closing ? ' is-closing' : ''}`} aria-label="How to play" onClick={(e) => { if (!(e.target as HTMLElement).closest('.howto-close')) setMore((m) => !m); }} style={{ ['--ht' as string]: accent }}>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>
            <b aria-hidden="true">{i + 1}</b>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      {keys && <p className="howto-keys">{keys}</p>}
      <button type="button" className="howto-close" onClick={close}>
        {closeLabel}
      </button>
    </section>
  );
};

export default HowToStrip;

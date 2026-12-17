import { toast } from 'sonner';
import { Award } from 'lucide-react';

/**
 * Milestone unlocks merge into one toast: "3 milestones unlocked" (or "Milestone: X unlocked" for one) with the names as
 * gold chips (three, then "+N") and a "See them" action. While a pack is being opened the toast waits for the stage to
 * close, and unlocks that arrive in the meantime join the same toast (UX audit MISC-6).
 */
const ID = 'rv-milestones';
const MAX_CHIPS = 3;
let queue: string[] = [];
let onSee: (() => void) | null = null;
let timer = 0;

/** The boot splash, the pack stage and the walkout: none of them is in the DOM once closed */
const stageOpen = () => !!document.querySelector('#rv-boot, .pk-dialog, .wk');

const show = () => {
  const names = queue;
  const see = onSee;
  queue = [];
  const one = names.length === 1;
  toast.custom(
    (id) => (
      <div className="ms-toast flex w-[min(340px,calc(100vw-32px))] flex-col gap-2 rounded-xl border border-line bg-card p-3 text-foreground shadow-elevated" role="status">
        <span className="flex items-center gap-2">
          <Award className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
          <span className="font-display text-base uppercase leading-tight">{one ? `Milestone: ${names[0]} unlocked` : `${names.length} milestones unlocked`}</span>
        </span>
        {!one && (
          <span className="flex flex-wrap gap-1.5">
            {names.slice(0, MAX_CHIPS).map((n) => (
              <span key={n} className="rounded-full border border-gold/40 bg-gold/15 px-2 py-0.5 font-display text-xs uppercase tracking-wide text-gold">{n}</span>
            ))}
            {names.length > MAX_CHIPS && <span className="rounded-full border border-line px-2 py-0.5 font-display text-xs uppercase tracking-wide text-muted-foreground">+{names.length - MAX_CHIPS}</span>}
          </span>
        )}
        <button
          type="button"
          className="self-start rounded-md bg-primary px-3 py-1 font-display text-xs font-bold uppercase tracking-wide text-primary-foreground"
          onClick={() => { toast.dismiss(id); see?.(); }}
        >
          See them
        </button>
      </div>
    ),
    { id: ID, duration: 4000 },
  );
};

const flush = () => {
  timer = 0;
  if (!queue.length) return;
  if (stageOpen()) {
    timer = window.setTimeout(flush, 400);
    return;
  }
  show();
};

export const announceMilestones = (labels: string[], see: () => void) => {
  if (!labels.length) return;
  queue = [...queue, ...labels];
  onSee = see;
  if (!timer) timer = window.setTimeout(flush, 0);
};

import { cn } from '@/lib/utils';

/** The small segmented switch of the Deep Dive (Skill ratings: This season / Career; two-way players: WR / CB). */
const Seg = <T extends string>({ label, items, value, onChange }: { label: string; items: Array<{ id: T; text: string }>; value: T; onChange: (v: T) => void }) => (
  <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded-lg border border-line text-xs">
    {items.map((m) => (
      <button
        key={m.id}
        type="button"
        aria-pressed={value === m.id}
        onClick={() => onChange(m.id)}
        className={cn('px-3 py-1.5 font-display font-bold uppercase tracking-wide', value === m.id ? 'bg-gold/20 text-gold' : 'text-muted-foreground hover:text-foreground')}
      >
        {m.text}
      </button>
    ))}
  </div>
);

export default Seg;

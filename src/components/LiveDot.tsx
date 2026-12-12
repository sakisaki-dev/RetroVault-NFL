import { cn } from '@/lib/utils';

/**
 * A small dot marking a number that comes from the live layer (ESPN, read in the browser: utils/liveLayer.ts) and that the
 * site's own data does not have yet. No text; the tooltip only says "Live". Still on purpose (nothing loops).
 */
export const LiveDot = ({ className }: { className?: string }) => (
  <span
    className={cn('ml-1 inline-block h-1.5 w-1.5 flex-none rounded-full align-middle', className)}
    style={{ background: 'hsl(var(--live, 142 70% 50%))', boxShadow: '0 0 0 2px hsl(var(--live, 142 70% 50%) / 0.22)' }}
    title="Live"
    role="img"
    aria-label="Live"
  />
);

export default LiveDot;

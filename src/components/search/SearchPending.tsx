import { Search } from 'lucide-react';

/**
 * Shown the instant the search is asked for while its code is still loading (the first tap of a visit can wait a few
 * seconds on a phone): a dimmed page and a search bar that says it is opening, so the tap never looks dead.
 */
const SearchPending = () => (
  <div className="pointer-events-none fixed inset-0 z-[70] bg-night/60 backdrop-blur-[2px]" role="status" aria-label="Opening search">
    <div className="mx-auto mt-[max(env(safe-area-inset-top),0.75rem)] flex w-[min(36rem,calc(100vw-1.5rem))] items-center gap-2 rounded-xl border border-line bg-panel px-3 py-3 shadow-elevated">
      <Search className="h-4 w-4 animate-pulse text-gold" aria-hidden="true" />
      <span className="font-pixel text-[10px] uppercase tracking-wider text-muted-foreground">Opening search…</span>
    </div>
  </div>
);

export default SearchPending;

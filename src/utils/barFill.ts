import type { CSSProperties } from 'react';

/**
 * A bar's fill as a scale, not a width: the fill is always full width and scaled along x, so a value change animates on
 * the compositor (transition-transform) instead of re-laying out the row every frame (choppy on phones).
 */
export const barFill = (pct: string | number, origin: 'left' | 'right' = 'left'): CSSProperties => {
  const n = Math.max(0, Math.min(100, parseFloat(String(pct)) || 0));
  return { width: '100%', transform: `scaleX(${n / 100})`, transformOrigin: origin };
};

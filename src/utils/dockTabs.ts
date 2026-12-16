import { useEffect, useState } from 'react';

/**
 * The NFL edition's phone dock is the owner's choice (owner: "move fantasy into more, give the option to select what
 * goes in the dock in a settings page"): up to DOCK_MAX pages sit in the dock, the rest live under More. Saved on the
 * device; a change reaches the dock at once through DOCK_EVENT.
 */
export const DOCK_CHOICES = ['season', 'career', 'games', 'news', 'fantasy', 'college', 'lab', 'collection'] as const;
export type DockTab = (typeof DOCK_CHOICES)[number];
export const DOCK_DEFAULT: readonly DockTab[] = ['season', 'career', 'games', 'news'];
export const DOCK_MAX = 4;
export const DOCK_MIN = 2;
const KEY = 'rv-dock-tabs';
const DOCK_EVENT = 'rv:dock-tabs';

const valid = (list: unknown): DockTab[] | null => {
  if (!Array.isArray(list)) return null;
  const out = [...new Set(list)].filter((v): v is DockTab => (DOCK_CHOICES as readonly string[]).includes(v));
  return out.length >= DOCK_MIN && out.length <= DOCK_MAX ? out : null;
};

export const readDock = (): DockTab[] => {
  try {
    return valid(JSON.parse(localStorage.getItem(KEY) ?? 'null')) ?? [...DOCK_DEFAULT];
  } catch {
    return [...DOCK_DEFAULT];
  }
};

export const writeDock = (list: DockTab[]) => {
  const v = valid(list);
  if (!v) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* private mode: this visit only */
  }
  window.dispatchEvent(new CustomEvent(DOCK_EVENT, { detail: v }));
};

export const resetDock = () => writeDock([...DOCK_DEFAULT]);

export const useDockTabs = (): DockTab[] => {
  const [list, setList] = useState<DockTab[]>(readDock);
  useEffect(() => {
    const on = (e: Event) => setList((e as CustomEvent<DockTab[]>).detail);
    window.addEventListener(DOCK_EVENT, on);
    return () => window.removeEventListener(DOCK_EVENT, on);
  }, []);
  return list;
};

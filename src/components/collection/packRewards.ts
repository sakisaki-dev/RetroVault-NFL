import { readCollection } from '@/utils/collection';

/*
 * The pack opening's three milestone rewards, read once when a pack opens: a wrapper skin, the chalk tear and the pull
 * confetti. This is the one place that knows how they are stored. milestones2 adds the typed getters in economy.ts
 * (activeWrapper / activeTear / confettiOn); after that merges, replace the body of packRewards() with
 *   const s = readCollection(); return { wrapper: activeWrapper(s), tear: activeTear(s), confetti: confettiOn(s) };
 * The stored shape is the same: `cosmetics.wrapper`, `cosmetics.tear`, `cosmetics.confetti` ('off' = switched off).
 */
export type WrapperSkin = 'field' | 'led' | 'wax' | 'ice';
export interface PackRewards {
  wrapper?: WrapperSkin;
  tear?: 'chalk';
  confetti: boolean;
}
/** Milestone ids that unlock each reward (economy.ts MILESTONES): a wrapper comes with the card back of the same name */
const SKIN_UNLOCK: Record<WrapperSkin, string> = { field: 'm-1m', led: 'm-led', wax: 'm-10m', ice: 'm-ice' };

export const packRewards = (): PackRewards => {
  try {
    const s = readCollection();
    const have = new Set(s.unlocks ?? []);
    const cos = (s.cosmetics ?? {}) as Record<string, string | undefined>;
    // a wrapper skin needs the card back of the same name unlocked
    const w = cos.wrapper as WrapperSkin | undefined;
    return {
      wrapper: w && SKIN_UNLOCK[w] && have.has(SKIN_UNLOCK[w]) ? w : undefined,
      tear: cos.tear === 'chalk' && have.has('m-chalk') ? 'chalk' : undefined,
      confetti: have.has('m-confetti') && cos.confetti !== 'off',
    };
  } catch {
    return { confetti: false };
  }
};

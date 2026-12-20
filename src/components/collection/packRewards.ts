import { readCollection } from '@/utils/collection';
import { activeTear, activeWrapper, confettiOn, type WrapperSkin } from '@/utils/economy';

/** The pack opening's three milestone rewards, read once when a pack opens: a wrapper skin, the chalk tear and the pull confetti. */
export type { WrapperSkin };
export interface PackRewards {
  wrapper?: WrapperSkin;
  tear?: 'chalk';
  confetti: boolean;
}

export const packRewards = (): PackRewards => {
  try {
    const s = readCollection();
    return { wrapper: activeWrapper(s), tear: activeTear(s) === 'chalk' ? 'chalk' : undefined, confetti: confettiOn(s) };
  } catch {
    return { confetti: false };
  }
};

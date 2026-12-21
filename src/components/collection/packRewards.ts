import { readCollection } from '@/utils/collection';
import { activeReveal, activeTear, activeWrapper, confettiOn, type RevealStyle, type WrapperSkin } from '@/utils/economy';
import { isSlashKind, type SlashKind } from './slasher';

/** The pack opening's milestone rewards, read once when a pack opens: a wrapper skin, the slasher tear, the walkout reveal style and the pull confetti. */
export type { WrapperSkin, RevealStyle };
export interface PackRewards {
  wrapper?: WrapperSkin;
  tear?: SlashKind;
  /** how the walkout's face-down card is revealed; undefined = press and hold */
  reveal?: RevealStyle | 'hold';
  confetti: boolean;
}

/** Demo only: `#collection?gift=sampler&slash=<variant>&reveal=slash|scratch` tries them without unlocking (`off` clears). Lives in memory, never saved. */
let slashDemo: SlashKind | undefined;
let revealDemo: RevealStyle | 'hold' | undefined;
export const setSlashDemo = (v: string | undefined) => {
  slashDemo = isSlashKind(v) ? v : undefined;
};
export const setRevealDemo = (v: string | undefined) => {
  revealDemo = v === 'off' || v === 'hold' || v === 'slash' || v === 'scratch' ? v : undefined;
};

export const packRewards = (): PackRewards => {
  try {
    const s = readCollection();
    const t = activeTear(s);
    return { wrapper: activeWrapper(s), tear: slashDemo ?? (isSlashKind(t) ? t : undefined), reveal: revealDemo ?? activeReveal(s), confetti: confettiOn(s) };
  } catch {
    return { confetti: false, tear: slashDemo, reveal: revealDemo };
  }
};

/** A pick in Milestones beats the demo link: forget the link's setting and take it out of the address, so a reload keeps the pick. */
export const dropLinkDemo = (param: 'slash' | 'reveal' | 'walkout') => {
  if (param === 'slash') slashDemo = undefined;
  if (param === 'reveal') revealDemo = undefined;
  try {
    const h = window.location.hash;
    const next = h.replace(new RegExp(`([?&])${param}=[\\w-]+&?`), '$1').replace(/[?&]$/, '');
    if (next !== h) window.history.replaceState(window.history.state, '', next);
  } catch {
    /* no address bar to tidy */
  }
};

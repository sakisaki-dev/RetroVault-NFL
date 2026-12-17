import { heroPending } from '@/utils/hero';

/**
 * What a game card's hero flies into (utils/hero.ts): the header's two logos and two scores, found by class (the phone's slim
 * header and the desktop's scoreboard have their own). Shared by the page and its skeleton, so a flight that starts on the
 * skeleton carries on into the real page.
 */
export const gameHeroPieces = (root: Element | null): Record<string, Element | null> => {
  if (!root) return {};
  const q = (sel: string) => root.querySelectorAll(sel);
  const phone = q('.gm-head__club img').length >= 2;
  const logos = q(phone ? '.gm-head__club img' : '.gm-sb__club img');
  const scores = q(phone ? '.gm-head__score b' : '.gm-sb__score .gm-num');
  return { lA: logos[0] ?? null, lH: logos[1] ?? null, sA: scores[0] ?? null, sH: scores[1] ?? null };
};

/** The score's count-up length: a flight is bringing the final figure in, so the count has nothing left to do */
export const scoreMs = (id: string) => (heroPending(`game:${id}`) ? 16 : 900);

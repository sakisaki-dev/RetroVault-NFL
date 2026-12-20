import { IS_NFL } from '@/config/edition';
import { CHANGE_EVENT, readCollection } from '@/utils/collection';
import { activeIcon } from '@/utils/economy';

/**
 * The Home Screen icon colourway (economy.ts: m-icon-gold, m-icon-ice). The colourways are prebuilt next to the
 * night-game icons (`public/nfl-icons/gold|ice/`, scripts/nfl/build_nfl_icons.py --colourways); picking one swaps the
 * page's apple-touch-icon, favicon and manifest links. iOS reads the icon only when the app is added to the Home
 * Screen, so an installed app keeps its old icon until it is added again (after a Collection -> Backup). NFL edition only.
 */
const BASE = `${import.meta.env.BASE_URL}nfl-icons/`;
const V = 'nightgame';

export const applyAppIcon = (): void => {
  if (!IS_NFL || typeof document === 'undefined') return;
  let cw: string | undefined;
  try {
    cw = activeIcon(readCollection());
  } catch {
    return;
  }
  const dir = cw ? `${BASE}${cw}/` : BASE;
  const set = (sel: string, file: string) => document.querySelectorAll<HTMLLinkElement>(sel).forEach((l) => {
    const href = `${dir}${file}?v=${V}`;
    if (l.getAttribute('href') !== href) l.setAttribute('href', href);
  });
  set('link[rel="apple-touch-icon"]', 'apple-touch-icon.png');
  set('link[rel="icon"][sizes="32x32"]', 'favicon-32.png');
  set('link[rel="icon"][type="image/x-icon"]', 'favicon.ico');
  set('link[rel="manifest"]', 'manifest.webmanifest');
};

/** Applies the picked colourway now and whenever the collection changes. */
export const installAppIcon = (): void => {
  applyAppIcon();
  window.addEventListener(CHANGE_EVENT, applyAppIcon);
};

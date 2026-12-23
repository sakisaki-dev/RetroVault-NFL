import { useSyncExternalStore } from 'react';

/*
 * Haptics (motion plan phase 3). navigator.vibrate does nothing on iOS, so on iPhone the switch trick is used: iOS 18 Safari
 * plays the system's switch haptic when an <input type="checkbox" switch> is toggled, and a click on its <label> toggles it.
 * Everywhere else (Android) it is navigator.vibrate(8).
 *
 *   tick()   one light tap: a tab change, a threshold crossed, an answer
 *   thud()   two taps 70 ms apart: the heavy moments (the best card of a pack, a wrong answer)
 *
 * Only inside a user gesture (a click or touchend handler): iOS plays nothing from a timer or a data update.
 *
 * The switch is the viewer's: Settings, "Haptics" (default on), stored with the other display preferences.
 */
const KEY = 'retroVault:haptics';
const listeners = new Set<() => void>();
const read = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};
let on = typeof window === 'undefined' ? true : read();

export const hapticsOn = () => on;
export const setHaptics = (v: boolean) => {
  on = v;
  try {
    if (v) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    /* storage blocked: the choice lasts this visit */
  }
  listeners.forEach((l) => l());
  if (v) tick();
};
export const useHaptics = (): boolean =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => on,
    () => true,
  );

const isIOS = () => typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/*
 * iPhone: a fresh hidden label + switch, clicked and removed at once (a kept, off-screen control stayed silent in the
 * Home Screen app). No user-activation pre-check: outside a gesture iOS plays nothing anyway, and the check itself
 * wrongly reported "no activation" in standalone mode.
 */
const iosTap = () => {
  if (typeof document === 'undefined' || !document.body) return;
  const l = document.createElement('label');
  l.setAttribute('aria-hidden', 'true');
  l.dataset.noHaptic = '';
  l.style.display = 'none';
  const i = document.createElement('input');
  i.type = 'checkbox';
  i.setAttribute('switch', '');
  i.tabIndex = -1;
  l.appendChild(i);
  document.body.appendChild(l);
  l.click();
  l.remove();
};

let last = 0;
/** One light tap */
export const tick = () => {
  if (!on || typeof navigator === 'undefined') return;
  const now = performance.now();
  if (now - last < 35) return;
  last = now;
  try {
    if (isIOS()) iosTap();
    else navigator.vibrate?.(8);
  } catch {
    /* no haptics here */
  }
};

/*
 * Every finger tap on a button, link, tab, option or switch ticks once (the 35 ms gap folds it into any tick() the
 * handler also calls). Mouse and keyboard clicks stay silent. Opt out with data-no-haptic.
 */
const TAPPABLE = 'button, a[href], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="switch"], summary, label, .rv-press';
let tapsInstalled = false;
export const installTapHaptics = () => {
  if (tapsInstalled || typeof document === 'undefined') return;
  tapsInstalled = true;
  let finger = false;
  document.addEventListener('pointerdown', (e) => { finger = e.pointerType === 'touch'; }, { capture: true, passive: true });
  document.addEventListener(
    'click',
    (e) => {
      if (!finger) return;
      const t = e.target instanceof Element ? e.target : null;
      const n = t?.closest(TAPPABLE);
      if (!n || n.closest('[data-no-haptic]') || n.matches(':disabled, [aria-disabled="true"]')) return;
      tick();
    },
    { capture: true, passive: true },
  );
};
/** Two taps: the heavy moments */
export const thud = () => {
  if (!on) return;
  tick();
  window.setTimeout(() => {
    last = 0;
    tick();
  }, 70);
};

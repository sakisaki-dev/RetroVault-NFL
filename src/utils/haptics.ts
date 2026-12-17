import { useSyncExternalStore } from 'react';

/*
 * Haptics (motion plan phase 3). navigator.vibrate does nothing on iOS, so on iPhone the switch trick is used: iOS 18 Safari
 * plays the system's switch haptic when an <input type="checkbox" switch> is toggled, and a click on its <label> toggles it.
 * One hidden label + input is made once. Everywhere else (Android) it is navigator.vibrate(8).
 *
 *   tick()   one light tap: a tab change, a threshold crossed, an answer
 *   thud()   two taps 70 ms apart: the heavy moments (the best card of a pack, a wrong answer)
 *
 * Only inside a user gesture: call it from a tap, a pointer or touch handler, never from a timer, a data update or an
 * animation's end. When the browser reports that the page has no live user activation the call does nothing.
 *
 * The hidden control never takes focus (tabindex -1, a focus event blurs it at once), never scrolls the page (fixed, off
 * screen, 1 px, clipped), never takes a tap (pointer-events: none) and is hidden from VoiceOver (aria-hidden on both).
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

let label: HTMLLabelElement | null = null;
const control = (): HTMLLabelElement | null => {
  if (label?.isConnected) return label;
  if (typeof document === 'undefined' || !document.body) return null;
  const l = document.createElement('label');
  l.setAttribute('aria-hidden', 'true');
  l.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;contain:strict;user-select:none;-webkit-user-select:none;';
  const i = document.createElement('input');
  i.type = 'checkbox';
  i.setAttribute('switch', '');
  i.setAttribute('aria-hidden', 'true');
  i.tabIndex = -1;
  i.addEventListener('focus', () => i.blur());
  l.appendChild(i);
  document.body.appendChild(l);
  label = l;
  return l;
};

let last = 0;
const live = () => {
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return !ua || ua.isActive;
};
/** One light tap */
export const tick = () => {
  if (!on || typeof navigator === 'undefined' || !live()) return;
  const now = performance.now();
  if (now - last < 35) return;
  last = now;
  try {
    if (isIOS()) control()?.click();
    else navigator.vibrate?.(8);
  } catch {
    /* no haptics here */
  }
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

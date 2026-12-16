/**
 * Sets or clears html[data-chrome] (Header.tsx, BottomNav.tsx) and slides the sticky bars that follow the header
 * (.chrome-follow) to their new place with a transform. UX audit 3.4: they used to transition `top` (layout, 360 ms on
 * phones). Now `top` changes at once and each bar is moved from where it was painted to where it now sits with a
 * Web Animations translateY (compositor, 220 ms), measured per bar from its own rect, so a bar that is not stuck
 * (delta 0) and a bar stuck at any offset both come out right with no per-case maths. scrollToSection reads the
 * computed `top`, which is now already the end state, so in-page jumps stay correct mid-slide.
 */
const DUR = 220;
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'; // --ease-drawer

const reduced = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-reduce-motion');

export const setChrome = (value: string | null): void => {
  const root = document.documentElement;
  if ((root.dataset.chrome ?? null) === value) return;
  const bars = reduced() ? [] : Array.from(document.querySelectorAll<HTMLElement>('.chrome-follow'));
  // Only the 'hidden' state changes what followers see, so 'down' costs no measuring
  const moves = bars.length > 0 && (value === 'hidden' || root.dataset.chrome === 'hidden');
  const before = moves ? bars.map((el) => el.getBoundingClientRect().top) : [];
  if (value === null) delete root.dataset.chrome;
  else root.dataset.chrome = value;
  if (!moves) return;
  const after = bars.map((el) => el.getBoundingClientRect());
  bars.forEach((el, i) => {
    const d = before[i] - after[i].top;
    if (Math.abs(d) < 1 || Math.abs(d) > 400 || after[i].bottom < 0 || before[i] + after[i].height < 0) return;
    el.getAnimations().forEach((a) => { if (a.id === 'chrome-follow') a.cancel(); });
    el.animate([{ transform: `translate3d(0, ${d}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }], { duration: DUR, easing: EASE, id: 'chrome-follow' });
  });
};

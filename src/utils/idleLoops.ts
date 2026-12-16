/**
 * Pauses infinite CSS animations nobody can see (UX audit 3.8): an element scrolled off-screen, or the page under an open
 * dialog. A loop that is running keeps the browser building frames; Arcade ran 8 at rest and the Fantasy Lineup 9.
 * Every few seconds (and when a dialog opens or the route changes) the page's infinite animations are looked up; each
 * element gets one IntersectionObserver entry, and a loop is paused with the Web Animations API while its element is out
 * of view or behind a modal, and resumed when it is back. Only loops this file paused are ever resumed, so a loop the
 * stylesheet holds (animation-play-state, reduced motion) stays as the stylesheet says. Nothing else is touched:
 * finite animations, transitions and the screensaver (which is never under a Radix dialog) are left alone.
 */
interface Entry {
  visible: boolean;
  anims: Set<Animation>;
  paused: Set<Animation>;
}

const SCAN_MS = 2500;
const modalOpen = () => document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null;

export const installIdleLoops = () => {
  if (typeof IntersectionObserver === 'undefined' || typeof document.getAnimations !== 'function') return;
  const entries = new Map<Element, Entry>();
  let modal = false;

  const apply = (el: Element, e: Entry) => {
    const hide = !e.visible || (modal && !el.closest('[role="dialog"], [role="alertdialog"]'));
    e.anims.forEach((a) => {
      if (hide) {
        if (a.playState === 'running') {
          a.pause();
          e.paused.add(a);
        }
      } else if (e.paused.has(a)) {
        e.paused.delete(a);
        if (a.playState === 'paused') a.play();
      }
    });
  };

  const io = new IntersectionObserver(
    (list) => {
      list.forEach((en) => {
        const e = entries.get(en.target);
        if (!e) return;
        e.visible = en.isIntersecting;
        apply(en.target, e);
      });
    },
    { rootMargin: '120px' },
  );

  const scan = () => {
    modal = modalOpen();
    const seen = new Set<Element>();
    for (const a of document.getAnimations()) {
      const t = (a.effect as KeyframeEffect | null)?.target as Element | null | undefined;
      if (!t || !a.effect || a.effect.getComputedTiming().iterations !== Infinity) continue;
      if (!(a as CSSAnimation).animationName) continue; // CSS animations only
      seen.add(t);
      let e = entries.get(t);
      if (!e) {
        e = { visible: true, anims: new Set(), paused: new Set() };
        entries.set(t, e);
        io.observe(t);
      }
      e.anims.add(a);
    }
    entries.forEach((e, el) => {
      if (!seen.has(el) || !el.isConnected) {
        // gone (or its loop ended): resume what we paused, then forget it
        e.paused.forEach((a) => { if (a.playState === 'paused') a.play(); });
        io.unobserve(el);
        entries.delete(el);
        return;
      }
      e.anims.forEach((a) => { if (a.playState === 'idle' || a.playState === 'finished') { e.anims.delete(a); e.paused.delete(a); } });
      apply(el, e);
    });
  };

  let queued = false;
  const run = () => {
    queued = false;
    scan();
  };
  const schedule = () => {
    if (document.hidden || queued) return;
    queued = true;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 1000 });
    else window.setTimeout(run, 0);
  };
  window.setInterval(schedule, SCAN_MS);
  window.addEventListener('hashchange', () => window.setTimeout(schedule, 400));
  // a dialog opening or closing changes the body's lock attributes
  new MutationObserver(schedule).observe(document.body, { attributes: true, attributeFilter: ['data-scroll-locked', 'style'] });
  window.setTimeout(schedule, 1200);
};

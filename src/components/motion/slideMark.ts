import { useLayoutEffect, type RefObject } from 'react';
import '@/components/motion/slideMark.css';
import { isLite, isReducedMotion } from '@/hooks/usePerfMode';

/*
 * The one sliding "chosen option" mark for hand-rolled pill groups (PageTabs and ArcadeToggle keep their own thumbs):
 * `useSlideMark(boxRef, key)` adds a single pill element inside the group that glides (transform only) to whichever
 * child is aria-pressed / aria-checked / aria-selected, and sets data-sm on the group so slideMark.css makes the
 * chosen child's own fill transparent. Colour: --sm-bg on the group (default gold). Reduced motion and lite mode
 * jump instead of gliding; the first placement never animates.
 */
const ON = '[aria-pressed="true"], [aria-checked="true"], [aria-selected="true"]';
const BASE = 64;

export const useSlideMark = (box: RefObject<HTMLElement | null>, key: unknown) => {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    let th = el.querySelector<HTMLElement>(':scope > .sm-thumb');
    if (!th) {
      th = document.createElement('span');
      th.className = 'sm-thumb';
      th.setAttribute('aria-hidden', 'true');
      th.style.width = `${BASE}px`;
      el.insertBefore(th, el.firstChild);
      el.dataset.sm = '';
    }
    const thumb = th;
    const place = (animate: boolean) => {
      const on = el.querySelector<HTMLElement>(ON);
      if (!on) {
        thumb.style.opacity = '0';
        return;
      }
      const glide = animate && thumb.style.opacity === '1' && !isReducedMotion() && !isLite();
      thumb.style.transition = glide ? '' : 'none';
      // offsets are relative to the group (it is the offset parent), so the mark scrolls with a scrolling row
      let x = on.offsetLeft;
      let y = on.offsetTop;
      for (let p = on.offsetParent as HTMLElement | null; p && p !== el; p = p.offsetParent as HTMLElement | null) {
        x += p.offsetLeft;
        y += p.offsetTop;
      }
      thumb.style.height = `${on.offsetHeight}px`;
      thumb.style.transform = `translate(${x}px, ${y}px) scaleX(${(on.offsetWidth / BASE).toFixed(4)})`;
      thumb.style.opacity = '1';
      if (!glide) {
        void thumb.offsetWidth;
        thumb.style.transition = '';
      }
    };
    place(true);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, key]);
};

/**
 * Marks <html data-scrolling> while the page is being scrolled (and for 150 ms after), so CSS can hold the few animations
 * that cannot run on the compositor (a background-position marquee repaints and re-layers the page on the main thread
 * every frame) for the length of a scroll. Nothing else reads it. One passive listener; the attribute is written only when
 * it changes.
 */
export const installScrollPause = () => {
  const root = document.documentElement;
  let on = false;
  let timer = 0;
  const off = () => {
    on = false;
    delete root.dataset.scrolling;
  };
  window.addEventListener(
    'scroll',
    () => {
      if (!on) {
        on = true;
        root.dataset.scrolling = '';
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(off, 150);
    },
    { passive: true },
  );
};

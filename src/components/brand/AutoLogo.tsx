import { forwardRef, useCallback, type ImgHTMLAttributes } from 'react';
import { logoAt } from '@/utils/nflTeams';

/**
 * A team logo <img> whose slot size comes from CSS: once attached, the file is picked to match the rendered size
 * (see `logoAt`), so a 24 px badge no longer downloads the 500 px art. A hidden slot (size 0) keeps the full art.
 */
const AutoLogo = forwardRef<HTMLImageElement, Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string }>(
  ({ src, ...rest }, fwd) => {
    const ref = useCallback(
      (el: HTMLImageElement | null) => {
        if (typeof fwd === 'function') fwd(el);
        else if (fwd) fwd.current = el;
        if (!el) return;
        const r = el.getBoundingClientRect();
        // faint watermarks (class "...-wm", "...__wm") need no more than 1.5 px per CSS px
        const soft = /(^|[\s_-])wm($|[\s_-])/.test(el.className);
        const next = logoAt(src, Math.max(r.width, r.height), Math.min(soft ? 1.5 : 2.5, window.devicePixelRatio || 1));
        if (el.getAttribute('src') !== next) el.setAttribute('src', next);
      },
      [src, fwd],
    );
    return <img ref={ref} {...rest} />;
  },
);
AutoLogo.displayName = 'AutoLogo';
export default AutoLogo;

import { memo, type ReactNode } from 'react';
import { Crown, Repeat, Shield, Sparkles, Trophy } from 'lucide-react';
import type { PackType } from '@/utils/collection';

/*
 * The phone's foil pack (PackRip.tsx): a crimped cellophane wrapper, 220 x 340 in its own units (the rig scales it).
 * Every pack type keeps the game's own colours and names (the shelf, the toasts and the desktop opening draw the same
 * foils: gold Standard, blue Premium, rainbow Elite, black-and-gold Perfect Season, prism Holo Showcase, green-and-gold
 * Legends Exchange) and wears them as real wrapper: serrated top and bottom seals, wrinkled film with a moving glare, a
 * perforated tear line at y = TY and a notch where the tear starts. The wrapper is drawn three times (the body below
 * the tear, the strip still sealed, the strip being peeled) so the tear can follow the finger; all three share one look.
 */
export const PW = 220;
export const PH = 340;
/** The tear line */
export const TY = 58;

/** The wrapper's outline: crimped (serrated) top and bottom edges, a notch in the left edge where the tear begins */
const SHELL = (() => {
  const pts: [number, number][] = [];
  const N = 30;
  for (let i = 0; i <= N; i++) pts.push([14 + (192 * i) / N, i % 2 ? 0 : 8]);
  pts.push([217, 26], [220, 70], [220, 210], [217, 300]);
  for (let i = N; i >= 0; i--) pts.push([14 + (192 * i) / N, PH - (i % 2 ? 0 : 8)]);
  pts.push([3, 300], [0, 210], [0, 64], [9, 58], [0, 52], [3, 26]);
  return pts;
})();
/** The torn edge: a ragged line along the tear (the same for everyone, so it reads as a real tear) */
const JAG = (() => {
  let s = 7;
  const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const a: [number, number][] = [];
  for (let i = 0; i <= 44; i++) a.push([(PW * i) / 44, TY + (r() - 0.5) * 5 + (i % 2 ? 1.6 : -1.6)]);
  a[0][1] = TY;
  return a;
})();
const poly = (pts: [number, number][]) => `polygon(${pts.map((p) => `${p[0].toFixed(1)}px ${p[1].toFixed(1)}px`).join(',')})`;
export const SHELL_CLIP = poly(SHELL);
export const STRIP_CLIP = poly([[0, 0], [PW, 0], ...JAG.slice().reverse()]);
export const BODY_CLIP = poly([...JAG, [PW, PH], [0, PH]]);

/** The wrapper's look per type: the game's pack name, its icon and (for Perfect Season) the big mark */
interface Look {
  /** the big word(s) */
  title: string[];
  /** the small line over the big word */
  kicker: string;
  icon: ReactNode;
}
const ICON = 'pr-ico';
const FOOTBALL = (
  <svg className={ICON} viewBox="0 0 74 48" aria-hidden="true">
    <ellipse cx="37" cy="24" rx="33" ry="19" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="3.5" />
    <path d="M37 9v30M29 15h16M27 22h20M27 29h20M29 35h16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);
const LOOK: Record<PackType, Look> = {
  standard: { title: ['Standard'], kicker: 'Retro Vault', icon: FOOTBALL },
  premium: { title: ['Premium'], kicker: 'Retro Vault', icon: <Shield className={ICON} strokeWidth={2.4} aria-hidden="true" /> },
  elite: { title: ['Elite'], kicker: 'Retro Vault', icon: <Crown className={ICON} strokeWidth={2.4} aria-hidden="true" /> },
  perfect: { title: ['18–0'], kicker: 'Perfect Season', icon: <Trophy className={ICON} strokeWidth={2.2} aria-hidden="true" /> },
  holo: { title: ['Holo', 'Showcase'], kicker: 'Retro Vault', icon: <Sparkles className={ICON} strokeWidth={2.2} aria-hidden="true" /> },
  exchange: { title: ['Legends', 'Exchange'], kicker: 'Retro Vault', icon: <Repeat className={ICON} strokeWidth={2.4} aria-hidden="true" /> },
};

/** One drawing of the wrapper (the layers are the same for every pack; pr-d-<type> in packRip.css colours them) */
export const PackFoil = memo(({ type, sub }: { type: PackType; sub: string }) => {
  const look = LOOK[type];
  return (
    <div className={`pr-foil pr-d-${type}`}>
      <div className="pr-film" />
      <div className="pr-prism" />
      <div className="pr-band" />
      <div className="pr-art">
        <span className="pr-kick">{look.kicker}</span>
        {look.icon}
        <span className="pr-pt" data-lines={look.title.length}>
          {look.title.map((t) => (
            <b key={t}>{t}</b>
          ))}
        </span>
        <span className="pr-pack">Pack</span>
        <span className="pr-ps">{sub}</span>
      </div>
      <div className="pr-wr-d" />
      <div className="pr-rib" />
      <div className="pr-wr-s" />
      <div className="pr-seal pr-st" />
      <div className="pr-seal pr-sb" />
      <div className="pr-sheen" />
      <div className="pr-vig" />
    </div>
  );
});
PackFoil.displayName = 'PackFoil';

/** The shared SVG filters of the wrinkled film (one copy, in the PackRip root) */
export const WrapFilters = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
    <defs>
      <filter id="pr-spec" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.026 0.012" numOctaves="3" seed="11" result="n" />
        <feSpecularLighting in="n" surfaceScale="6" specularConstant="1.15" specularExponent="26" lightingColor="#ffffff">
          <feDistantLight azimuth="232" elevation="36" />
        </feSpecularLighting>
      </filter>
      <filter id="pr-diff" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.02 0.03" numOctaves="3" seed="4" result="n" />
        <feDiffuseLighting in="n" surfaceScale="5" diffuseConstant="1.1" lightingColor="#ffffff">
          <feDistantLight azimuth="50" elevation="55" />
        </feDiffuseLighting>
      </filter>
      <filter id="pr-warp" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="2" seed="9" result="t" />
        <feDisplacementMap in="SourceGraphic" in2="t" scale="26" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>
);

import { memo, type ReactNode } from 'react';
import { Crown, Repeat, Shield, Sparkles, Trophy } from 'lucide-react';
import { PixelBall } from '@/components/ui/PixelLoader';
import type { PackType } from '@/utils/collection';
import type { WrapperSkin } from './packRewards';
import { isMockSkin, MOCK_MSG, SkinArt } from './packSkinArt';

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
  // square 8-bit teeth: 10-unit steps alternating 0 / 6 deep, straight sides, the tear notch on the left at TY
  const pts: [number, number][] = [];
  for (let x = 0; x < PW; x += 10) {
    const y = (x / 10) % 2 ? 6 : 0;
    pts.push([x, y], [x + 10, y]);
  }
  for (let x = PW; x > 0; x -= 10) {
    const y = PH - ((x / 10) % 2 ? 6 : 0);
    pts.push([x, y], [x - 10, y]);
  }
  pts.push([0, TY + 6], [9, TY], [0, TY - 6]);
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
const LOOK: Record<PackType, Look> = {
  standard: { title: ['Standard'], kicker: 'Retro Vault', icon: <PixelBall className={ICON} /> },
  premium: { title: ['Premium'], kicker: 'Retro Vault', icon: <Shield className={ICON} strokeWidth={2.4} aria-hidden="true" /> },
  elite: { title: ['Elite'], kicker: 'Retro Vault', icon: <Crown className={ICON} strokeWidth={2.4} aria-hidden="true" /> },
  perfect: { title: ['Dynasty'], kicker: 'Retro Vault', icon: <Trophy className={ICON} strokeWidth={2.2} aria-hidden="true" /> },
  holo: { title: ['Holo', 'Showcase'], kicker: 'Retro Vault', icon: <Sparkles className={ICON} strokeWidth={2.2} aria-hidden="true" /> },
  exchange: { title: ['Legends', 'Exchange'], kicker: 'Retro Vault', icon: <Repeat className={ICON} strokeWidth={2.4} aria-hidden="true" /> },
};

/** Each skin's own wording per pack type: the engraving (ice) and the wax gum badge */
const SKIN_MSG: Record<'ice', Record<PackType, string>> = {
  ice: { standard: 'Chipped', premium: 'Cracked', elite: 'Shattered', perfect: 'Gold vein', holo: 'Prism ice', exchange: 'Cold trade' },
};
const GUM: Record<PackType, string> = {
  standard: '1 stick of gum',
  premium: '2 sticks of gum',
  elite: '3 sticks of gum',
  perfect: 'Gold wrap gum',
  holo: 'Rainbow gum',
  exchange: 'Swap gum',
};

/** One drawing of the wrapper (the layers are the same for every pack; pr-d-<type> in packRip.css colours them) */
export const PackFoil = memo(({ type, sub, skin }: { type: PackType; sub: string; skin?: WrapperSkin }) => {
  const look = LOOK[type];
  return (
    <div className={`pr-foil pr-d-${type}${skin ? ` pr-sk pr-sk-${skin}` : ''}`}>
      <div className="pr-film" />
      {isMockSkin(skin) && <SkinArt skin={skin} type={type} />}
      <div className="pr-prism" />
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
      {skin === 'wax' && <span className="pr-skgum" aria-hidden="true">{GUM[type]}</span>}
      {skin === 'ice' && <span className="pr-skmsg" aria-hidden="true">{SKIN_MSG.ice[type]}</span>}
      {isMockSkin(skin) && <span className="pr-skmsg" aria-hidden="true">{MOCK_MSG[skin][type]}</span>}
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

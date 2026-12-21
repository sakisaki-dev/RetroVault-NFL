import type { CSSProperties } from 'react';
import type { JerseyLook } from './useRewards';
import './rewards.css';

/** Stand-in jerseys for the Locker room before three cards are owned (neutral grey, no numbers invented for a player) */
const BLANK: JerseyLook[] = [
  { num: 0, color: '215 12% 36%', name: '' },
  { num: 0, color: '215 12% 36%', name: '' },
  { num: 0, color: '215 12% 36%', name: '' },
];

/**
 * The art layer of a milestone binder cover (the `ec-skin--<skin>` background carries the base colours; this adds the
 * scene on top of it, behind the pages). Drawn on the binder itself and, at 168 x 212, in the Milestones previews.
 * Percent-placed so it fits any binder size. `jerseys` = the three most valuable owned cards (Locker room).
 */
const CoverScene = ({ skin, jerseys }: { skin?: string | null; jerseys?: JerseyLook[] }) => {
  if (!skin || skin === 'turf') return skin ? <span className="cv" aria-hidden="true" /> : null;
  return (
    <span className={`cv cv-${skin}`} aria-hidden="true">
      {skin === 'night' && (
        <>
          <i className="beam l" />
          <i className="beam r" />
          <i className="tw l" />
          <i className="tw r" />
          <i className="crowd" />
          <i className="sb">RV 21</i>
          <i className="yl" />
        </>
      )}
      {skin === 'ball' && (
        <>
          <i className="stitch" />
          <i className="stripe t" />
          <i className="stripe b" />
          <i className="lace" />
        </>
      )}
      {skin === 'playbook' && (
        <svg viewBox="0 0 120 150" fill="none" stroke="#e8ecf6" strokeWidth="2.2" strokeLinecap="round" preserveAspectRatio="xMidYMid meet">
          <circle cx="30" cy="100" r="6" />
          <circle cx="60" cy="100" r="6" />
          <circle cx="90" cy="100" r="6" />
          <path d="M24 70l12 12M36 70l-12 12M54 66l12 12M66 66l-12 12M84 70l12 12M96 70l-12 12" />
          <path d="M30 94 C30 60 50 40 70 30" />
          <path d="M66 26l6 3-3 6" />
          <path d="M90 94 C95 70 100 55 108 48" strokeDasharray="4 4" />
          <line x1="10" y1="88" x2="112" y2="88" opacity=".4" />
        </svg>
      )}
      {skin === 'locker' && (
        <>
          {(jerseys?.length ? [...jerseys, ...BLANK].slice(0, 3) : BLANK).map((j, i) => (
            <i key={i} className="stall" style={{ '--n': i } as CSSProperties}>
              <i className="jer" style={{ background: `hsl(${j.color})` }}>
                {j.num > 0 ? j.num : ''}
              </i>
              {j.name && <i className="nm">{j.name}</i>}
            </i>
          ))}
          <i className="bench" />
        </>
      )}
      {skin === 'ring' && (
        // the blazer front, drawn once at the cover's height and centred; the wool fills the rest, so a wide binder keeps its shape
        <svg className="jk" viewBox="0 0 168 212" preserveAspectRatio="xMidYMid meet">
          <path d="M60 0 L108 0 L84 92 Z" fill="#f2f2f2" />
          <path d="M79 4 L89 4 L87 14 L94 74 L84 90 L74 74 L81 14 Z" fill="#111a30" />
          <path d="M60 0 L84 92 L70 140 L34 0 Z" fill="#d9ab44" />
          <path d="M108 0 L84 92 L98 140 L134 0 Z" fill="#cf9f38" />
          <path d="M60 0 L84 92 M108 0 L84 92 M84 92 L84 212" stroke="rgb(0 0 0 / 0.28)" strokeWidth="1.2" fill="none" />
          <path d="M28 120 H62 V150 L45 162 L28 150 Z" fill="#0c1427" stroke="#f6c343" strokeWidth="2" />
          <text x="45" y="143" textAnchor="middle" fill="#f6c343" fontStyle="italic" fontWeight="800" fontSize="17" fontFamily="Barlow Condensed, sans-serif">RV</text>
          <circle cx="96" cy="150" r="4.6" fill="url(#jkb)" />
          <circle cx="96" cy="176" r="4.6" fill="url(#jkb)" />
          <defs>
            <radialGradient id="jkb" cx="35%" cy="35%">
              <stop offset="0" stopColor="#fff6d6" />
              <stop offset="1" stopColor="#b88a2a" />
            </radialGradient>
          </defs>
        </svg>
      )}
      {skin === 'ring' && <i className="sheen" />}
      {skin === 'marble' && (
        <>
          <i className="vein" />
          <i className="inlay" />
          <i className="crest">RV</i>
        </>
      )}
    </span>
  );
};

export default CoverScene;

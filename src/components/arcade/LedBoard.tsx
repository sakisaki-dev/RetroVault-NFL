import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import './arcade.css';
import { CountText, counted, fmtNum, watch } from '@/components/brand/CountUp';
import { motionOk } from '@/utils/motion';

/**
 * LedDigits: by default the site's display numbers (Barlow Condensed, tabular; dot sets the size, 10px a dot); matrix? draws the
 * dot-matrix text on a 5 x 7 grid, lit dots over dim "off" dots (digits, - : . / % + and the letters A-Z in
 * a compact set; anything else is blank). Props: value (string | number), color 'amber' | 'red' | 'green' (or tone: any CSS colour for the lit dots, e.g. a club's), width? (pad
 * with blank cells on the left to this many characters, so a counter keeps its size), dot? (px per dot, default 3),
 * label? (accessible text, default the value).
 *
 * LedBoard: a screen panel with a pixel kicker and LedDigits, for scores, counts and records. Props: label (kicker),
 * value, color?, width?, dot?, sub? (small line under the digits), className?. Use where the site already runs
 * scoreboards and jumbotrons; a plain stat elsewhere should stay text.
 */
const G: Record<string, string> = {
  '0': '01110 10001 10011 10101 11001 10001 01110',
  '1': '00100 01100 00100 00100 00100 00100 01110',
  '2': '01110 10001 00001 00110 01000 10000 11111',
  '3': '11110 00001 00001 01110 00001 00001 11110',
  '4': '00010 00110 01010 10010 11111 00010 00010',
  '5': '11111 10000 11110 00001 00001 10001 01110',
  '6': '00110 01000 10000 11110 10001 10001 01110',
  '7': '11111 00001 00010 00100 01000 01000 01000',
  '8': '01110 10001 10001 01110 10001 10001 01110',
  '9': '01110 10001 10001 01111 00001 00010 01100',
  '-': '00000 00000 00000 11111 00000 00000 00000',
  '+': '00000 00100 00100 11111 00100 00100 00000',
  ':': '00000 00100 00100 00000 00100 00100 00000',
  '.': '00000 00000 00000 00000 00000 01100 01100',
  '/': '00001 00001 00010 00100 01000 10000 10000',
  '%': '11001 11010 00010 00100 01000 01011 10011',
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
};
const LED: Record<string, string> = { amber: '#ffb21e', red: '#ff4a3d', green: '#3ddc84' };
const INK: Record<string, string> = { amber: 'hsl(var(--gold))', red: '#ff6b5e', green: '#4ade80' };

const GAP = '00000 00000 00000 00000 00000 00000 00000';
const NUM = /(\d[\d,]*(?:\.\d+)?)/;
const bitsOf = (ch: string) => (G[ch] ?? GAP).replace(/ /g, '');

/*
 * A matrix figure counts up like the site's other scoreboard numbers: the first time it is on screen (once a session, by
 * page and text) every number in it runs from 0 to its value over ~700 ms, ease-out, written straight to the lit / dim
 * dots (no React renders while it runs). Reduced motion and lite mode show the final text.
 */
const useLedCount = (svg: { current: SVGSVGElement | null }, text: string, id: string) => {
  const latest = useRef(text);
  latest.current = text;
  const started = useRef(false); // once per figure: a live score or a trade total that changes later just shows its new text
  useEffect(() => {
    const el = svg.current;
    if (!el || started.current || !motionOk() || !NUM.test(text)) return;
    started.current = true;
    const key = `${window.location.hash}|led|${id}|${text}`;
    if (counted.has(key)) return;
    const parts = text.split(NUM);
    const nums = parts.map((p, i) => (i % 2 ? Number(p.replace(/,/g, '')) : 0));
    const decs = parts.map((p, i) => (i % 2 && p.includes('.') ? p.length - p.indexOf('.') - 1 : 0));
    const len = text.length;
    const rects = el.children;
    const last: string[] = [...text];
    const draw = (frame: string) => {
      const padded = frame.padStart(len).slice(-len); // keep the final width; extra blanks go on the left like the width pad
      for (let ci = 0; ci < len; ci++) {
        const ch = padded[ci];
        if (last[ci] === ch) continue;
        last[ci] = ch;
        const bits = bitsOf(ch);
        for (let k = 0; k < 35; k++) rects[ci * 35 + k].setAttribute('class', bits[k] === '1' ? 'ax-led__on' : 'ax-led__off');
      }
    };
    const at = (k: number) => parts.map((p, i) => (i % 2 ? fmtNum(nums[i] * k, decs[i]) : p)).join('');
    let raf = 0;
    const run = () => {
      counted.add(key);
      const t0 = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - t0) / 700);
        draw(p >= 1 ? text : at(1 - Math.pow(1 - p, 3)));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      draw(at(0));
      raf = requestAnimationFrame(tick);
    };
    // the first frame is painted with the final text; start from 0 only once it is a fifth on screen... (hold the dots at 0 until then)
    draw(at(0));
    const stop = watch(el as unknown as Element, run);
    return () => {
      stop();
      cancelAnimationFrame(raf);
      if (latest.current.length === len) draw(latest.current); // whatever React last drew
    };
  }, [svg, text, id]);
};

const LedMatrix = ({ text, label, dot, tone, color, className }: { text: string; label: string; dot: number; tone?: string; color: keyof typeof LED; className?: string }) => {
  const ref = useRef<SVGSVGElement>(null);
  useLedCount(ref, text, label);
  const cells = [...text];
  const step = 6; // 5 columns + 1 gap
  const W = cells.length * step - 1;
  const rects: ReactNode[] = [];
  cells.forEach((ch, ci) => {
    const rows = (G[ch] ?? GAP).split(' ');
    rows.forEach((row, y) =>
      [...row].forEach((bit, x) => {
        rects.push(<rect key={`${ci}-${x}-${y}`} x={ci * step + x + 0.08} y={y + 0.08} width={0.84} height={0.84} className={bit === '1' ? 'ax-led__on' : 'ax-led__off'} />);
      }),
    );
  });
  return (
    <svg
      ref={ref}
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} 7`}
      width={W * dot}
      height={7 * dot}
      shapeRendering="crispEdges"
      className={cn('ax-led', className)}
      style={{ '--led': tone ?? LED[color] } as CSSProperties}
    >
      {rects}
    </svg>
  );
};

export const LedDigits = ({ value, color = 'amber', tone, width, dot = 3, label, className, matrix }: { value: string | number; color?: keyof typeof LED; tone?: string; width?: number; dot?: number; label?: string; className?: string; matrix?: boolean }) => {
  if (!matrix) {
    return (
      <span role="img" aria-label={label ?? String(value)} className={cn('ax-num', className)} style={{ fontSize: dot * 10, color: INK[color] } as CSSProperties}>
        <CountText text={String(value)} />
      </span>
    );
  }
  let text = String(value).toUpperCase();
  if (width && text.length < width) text = ' '.repeat(width - text.length) + text;
  return <LedMatrix text={text} label={label ?? String(value)} dot={dot} tone={tone} color={color} className={className} />;
};

export const LedBoard = ({ label, value, color = 'amber', width, dot = 3, sub, className }: { label: ReactNode; value: string | number; color?: keyof typeof LED; width?: number; dot?: number; sub?: ReactNode; className?: string }) => (
  <div className={cn('ax-ledboard', className)}>
    <span className="ax-kicker">{label}</span>
    <LedDigits value={value} color={color} width={width} dot={dot} />
    {sub && <span className="ax-ledboard__sub">{sub}</span>}
  </div>
);
export default LedBoard;

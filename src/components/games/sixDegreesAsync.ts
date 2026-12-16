import { IS_NFL } from '@/config/edition';
import type { LeagueContent } from '@/utils/leagueContent';
import { normalizeName, type IndexedExtras } from '@/utils/playerExtras';
import { buildSixDegreesGraph, graphFromCsr, type SixDegCsr, type SixDegGraph, type SixDegInput } from './sixDegreesGraph';

/**
 * Builds the Six Degrees graph in a Web Worker and hands back the same graph API over typed arrays (graphFromCsr).
 * If the worker can't start or fails, the graph is built here instead (after a tick, so the loader paints first).
 * Only what the build reads is sent: the league's own players, three slices of the content file, and the extras
 * entries of those players.
 */
const slimInput = ({ players, content, extras }: SixDegInput): SixDegInput => {
  const mine = players.filter((p) => p.isRealLegend !== true);
  const names = new Set(mine.map((p) => normalizeName(p.name)));
  const pick = <T,>(src: Record<string, T> | undefined) => {
    const out: Record<string, T> = {};
    if (src) names.forEach((n) => src[n] !== undefined && (out[n] = src[n]));
    return out;
  };
  return {
    players: mine,
    content: content ? ({ playerNotes: content.playerNotes, eras: content.eras, lineages: content.lineages } as LeagueContent) : null,
    extras: { cards: pick(extras.cards), family: extras.family, stints: IS_NFL ? pick(extras.stints) : {} } as unknown as IndexedExtras,
  };
};

let seq = 0;
let last: { players: SixDegInput['players']; content: SixDegInput['content']; graph: SixDegGraph } | null = null;

/** The graph built last for these same players and content, if any (a pass-and-play turn or a return visit reuses it). */
export const lastGraphFor = (players: SixDegInput['players'], content: SixDegInput['content']): SixDegGraph | null =>
  last && last.players === players && last.content === content ? last.graph : null;


export const buildSixDegreesGraphAsync = (full: SixDegInput): Promise<SixDegGraph> =>
  new Promise<SixDegGraph>((res) => {
    const resolve = (graph: SixDegGraph) => {
      last = { players: full.players, content: full.content, graph };
      res(graph);
    };
    const input = slimInput(full);
    const local = () => setTimeout(() => resolve(buildSixDegreesGraph(input)), 0);
    let worker: Worker;
    try {
      worker = new Worker(new URL('./sixDegrees.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      local();
      return;
    }
    const id = ++seq;
    const done = () => worker.terminate();
    worker.onmessage = (e: MessageEvent<{ id: number; csr?: SixDegCsr; error?: string }>) => {
      if (e.data.id !== id) return;
      done();
      if (e.data.csr) resolve(graphFromCsr(e.data.csr, input.players));
      else local();
    };
    worker.onerror = () => {
      done();
      local();
    };
    worker.postMessage({ id, input });
  });

/// <reference lib="webworker" />
import { buildSixDegreesGraph, exportCsr, type SixDegInput } from './sixDegreesGraph';

/** Six Degrees' graph is built here, off the page's thread (it used to freeze the page for seconds on a phone). */
self.onmessage = (e: MessageEvent<{ id: number; input: SixDegInput }>) => {
  const { id, input } = e.data;
  try {
    const csr = exportCsr(buildSixDegreesGraph(input));
    const buffers = [csr.off.buffer, csr.nbr.buffer, csr.eid.buffer, csr.foff.buffer, csr.fids.buffer, csr.notab.buffer];
    (self as unknown as Worker).postMessage({ id, csr }, buffers);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};

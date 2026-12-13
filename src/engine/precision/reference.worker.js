// Web Worker: computes high-precision reference orbits off the main thread.
import { referenceOrbit, hexToBig, rescale, ANCHOR_BITS } from './bigfixed.js';

self.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type !== 'orbit') return;
  const { id, reHex, imHex, bits, maxIter } = msg;
  const t0 = performance.now();
  const cr = rescale(hexToBig(reHex), ANCHOR_BITS, bits);
  const ci = rescale(hexToBig(imHex), ANCHOR_BITS, bits);
  const res = referenceOrbit(cr, ci, bits, maxIter, 1e3, (p) => {
    self.postMessage({ type: 'progress', id, progress: p });
  });
  const orbit = new Float32Array(res.orbit); // compact copy for transfer
  self.postMessage(
    { type: 'orbit', id, orbit, length: res.length, escaped: res.escaped, bits, ms: performance.now() - t0 },
    [orbit.buffer]
  );
};

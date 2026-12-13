// Adaptive quality: resolution scale and iteration multiplier follow the
// measured frame time. While still, resolution climbs to 1 and jittered
// samples accumulate (supersampling); while moving, resolution drops to keep
// the frame budget.
/**
 * GPU work budget. Tracks an estimate of the GPU's throughput in
 * (pixels x maxIter) per second from measured frame times, and turns it into
 * a resolution cap while moving and a band count while refining a still frame.
 * This is what keeps a single draw call bounded at any depth (no driver
 * timeouts at 10^30, no multi-second frames on integrated GPUs).
 */
export class WorkBudget {
  constructor() {
    this.tp = 6e8;          // conservative first guess, pixel-iterations per second
    this.pending = 0;
    this.hist = [];
    this.gpuTimed = false;  // true once GPU timer queries report
  }
  /** A measured GPU pass: work pixel-iterations took ms. */
  observe(work, ms) {
    if (!(ms > 0.05) || !(work > 0)) return;
    this.gpuTimed = true;
    const measured = work / (ms / 1000);
    // trust small passes less: they are dominated by fixed overhead
    if (ms < 2 && measured < this.tp) return;
    if (measured < this.tp) this.tp = Math.max(measured, this.tp * 0.5);   // drop fast
    else this.tp = Math.min(measured, this.tp * 1.25);                      // rise steadily
    this.tp = Math.min(2e12, Math.max(1e8, this.tp));
  }
  /** Register work submitted this frame. */
  submit(work) { this.pending += work; }
  /** Call once per frame with the time since the previous frame (ms). */
  frame(dtMs) {
    const work = this.pending; this.pending = 0;
    if (this.gpuTimed) return;   // GPU timings are authoritative when available
    this.hist.push([work, dtMs]);
    if (this.hist.length > 4) this.hist.shift();
    let W = 0, T = 0;
    for (const [w, t] of this.hist) { W += w; T += t; }
    if (T <= 0 || W <= 0) return;
    const measured = W / (T / 1000);
    const bound = T / this.hist.length > 24;   // frames are long: the GPU is the limit
    if (bound && measured < this.tp) this.tp = measured;                  // drop at once
    else if (measured > this.tp) this.tp = Math.min(measured, this.tp * 1.15); // rise slowly
    this.tp = Math.min(2e12, Math.max(1e8, this.tp));
  }
  get movingBudget() { return this.tp * 0.030; }   // ~30 ms of GPU time per moving frame
  get bandBudget() { return this.tp * 0.040; }     // ~40 ms per refinement band
  /** Largest resolution scale whose full frame fits the moving budget. */
  resCap(px, maxIter) { return Math.max(0.1, Math.min(1, Math.sqrt(this.movingBudget / Math.max(1, px * maxIter)))); }
  /** Number of horizontal bands a full-resolution still frame is split into. */
  bands(px, maxIter) { return Math.max(1, Math.min(256, Math.ceil(px * maxIter / this.bandBudget))); }
}

export class Quality {
  constructor({ targetMs = 16.7, minScale = 0.3 } = {}) {
    this.targetMs = targetMs;
    this.minScale = minScale;
    this.ema = targetMs;
    this.resScale = 0.6;
    this.iterScale = 1;
    this.stillFrames = 0;
    this.fps = 60;
    this._last = performance.now();
    this._fpsAcc = 0; this._fpsN = 0;
  }
  /** Call once per frame with whether the camera moved. Returns {resScale, iterScale, blend}. */
  update(moving, heavy = 1) {
    const now = performance.now();
    const dt = Math.min(100, now - this._last);
    this._last = now;
    this.ema = this.ema * 0.85 + dt * 0.15;
    this._fpsAcc += dt; this._fpsN++;
    if (this._fpsAcc > 500) { this.fps = 1000 * this._fpsN / this._fpsAcc; this._fpsAcc = 0; this._fpsN = 0; }

    if (moving) {
      this.stillFrames = 0;
      if (this.ema > this.targetMs * 1.25) this.resScale *= 0.9;
      else if (this.ema < this.targetMs * 0.8) this.resScale *= 1.04;
      this.resScale = Math.min(1, Math.max(this.minScale, this.resScale));
      // trade iterations when even the minimum resolution cannot keep up
      if (this.resScale <= this.minScale + 1e-3 && this.ema > this.targetMs * 1.6) this.iterScale = Math.max(0.35, this.iterScale * 0.95);
      else if (this.ema < this.targetMs) this.iterScale = Math.min(1, this.iterScale * 1.02);
      return { resScale: this.resScale, iterScale: this.iterScale, blend: 0.75 };
    }
    this.stillFrames++;
    this.iterScale = Math.min(1, this.iterScale + 0.05);
    // still: first a couple of frames at the moving resolution, then full res with accumulation
    const full = this.stillFrames > 2;
    const n = Math.max(1, this.stillFrames - 2);
    const blend = full ? Math.max(1 / Math.min(n, 24), 0.04) : 0.5;
    return { resScale: full ? 1 : this.resScale, iterScale: this.iterScale, blend, accumulating: full && n < 24 };
  }
}

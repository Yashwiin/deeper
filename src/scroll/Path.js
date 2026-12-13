// Evaluates the curated camera path (src/data/landmarks.js) at a progress
// u in [0, 1] and returns everything the frame needs: the camera, an optional
// alternate camera to dissolve towards, the iteration budget, the reference
// orbit to use for perturbation, and label proximities.
import { Camera } from '../engine/Camera.js';
import { landmarks as LANDMARKS, FULL_VIEW } from '../data/landmarks.js';
import { parseDecimal, ANCHOR_BITS, toDouble } from '../engine/precision/bigfixed.js';

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

export class Path {
  constructor(reducedMotion = false) {
    this.reduced = reducedMotion;
    this.keys = LANDMARKS.map((k) => {
      const cam = new Camera().setAnchorDecimal(k.re, k.im);
      cam.zoom = k.zoom; cam.rotation = k.rotation || 0;
      const refRe = k.nucleusRe ? parseDecimal(k.nucleusRe, ANCHOR_BITS) : cam.anchorRe;
      const refIm = k.nucleusIm ? parseDecimal(k.nucleusIm, ANCHOR_BITS) : cam.anchorIm;
      return { ...k, cam, refRe, refIm, periodic: !!k.period };
    });
    this.full = new Camera().setAnchorDecimal(FULL_VIEW.re, FULL_VIEW.im);
    this.full.zoom = FULL_VIEW.zoom;
    // segments: dwell_i, then travel i -> i+1 (zoom, or cut)
    this.segments = [];
    const K = this.keys;
    for (let i = 0; i < K.length; i++) {
      if (K[i].dwell) this.segments.push({ type: 'dwell', i, w: K[i].dwell * 1.6 });
      if (i + 1 < K.length) {
        const nxt = K[i + 1];
        if (nxt.cut) this.segments.push({ type: 'cut', i, w: 1.4 });
        else this.segments.push({ type: 'zoom', i, w: Math.max(0.6, Math.abs(nxt.zoom - K[i].zoom)) });
      }
    }
    if (K[K.length - 1].loop) this.segments.push({ type: 'loop', i: K.length - 1, w: 2.2 });
    this.total = this.segments.reduce((s, g) => s + g.w, 0);
    let acc = 0;
    for (const g of this.segments) { g.start = acc / this.total; acc += g.w; g.end = acc / this.total; }
    this.cam = new Camera();
    this.alt = new Camera();
  }

  keyById(id) { return this.keys.find((k) => k.id === id); }

  /** Progress at which keyframe i is reached (end of travel / start of dwell). */
  progressOf(id) {
    const i = this.keys.findIndex((k) => k.id === id);
    const g = this.segments.find((s) => s.i === i && s.type === 'dwell') || this.segments.find((s) => s.i === i);
    return g ? g.start : 0;
  }

  /** Evaluate the path at u in [0, 1]. */
  evaluate(u) {
    u = Math.min(1, Math.max(0, u));
    let g = this.segments[this.segments.length - 1];
    for (const s of this.segments) if (u < s.end) { g = s; break; }
    const t = Math.min(1, Math.max(0, (u - g.start) / (g.end - g.start)));
    const K = this.keys, a = K[g.i], b = K[Math.min(g.i + 1, K.length - 1)];
    const out = { cam: this.cam, alt: null, dissolve: 0, iterations: a.iterations, ref: a, target: a, proximity: {}, segment: g, t, hue: 0 };
    if (g.type === 'dwell') {
      this.cam.copy(a.cam);
      out.ref = a; out.target = a;
    } else if (g.type === 'cut') {
      this.cam.copy(a.cam); this.alt.copy(b.cam);
      out.alt = this.alt; out.dissolve = smooth(t);
      out.ref = a; out.target = t < 0.5 ? a : b; out.altRef = b;
      out.iterations = Math.max(a.iterations, b.iterations);
    } else if (g.type === 'zoom') {
      if (this.reduced) {
        // reduced motion: cross-fade between the two framed views instead of zooming
        this.cam.copy(a.cam); this.alt.copy(b.cam);
        out.alt = this.alt; out.dissolve = smooth(t); out.ref = a; out.altRef = b; out.target = t < 0.5 ? a : b;
        out.iterations = Math.max(a.iterations, b.iterations);
      } else {
        const zoom = lerp(a.zoom, b.zoom, t);
        const s = Math.pow(10, -zoom), sa = Math.pow(10, -a.zoom), sb = Math.pow(10, -b.zoom);
        const f = Math.abs(sa - sb) < 1e-300 ? 1 - t : (s - sb) / (sa - sb);
        // centre = b + (a - b) * f, with b as the exact anchor
        const dRe = toDouble(a.cam.anchorRe - b.cam.anchorRe, ANCHOR_BITS);
        const dIm = toDouble(a.cam.anchorIm - b.cam.anchorIm, ANCHOR_BITS);
        this.cam.anchorRe = b.cam.anchorRe; this.cam.anchorIm = b.cam.anchorIm;
        this.cam.offX = dRe * f; this.cam.offY = dIm * f;
        this.cam.zoom = zoom;
        this.cam.rotation = lerp(a.cam.rotation, b.cam.rotation, smooth(t));
        out.ref = b; out.target = b;
        out.iterations = Math.exp(lerp(Math.log(a.iterations), Math.log(b.iterations), t));
      }
    } else if (g.type === 'loop') {
      // arrive at the minibrot, dissolve to the whole set at matching framing
      this.cam.copy(a.cam);
      this.alt.copy(this.full); this.alt.rotation = 0;
      out.alt = this.alt; out.dissolve = smooth(Math.min(1, t * 1.15));
      out.ref = a; out.altRef = this.keyById('whole'); out.target = t < 0.5 ? a : this.keyById('whole');
      out.iterations = a.iterations;
    }
    // label proximity: 1 when at a keyframe, fading over ~1.3 decades or a cut
    for (const k of K) {
      let p = 0;
      if (g.type === 'dwell' && k === a) p = 1;
      else if (g.type === 'zoom') { const d = Math.abs(this.cam.zoom - k.zoom) / 1.3; if (d < 1 && (k === a || k === b)) p = 1 - d; }
      else if (g.type === 'cut') { if (k === a) p = 1 - smooth(t); if (k === b) p = smooth(t); }
      else if (g.type === 'loop') { if (k === a) p = 1 - smooth(t); if (k.id === 'whole') p = smooth(t); }
      if (p > 0) out.proximity[k.id] = p;
    }
    out.hue = this.cam.zoom * 0.021;
    return out;
  }
}

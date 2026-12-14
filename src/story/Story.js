// "Can this be a coincidence?": the chapters of the story. Each chapter owns a
// camera, a live visual that proves its claim, its text and its interactions.
// Everything is a pure function of scroll progress (so scrolling up replays the
// chapters in reverse), except two interactive states: the portal dive, and the
// pi counter, which runs the real computation as fast as the browser can.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { Camera } from '../engine/Camera.js';
import { CHAPTERS } from '../data/chapters.js';
import { COLD, WARM, DIM, INK, clamp01, smooth, lerp, range } from '../ui/palette.js';
import * as M from './maths.js';

const JULIA_C = [-0.7269, 0.1889];                           // chapter 1: a Julia set, drawn by hand
const WHOLE = { x: -0.6, y: 0, zoom: -0.11394335230683678 }; // matches the Descent's first keyframe
const PI_DIGITS = '31415926535';

export class Story {
  constructor(exp) {
    this.exp = exp;
    const total = CHAPTERS.reduce((s, c) => s + c.weight, 0);
    let acc = 0;
    this.bounds = CHAPTERS.map((c) => { const b = [acc / total, (acc + c.weight) / total]; acc += c.weight; return b; });
    this.cam = new Camera();
    this.chapter = -1; this.t = 0;
    // live maths
    this.feig = M.feigenbaumPoints(12);
    this.widths = this.feig.slice(0, -1).map((c, i) => c - this.feig[i + 1]);   // bulb widths: period 2, 4, 8, ...
    this.boll = M.BOLL_EPS.map((e) => new M.BollCounter(e));
    this.bulbs = M.FIBONACCI_BULBS.map(([p, q]) => M.bulb(p, q));
    this.junction = M.limbJunction(8, 21).c;
    this.seeds = M.sunflower(360);
    this.dive = { t: 0, c: null, tween: null };
    this.cursorC = null;
    this.diagram = { tex: null, key: '', cols: 0, rows: 0 };
    this.born = {};
  }

  // ------------------------------------------------------------ structure
  chapterAt(u) {
    u = clamp01(u);
    for (let i = 0; i < this.bounds.length; i++) {
      const [a, b] = this.bounds[i];
      if (u < b || i === this.bounds.length - 1) return { i, t: clamp01((u - a) / (b - a)) };
    }
    return { i: 0, t: 0 };
  }
  /** Story progress (0..1) at which chapter i starts. */
  startOf(i) { return this.bounds[i][0] + 0.003; }
  kicker() { const c = CHAPTERS[Math.max(0, this.chapter)]; return `${String(Math.max(0, this.chapter)).padStart(2, '0')} · ${c.kicker}`; }

  _setCam(x, y, zoom, rot = 0) {
    const cam = this.cam; cam.setAnchorBig(0n, 0n); cam.offX = x; cam.offY = y; cam.zoom = zoom; cam.rotation = rot;
    return cam;
  }
  /** Exponential travel between two framings, like the Descent (the target stays put on screen). */
  _travel(a, b, t) {
    const zoom = lerp(a.zoom, b.zoom, t);
    const s = Math.pow(10, -zoom), sa = Math.pow(10, -a.zoom), sb = Math.pow(10, -b.zoom);
    const f = Math.abs(sa - sb) < 1e-300 ? 1 - t : (s - sb) / (sa - sb);
    return this._setCam(b.x + (a.x - b.x) * f, b.y + (a.y - b.y) * f, zoom);
  }
  /** Reduced motion: hold each framing in turn, no travel. */
  _stations(list, t) {
    const k = Math.min(list.length - 1, Math.floor(t * list.length));
    return this._setCam(list[k].x, list[k].y, list[k].zoom);
  }

  // ------------------------------------------------------------ per frame
  /** u: progress within the story section. Returns the frame descriptor for the Experience. */
  frame(u) {
    const exp = this.exp, reduced = exp.reduced, aspect = exp.w / exp.h, time = exp.time;
    const { i, t } = this.chapterAt(u);
    if (i !== this.chapter) {
      const first = this.chapter < 0;
      this.chapter = i;
      if (!first && exp.entered && exp.intro.done) exp.audio.bowl([1, 1.125, 1.5, 1.333, 1.6875, 1, 1.5, 0.75][i], 1);
      if (i !== 3 && this.dive.t > 0) this.back(true);
    }
    const d = {
      cam: this.cam, iterations: 300, ref: null, hue: 0, fade: 1, exposure: 1, noise: 0,
      juliaC: null, juliaView: null, juliaIter: 400, sketch: 0, wipe: 7, lens: [0, 0, 0, 0], juliaMix: 0,
      pixelate: 0, posterize: 0, aberration: 1.2, bloom: 0.55, displace: 0, cut: 0
    };
    this.t = t; this.u = u;
    // chapters whose framing jumps change over through the shader transition
    // (chromatic aberration, slice displacement, a dip in exposure), never through black
    const cutIn = i !== 0 && i !== 3 && i !== 7, cutOut = i !== 2 && i !== 6 && i !== 7;
    const edge = Math.min(cutIn ? t : 1, cutOut ? 1 - t : 1);
    const cut = 1 - smooth(edge / 0.055);
    let fade = 1 - 0.7 * cut;
    if (i === 6) fade *= 1 - smooth((t - 0.955) / 0.045);  // the dive into the 21 arms ends in black
    if (i === 7) fade *= smooth(t / 0.04);                 // the finale fades up from it
    d.cut = cut; d.displace = 0.75 * cut; d.aberration += 7 * cut;
    this.hudDim = 0;

    switch (i) {
      case 0: { // the complex plane
        this._setCam(-0.35, 0.05, -0.15);
        d.exposure = lerp(0.22, 0.5, smooth(range(t, [0.5, 1])));
        d.bloom = 0.2;
        break;
      }
      case 1: { // Julia draws itself
        this._setCam(WHOLE.x, WHOLE.y, WHOLE.zoom);
        d.iterations = 40;                                  // the set behind is covered; keep it cheap
        d.juliaC = JULIA_C; d.juliaView = { center: [-0.05, 0], scale: 1.45, rotation: 0 };
        d.juliaMix = 1;
        if (reduced) { d.sketch = 1 - smooth(range(t, [0.3, 0.6])); d.wipe = 7; d.juliaIter = 400; }
        else {
          d.wipe = t < 0.58 ? lerp(0.0, 6.35, smooth(range(t, [0.05, 0.58]))) : 7;
          d.sketch = 1 - smooth(range(t, [0.6, 0.86]));
          d.juliaIter = Math.round(lerp(14, 400, smooth(range(t, [0.1, 0.8]))));
        }
        d.bloom = lerp(0.1, 0.55, 1 - d.sketch);
        break;
      }
      case 2: { // 1980 pixels
        this._setCam(WHOLE.x, WHOLE.y, WHOLE.zoom);
        const k = smooth(range(t, [0.12, 0.72]));
        const block = Math.round(lerp(26, 1, k) * exp.dpr);
        d.pixelate = block > 1 ? block : 0;
        d.posterize = t < 0.55 ? Math.round(lerp(2, 14, range(t, [0.1, 0.55]))) : 0;
        d.iterations = Math.round(lerp(40, 300, k));
        d.bloom = lerp(0, 0.55, smooth(range(t, [0.6, 0.85])));
        d.aberration = lerp(0, 1.2, smooth(range(t, [0.6, 0.85])));
        break;
      }
      case 3: { // atlas: the cursor is c
        this._setCam(WHOLE.x, WHOLE.y, WHOLE.zoom);
        const cur = exp.controls.cursor;
        let c;
        if (cur.inside && !exp.hover) {
          const [nx, ny] = exp._normPlane(cur.x, cur.y);
          const [cx, cy] = this.cam.centerDouble(); const s = this.cam.scale;
          c = [cx + nx * s, cy + ny * s];
          this.lastCursor = c;
        } else {
          // no cursor yet (touch): drift along the cardioid, where the worlds change most
          c = this.lastCursor || M.cardioidPoint(2.4 + 0.9 * Math.sin(time * 0.11));
        }
        this.cursorC = c;
        const dive = this.dive;
        d.juliaC = dive.t > 0 && dive.c ? dive.c : c;
        d.juliaView = { center: [0, 0], scale: lerp(1.5, 1.25, smooth(dive.t)), rotation: 0 };   // entering: the world comes closer
        const lensR = Math.min(exp.w, exp.h) * 0.15;
        const px = cur.inside ? cur.x : exp.w * 0.62, py = cur.inside ? cur.y : exp.h * 0.42;
        const lx = Math.min(exp.w - lensR - 10, px + lensR * 1.2), ly = Math.max(lensR + 10, py - lensR * 1.2);
        d.lens = [lx / exp.w, 1 - ly / exp.h, lensR * exp.dpr, (1 - dive.t) * smooth(range(t, [0.03, 0.12]))];
        d.juliaMix = dive.t;
        d.aberration = 1.2 + 5 * Math.sin(dive.t * Math.PI);
        this.lensPos = [lx, ly, lensR];
        break;
      }
      case 4: { // Feigenbaum's needle
        const cInf = M.FEIGENBAUM_C_INF;
        const zoom = lerp(-0.08, 6.2, smooth(range(t, [0.12, 0.92])));
        const frameAt = (z) => { const s = Math.pow(10, -z); return { x: cInf + 0.24 * aspect * s, y: -0.14 * s, zoom: z }; };
        if (reduced) this._stations([-0.08, 1.6, 3.2, 4.7, 6.2].map(frameAt), t);
        else { const f = frameAt(zoom); this._setCam(f.x, f.y, f.zoom); }
        d.iterations = Math.round(300 * Math.pow(1 + Math.max(0, this.cam.zoom), 1.55));
        d.ref = { id: 'feig', periodic: false, iterations: d.iterations };
        d.hue = this.cam.zoom * 0.021;
        this.hudDim = smooth(range(t, [0.06, 0.16])) * (1 - cut);   // the diagram takes the bottom of the screen
        break;
      }
      case 5: { // Dave Boll's pi
        const zoom = lerp(0.05, 2.6, smooth(range(t, [0.1, 0.9])));
        const frameAt = (z) => { const s = Math.pow(10, -z); return { x: -0.75, y: 0.3 * s, zoom: z }; };
        if (reduced) this._stations([0.05, 1.0, 1.8, 2.6].map(frameAt), t);
        else { const f = frameAt(zoom); this._setCam(f.x, f.y, f.zoom); }
        d.iterations = Math.round(300 * Math.pow(1 + this.cam.zoom, 1.4));
        this._stepBoll(t);
        break;
      }
      case 6: { // Fibonacci bulbs, the sunflower, the 21-armed junction
        const A = { x: -0.45, y: 0.40, zoom: 0.22 }, B = { x: -0.40, y: 0.588, zoom: 1.45 }, C = { x: this.junction[0], y: this.junction[1], zoom: 3.3 };
        if (reduced) this._stations([A, B, C], t);
        else if (t < 0.3) this._setCam(A.x, A.y, A.zoom);
        else if (t < 0.66) this._travel(A, B, smooth(range(t, [0.3, 0.66])));
        else if (t < 0.74) this._setCam(B.x, B.y, B.zoom);
        else this._travel(B, C, smooth(range(t, [0.74, 0.97])));
        d.iterations = Math.round(400 * Math.pow(1 + this.cam.zoom, 1.3));
        break;
      }
      default: { // finale
        const cam = this._setCam(WHOLE.x, WHOLE.y, WHOLE.zoom);
        if (!reduced) { cam.rotation = 0.02 * Math.sin(time * 0.11); cam.zoom += 0.02 * Math.sin(time * 0.07); }
        d.exposure = lerp(0.35, 1, smooth(range(t, [0.9, 1])));
        d.bloom = 0.3;
      }
    }
    d.fade = fade;
    return d;
  }

  // ------------------------------------------------------------ interactions
  /** Tap in the story: in chapter 3 a tap enters the world under the pointer. */
  onTap(x, y) {
    if (this.chapter !== 3 || this.dive.t > 0.5) return false;
    const [nx, ny] = this.exp._normPlane(x, y);
    const [cx, cy] = this.cam.centerDouble(); const s = this.cam.scale;
    this.dive.c = [cx + nx * s, cy + ny * s];
    this.lastCursor = this.dive.c;
    this.dive.tween?.kill();
    this.dive.tween = gsap.to(this.dive, { t: 1, duration: this.exp.reduced ? 0.01 : 1.4, ease: 'power2.inOut' });
    this.exp.audio.bowl(1.26, 0.7);
    return true;
  }
  back(instant = false) {
    this.dive.tween?.kill();
    if (instant) { this.dive.t = 0; return; }
    this.dive.tween = gsap.to(this.dive, { t: 0, duration: this.exp.reduced ? 0.01 : 1.0, ease: 'power2.inOut' });
    this.exp.audio.tick(0.8);
  }

  _stepBoll(t) {
    if (t < 0.02) return;
    // the real computation, about 3 ms per frame, one epsilon after another
    for (const b of this.boll) { if (!b.done) { b.step(1.5e6); break; } }
  }

  // ------------------------------------------------------------ overlays (lines)
  proj(c) {
    const cam = this.cam, w = this.exp.w, h = this.exp.h;
    const [cx, cy] = cam.centerDouble();
    const [nx, ny] = cam.projectDelta(c[0] - cx, c[1] - cy);
    const [sx, sy] = this.exp.view.toScreen(nx, ny);
    return [w / 2 + sx * h / 2, h / 2 - sy * h / 2];
  }
  drawOverlays() {
    const o = this.exp.overlay, w = this.exp.w, h = this.exp.h, t = this.t, i = this.chapter;
    if (i === 0) this._planeOverlay(o, w, h, t);
    else if (i === 3) this._atlasOverlay(o, w, h, t);
    else if (i === 4) this._needleOverlay(o, w, h, t);
    else if (i === 5) this._piOverlay(o, w, h, t);
    else if (i === 6) this._fibOverlay(o, w, h, t);
  }

  _planeOverlay(o, w, h, t) {
    const z = [0.6, 0.9];
    const O = this.proj([0, 0]);
    const kx = smooth(range(t, [0.06, 0.28]));                       // the real axis grows from the origin
    const L = this.proj([-2.4, 0]), R = this.proj([1.4, 0]);
    o.seg(O[0], O[1], O[0] + (L[0] - O[0]) * kx, O[1], ...DIM, 0.9);
    o.seg(O[0], O[1], O[0] + (R[0] - O[0]) * kx, O[1], ...DIM, 0.9);
    for (let k = -2; k <= 1; k++) { const p = this.proj([k, 0]); if (Math.abs(k) / 2.4 < kx) o.seg(p[0], p[1] - 5, p[0], p[1] + 5, ...DIM, 0.9); }
    // the second axis rises at 90 degrees
    const ang = smooth(range(t, [0.32, 0.52])) * Math.PI / 2;
    if (ang > 0.001) {
      const len = O[1] - this.proj([0, 1.3])[1];                        // px for 1.3 units
      const ux = Math.cos(ang), uy = -Math.sin(ang);
      const ex = O[0] + ux * len, ey = O[1] + uy * len;
      o.seg(O[0], O[1], ex, ey, ...COLD, 0.95);
      o.seg(O[0], O[1], O[0] - ux * len * 0.6, O[1] - uy * len * 0.6, ...COLD, 0.6);
      const px = O[0] + ux * len / 1.3, py = O[1] + uy * len / 1.3;
      o.seg(px - 5 * uy, py + 5 * ux, px + 5 * uy, py - 5 * ux, ...COLD, 0.9);
      this.imAxis = { ang, tick: [px, py] };
    } else this.imAxis = null;
    // the point z = a + ib
    const kz = smooth(range(t, [0.56, 0.72]));
    if (kz > 0) {
      const p = this.proj(z), px0 = this.proj([z[0], 0]), py0 = this.proj([0, z[1]]);
      o.circle(p[0], p[1], 4 + 2 * (1 - kz), ...WARM, kz);
      const dash = (a, b, col, al) => { const n = 14; for (let k = 0; k < n; k += 2) { const t0 = k / n, t1 = (k + 1) / n; o.seg(lerp(a[0], b[0], t0), lerp(a[1], b[1], t0), lerp(a[0], b[0], t1), lerp(a[1], b[1], t1), ...col, al); } };
      const k2 = smooth(range(t, [0.66, 0.82]));
      if (k2 > 0) { dash(p, px0, WARM, 0.6 * k2); dash(p, py0, COLD, 0.6 * k2); }
      this.zScreen = { p, px0, py0, k: kz, k2 };
    } else this.zScreen = null;
  }

  _atlasOverlay(o, w, h, t) {
    const c = this.cursorC; if (!c) return;
    const a = (1 - this.dive.t) * smooth(range(t, [0.03, 0.12]));
    if (a <= 0.01) return;
    const pts = []; let zr = 0, zi = 0;
    for (let k = 0; k < 90; k++) { const tt = zr * zr - zi * zi + c[0]; zi = 2 * zr * zi + c[1]; zr = tt; if (zr * zr + zi * zi > 16) break; pts.push(this.proj([zr, zi])); }
    o.polyline(pts, ...COLD, 0.85 * a);
    const p0 = this.proj(c); o.circle(p0[0], p0[1], 4, ...WARM, 0.9 * a);
    if (this.lensPos) {
      const [lx, ly, r] = this.lensPos; const dx = lx - p0[0], dy = ly - p0[1], dl = Math.hypot(dx, dy);
      if (dl > r + 8) o.seg(p0[0] + dx / dl * 6, p0[1] + dy / dl * 6, lx - dx / dl * (r + 2), ly - dy / dl * (r + 2), ...COLD, 0.5 * a);
    }
  }

  /** Visible real-axis window of the current camera. */
  _axisWindow() {
    const cam = this.cam, w = this.exp.w, h = this.exp.h;
    const [cx] = cam.centerDouble(); const s = cam.scale;
    const half = (w / h) * s;
    return { c0: cx - half, c1: cx + half, cx, s, xOf: (c) => w / 2 + (c - cx) / s * h / 2 };
  }
  _needleOverlay(o, w, h, t) {
    const win = this._axisWindow();
    const axisY = this.proj([win.cx, 0])[1];
    const a = smooth(range(t, [0.06, 0.16]));
    if (a <= 0.01) { this.needle = null; return; }
    // bifurcation diagram raster, re-computed when the window changes
    const stripY = h * 0.75, stripH = h * 0.23;
    const cols = Math.min(640, Math.ceil(w / 2)), rows = 128;
    // Feigenbaum's second constant: the diagram is self-similar when the x axis
    // shrinks by alpha = 2.5029 for every delta = 4.6692 of parameter zoom
    const xr = Math.min(2, 1.3 * Math.pow(win.s / 1.26, Math.log(2.502907875) / Math.log(M.FEIGENBAUM_DELTA)));
    const key = `${win.c0.toExponential(6)}|${win.c1.toExponential(6)}|${cols}|${xr.toExponential(3)}`;
    const dg = this.diagram;
    if (dg.key !== key) {
      const ras = M.bifurcationRaster(win.c0, win.c1, cols, rows, -xr, xr, 600, 420);
      if (!dg.tex || dg.cols !== cols) {
        dg.tex?.dispose();
        dg.tex = new THREE.DataTexture(ras.data, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
        dg.tex.minFilter = THREE.LinearFilter; dg.tex.magFilter = THREE.LinearFilter; dg.cols = cols; dg.rows = rows;
      } else dg.tex.image.data.set(ras.data);
      dg.tex.needsUpdate = true; dg.key = key;
    }
    o.image(dg.tex, 0, stripY, w, stripH, a, [0.62, 0.76, 0.92]);
    o.seg(0, stripY, w, stripY, ...DIM, 0.35 * a);
    // bifurcation points: ticks on the axis, dashed guides down into the diagram
    const F = this.feig;
    for (let k = 0; k < F.length; k++) {
      const x = win.xOf(F[k]); if (x < -2 || x > w + 2) continue;
      o.seg(x, axisY - 10, x, axisY + 10, ...WARM, 0.9 * a);
      const n = 10; for (let j = 0; j < n; j += 2) o.seg(x, lerp(axisY + 14, stripY + stripH, j / n), x, lerp(axisY + 14, stripY + stripH, (j + 1) / n), ...WARM, 0.35 * a);
    }
    // the two bulbs being compared: brackets over their widths
    const m = this._measured(win);
    if (m) {
      for (const [k, col, dy] of [[m.n - 1, COLD, 12], [m.n, WARM, 0]]) {
        const x0 = win.xOf(F[k]), x1 = win.xOf(F[k + 1]), y = axisY - 26 - dy;
        o.seg(x0, y, x1, y, ...col, 0.9 * a); o.seg(x0, y - 4, x0, y + 4, ...col, 0.9 * a); o.seg(x1, y - 4, x1, y + 4, ...col, 0.9 * a);
      }
    }
    this.needle = { axisY, win, stripY, measured: m, a, xr };
  }
  /** Deepest pair of neighbouring bulbs both resolvable on screen (>= 9 px wide). */
  _measured(win) {
    const pxOf = (k) => this.widths[k] / win.s * (this.exp.h / 2);
    let n = -1;
    for (let k = 1; k < this.widths.length; k++) if (pxOf(k) >= 9 && pxOf(k - 1) >= 9) n = k;
    if (n < 1) return null;
    return { n, ratio: this.widths[n - 1] / this.widths[n], wa: this.widths[n - 1], wb: this.widths[n] };
  }

  _piOverlay(o, w, h, t) {
    const win = this._axisWindow();
    const a = smooth(range(t, [0.05, 0.15]));
    const neck = this.proj([-0.75, 0]);
    o.cross(neck[0], neck[1], 7, ...DIM, 0.7 * a);
    this.piMarks = [];
    for (let k = 0; k < M.BOLL_EPS.length; k++) {
      const eps = M.BOLL_EPS[k], rel = eps / win.s;
      if (rel < 0.02 || rel > 1.4) continue;
      const p = this.proj([-0.75, eps]);
      const b = this.boll[k];
      o.circle(p[0], p[1], 4, ...(b.done ? WARM : COLD), 0.9 * a);
      o.seg(p[0] + 7, p[1], p[0] + 48, p[1], ...COLD, 0.5 * a);
      this.piMarks.push({ k, p });
    }
  }

  _fibOverlay(o, w, h, t) {
    const show = (j) => smooth(range(t, [0.04 + j * 0.05, 0.1 + j * 0.05]));
    // numbered bulbs: a circle of the bulb's size and its period
    this.fibLabels = [];
    const items = [{ n: 1, c: [-0.15, 0.15], r: 0 }].concat(this.bulbs.map((b) => ({ n: b.period, c: b.center, r: b.radius })));
    items.forEach((it, j) => {
      const k = show(j) * (1 - smooth(range(t, [0.74, 0.8])));
      if (k <= 0.01) return;
      const p = this.proj(it.c), rp = it.r / this.cam.scale * (h / 2);
      if (p[0] < -50 || p[0] > w + 50 || p[1] < -50 || p[1] > h + 50) return;
      if (rp > 3) o.circle(p[0], p[1], rp * (1 + 0.2 * (1 - k)), ...(it.n % 2 ? COLD : WARM), 0.8 * k, Math.max(24, Math.min(96, rp | 0)));
      this.fibLabels.push({ n: it.n, p, rp, k });
    });
    // the sunflower beside the set; then its 21 spirals travel onto the 21 arms of the junction
    const sf = smooth(range(t, [0.33, 0.5])) * (1 - smooth(range(t, [0.74, 0.82])));
    const morph = smooth(range(t, [0.78, 0.9]));                                 // 0: sunflower, 1: junction arms
    const armsA = smooth(range(t, [0.78, 0.86])) * (1 - smooth(range(t, [0.955, 1])));
    const S = this.seeds, N = S.length;
    const cx = w * 0.76, cy = h * 0.5, R = Math.min(w, h) * 0.2 / Math.sqrt(N);
    const count = morph > 0 ? N : Math.round(N * smooth(range(t, [0.33, 0.52])));
    if (sf > 0.01) for (let k = 0; k < count; k++) { const [x, y] = S[k]; o.cross(cx + x * R, cy + y * R, 1.2, ...INK, 0.55 * sf); }
    const f21 = smooth(range(t, [0.5, 0.58])) * Math.max(sf, armsA), f34 = smooth(range(t, [0.58, 0.66])) * sf;
    const jp = this.proj(this.junction), rad = Math.min(w, h) * 0.17;
    const fam = (mod, col, alpha, toArms) => {
      for (let r = 0; r < mod; r++) {
        const pts = []; let j = 0; const len = Math.ceil((count - r) / mod);
        for (let k = r; k < count; k += mod, j++) {
          let x = cx + S[k][0] * R, y = cy + S[k][1] * R;
          if (toArms > 0) {
            // arm r of the junction: a gentle spiral, radius growing with the seed's rank
            const u = (j + 1) / len, ang = (r / mod) * Math.PI * 2 + u * 0.9;
            const ax = jp[0] + Math.cos(ang) * rad * Math.sqrt(u), ay = jp[1] + Math.sin(ang) * rad * Math.sqrt(u);
            x = lerp(x, ax, toArms); y = lerp(y, ay, toArms);
          }
          pts.push([x, y]);
        }
        if (pts.length > 1) o.polyline(pts, ...col, alpha, false);
      }
    };
    if (f21 > 0.01) fam(21, COLD, lerp(0.5, 0.42, morph) * f21, morph);
    if (f34 > 0.01) fam(34, WARM, 0.35 * f34, 0);
    this.sun = sf > 0.01 ? { cx, cy, R, f21: f21 * sf, f34, sf } : null;
    if (armsA > 0.01) { o.circle(jp[0], jp[1], 5, ...WARM, 0.9 * armsA); this.junctionScreen = { p: jp, ja: armsA }; }
    else this.junctionScreen = null;
  }

  // ------------------------------------------------------------ text
  drawText(sec, uiA) {
    const exp = this.exp, T = exp.text, w = exp.w, h = exp.h, t = this.t, i = Math.max(0, this.chapter), time = exp.time;
    const m = Math.max(20, Math.min(40, w * 0.03));
    const small = Math.max(10.5, Math.min(12.5, w / 110));
    const inStory = sec === 'story' && exp.intro.done;
    const ch = CHAPTERS[i];
    const blockA = inStory ? smooth(range(t, [0.04, 0.12])) * (1 - smooth(range(t, [0.9, 0.97]))) : 0;
    const born = this.born;
    const scr = (id, dur = 0.7) => { if (!inStory || blockA <= 0.01) { delete born[id]; return 0; } if (born[id] == null) born[id] = time; return exp.reduced ? 0 : 1 - smooth((time - born[id]) / dur); };
    const titleSize = Math.min(30, w / 26), bodyW = Math.min(440, w * 0.42), headW = Math.min(560, w - 2 * m);
    const top = h * 0.56, x = m;
    const headline = i === 7 ? '' : ch.headline;
    T.set('ch-year', { text: ch.year, x, y: top - small * 2.2, size: small, color: WARM, alpha: ch.year ? blockA : 0, tracking: 2 });
    T.set('ch-head', { text: headline, x, y: top, size: titleSize, color: INK, alpha: blockA, maxWidth: headW, scramble: scr('ch-head-' + i) });
    const headLines = headline ? T.wrap(headline, titleSize, headW).length : 0;
    T.set('ch-text', { text: i === 7 ? '' : ch.text, x, y: top + headLines * titleSize * 1.35 + 10, size: small + 1.5, color: DIM, alpha: blockA, maxWidth: bodyW, lineHeight: 1.55 });
    T.set('ch-hint', { text: ch.hint || '', x: w / 2, y: h - m - small, size: small, align: 'center', color: COLD, alpha: ch.hint ? blockA * 0.9 * (1 - this.dive.t) : 0 });
    if (i !== 3) T.set('ui-back', { alpha: 0, hit: false });

    const clear = (ids) => { for (const id of ids) T.set(id, { alpha: 0, hit: false }); };
    if (i === 0 && inStory) this._planeText(T, blockA, small);
    else clear(['pl-z', 'pl-a', 'pl-b', 'pl-i', 'pl-im', 'pl-re0', 'pl-re1', 'pl-rem1', 'pl-rem2']);
    if (i === 3 && inStory) this._atlasText(T, blockA, small, m);
    else clear(['at-c', 'at-rule']);
    if (i === 4 && inStory && this.needle) this._needleText(T, blockA, small, m);
    else clear(['nd-ratio', 'nd-target', 'nd-w0', 'nd-w1', 'nd-title', 'nd-cap', 'nd-c0', 'nd-c1', ...Array.from({ length: 8 }, (_, k) => 'nd-p' + k)]);
    if (i === 5 && inStory) this._piText(T, blockA, small, m);
    else clear(['pi-digits', 'pi-digits-dim', 'pi-title', ...M.BOLL_EPS.map((_, k) => 'pi-row-' + k), ...M.BOLL_EPS.map((_, k) => 'pi-mark-' + k)]);
    if (i === 6 && inStory) this._fibText(T, blockA, small, m);
    else clear(['fb-sum', 'fb-21', 'fb-34', 'fb-arms', ...Array.from({ length: 8 }, (_, k) => 'fb-n-' + k)]);
    if (i === 7 && inStory) this._finaleText(T, small);
    else clear(['fin-final', ...Array.from({ length: 6 }, (_, k) => 'fin-' + k)]);

    this._timeline(T, sec, uiA, small, m);
  }

  _planeText(T, A, small) {
    const z = this.zScreen, O = this.proj([0, 0]), t = this.t;
    const ax = smooth(range(t, [0.2, 0.3])) * A;
    for (const [id, k, label] of [['pl-rem2', -2, '−2'], ['pl-rem1', -1, '−1'], ['pl-re0', 0, '0'], ['pl-re1', 1, '1']]) {
      const p = this.proj([k, 0]); T.set(id, { text: label, x: p[0], y: p[1] + 10, size: small, align: 'center', color: DIM, alpha: ax });
    }
    const ia = smooth(range(t, [0.46, 0.54])) * A;
    if (this.imAxis) { const [px, py] = this.imAxis.tick; T.set('pl-im', { text: 'i', x: px - 12, y: py - 8, size: small + 2, align: 'right', color: COLD, alpha: ia }); }
    else T.set('pl-im', { alpha: 0 });
    T.set('pl-i', { text: 'i = √−1', x: O[0] + 14, y: O[1] - small * 2.6, size: small + 1, color: COLD, alpha: ia * (1 - smooth(range(t, [0.9, 0.96]))) });
    if (z) {
      T.set('pl-z', { text: 'z = a + ib = 0.6 + 0.9i', x: z.p[0] + 12, y: z.p[1] - small * 1.8, size: small + 1, color: INK, alpha: z.k * A, scramble: 1 - z.k });
      T.set('pl-a', { text: 'a = 0.6', x: z.px0[0], y: z.px0[1] + 12, size: small, align: 'center', color: WARM, alpha: z.k2 * A });
      T.set('pl-b', { text: 'b = 0.9', x: z.py0[0] - 10, y: z.py0[1] - small * 0.7, size: small, align: 'right', color: COLD, alpha: z.k2 * A });
    } else { T.set('pl-z', { alpha: 0 }); T.set('pl-a', { alpha: 0 }); T.set('pl-b', { alpha: 0 }); }
  }

  _atlasText(T, A, small, m) {
    const exp = this.exp, w = exp.w, h = exp.h, dv = this.dive.t;
    const c = dv > 0 && this.dive.c ? this.dive.c : this.cursorC;
    if (c) {
      let zr = 0, zi = 0, n = 0;
      while (n < 400) { const tt = zr * zr - zi * zi + c[0]; zi = 2 * zr * zi + c[1]; zr = tt; n++; if (zr * zr + zi * zi > 4) break; }
      const inside = n >= 400;
      const txt = `c = ${c[0].toFixed(4)} ${c[1] < 0 ? '−' : '+'} ${Math.abs(c[1]).toFixed(4)}i   ·   ${inside ? 'inside: one connected world' : 'outside: dust'}`;
      T.set('at-c', { text: txt, x: w / 2, y: h - m - small * 2.8, size: small, align: 'center', color: inside ? COLD : WARM, alpha: A * 0.95 });
    } else T.set('at-c', { alpha: 0 });
    T.set('at-rule', { text: 'z → z² + c,  from z = 0', x: w - m, y: m + small * 4, size: small + 2, align: 'right', color: DIM, alpha: A * (1 - dv) });
    T.set('ui-back', { text: '← back to the map', x: w - m, y: m + small * 4, size: small + 1, align: 'right', color: COLD, alpha: dv, hit: dv > 0.5, glitch: exp.hover?.id === 'ui-back' ? 0.8 : 0 });
  }

  _needleText(T, A, small, m) {
    const exp = this.exp, w = exp.w, nd = this.needle;
    const a = nd.a * A, win = nd.win, F = this.feig;
    for (let k = 0; k < 8; k++) {
      const id = 'nd-p' + k;
      if (k + 1 >= F.length) { T.set(id, { alpha: 0 }); continue; }
      const x0 = win.xOf(F[k]), x1 = win.xOf(F[k + 1]), wpx = x0 - x1;
      const visible = wpx > 34 && x1 < w && x0 > 0;
      T.set(id, { text: `period ${1 << (k + 1)}`, x: (x0 + x1) / 2, y: nd.axisY + 18, size: small, align: 'center', color: DIM, alpha: visible ? a : 0 });
    }
    const mres = nd.measured, x = w - m, y = m + small * 4;
    T.set('nd-title', { text: 'bulb widths, measured live', x, y, size: small, align: 'right', color: DIM, alpha: a, tracking: 1 });
    // the diagram's axes
    const h = exp.h, sy = nd.stripY;
    T.set('nd-cap', { text: `attractor of x → x² + c on the real line, x within ±${nd.xr >= 1 ? nd.xr.toFixed(0) : nd.xr.toExponential(1)}`, x: m, y: sy + small * 0.9, size: small, color: DIM, alpha: a * 0.9 });
    T.set('nd-c0', { text: `c = ${win.c0.toFixed(Math.min(12, Math.max(3, Math.ceil(-Math.log10(win.s)) + 2)))}`, x: m, y: h - small * 1.4, size: small, color: DIM, alpha: a * 0.8 });
    T.set('nd-c1', { text: `c = ${win.c1.toFixed(Math.min(12, Math.max(3, Math.ceil(-Math.log10(win.s)) + 2)))}`, x: w - m, y: h - small * 1.4, size: small, align: 'right', color: DIM, alpha: a * 0.8 });
    if (mres) {
      const key = 'nd' + mres.n; if (this._ndKey !== key) { this._ndKey = key; this._ndT = exp.time; }
      const sc = exp.reduced ? 0 : 1 - smooth((exp.time - this._ndT) / 0.6);
      T.set('nd-w0', { text: `period ${1 << mres.n}   ${mres.wa.toExponential(4)}`, x, y: y + small * 1.9, size: small, align: 'right', color: COLD, alpha: a, scramble: sc });
      T.set('nd-w1', { text: `period ${1 << (mres.n + 1)}   ${mres.wb.toExponential(4)}`, x, y: y + small * 1.9 * 2, size: small, align: 'right', color: WARM, alpha: a, scramble: sc });
      T.set('nd-ratio', { text: `ratio  ${mres.ratio.toFixed(5)}`, x, y: y + small * 1.9 * 3.2, size: small + 6, align: 'right', color: INK, alpha: a, scramble: sc });
      T.set('nd-target', { text: 'δ = 4.669 201 609…', x, y: y + small * 1.9 * 3.2 + (small + 6) * 1.6, size: small, align: 'right', color: DIM, alpha: a });
    } else { T.set('nd-w0', { alpha: 0 }); T.set('nd-w1', { alpha: 0 }); T.set('nd-ratio', { alpha: 0 }); T.set('nd-target', { alpha: 0 }); }
  }

  _piText(T, A, small, m) {
    const exp = this.exp, w = exp.w, t = this.t;
    const x = w - m, y0 = m + small * 4;
    T.set('pi-title', { text: 'steps until |z| > 2, computed now', x, y: y0, size: small, align: 'right', color: DIM, alpha: A, tracking: 1 });
    let digits = 0;
    M.BOLL_EPS.forEach((eps, k) => {
      const b = this.boll[k];
      const gate = smooth(range(t, [0.12 + k * 0.075, 0.17 + k * 0.075]));
      const label = eps >= 0.001 ? eps.toString() : '10^−' + Math.round(-Math.log10(eps));
      const txt = `ε = ${label}      ${b.n.toLocaleString('en-US')}${b.done ? '' : ' …'}`;
      T.set('pi-row-' + k, { text: txt, x, y: y0 + small * 1.9 * (k + 1), size: small + 1, align: 'right', color: b.done ? INK : COLD, alpha: A * gate });
      if (b.done && gate > 0.5) digits = Math.max(digits, M.piPrefix(b.n));
      const mk = this.piMarks?.find((q) => q.k === k);
      T.set('pi-mark-' + k, mk ? { text: `ε = ${label}`, x: mk.p[0] + 52, y: mk.p[1] - small * 0.7, size: small, color: COLD, alpha: A * 0.9 } : { alpha: 0 });
    });
    // the digits of pi light up as the counts reproduce them
    const size = Math.min(40, w / 20), yD = y0 + small * 1.9 * (M.BOLL_EPS.length + 1.6);
    const fmt = (s, off) => { let r = ''; for (let j = 0; j < s.length; j++) r += s[j] + (j + off === 0 ? '.' : ''); return r; };
    const litText = fmt(PI_DIGITS.slice(0, digits), 0), dimText = fmt(PI_DIGITS.slice(digits), digits);
    const wLit = exp.font.measure(litText, size, 2), total = wLit + exp.font.measure(dimText, size, 2);
    const da = A * smooth(range(t, [0.15, 0.25]));
    T.set('pi-digits', { text: litText, x: x - total, y: yD, size, color: WARM, alpha: da, tracking: 2 });
    T.set('pi-digits-dim', { text: dimText, x: x - total + wLit, y: yD, size, color: DIM, alpha: da * 0.5, tracking: 2 });
  }

  _fibText(T, A, small, m) {
    const exp = this.exp, w = exp.w, h = exp.h, t = this.t;
    const L = this.fibLabels || [];
    L.forEach((it, j) => {
      T.set('fb-n-' + j, { text: String(it.n), x: it.p[0], y: it.p[1] - (it.rp > 14 ? small * 0.75 : small * 2.2), size: it.rp > 30 ? small + 6 : small + 1, align: 'center', color: INK, alpha: it.k * A });
    });
    for (let j = L.length; j < 8; j++) T.set('fb-n-' + j, { alpha: 0 });
    const sumA = smooth(range(t, [0.46, 0.54])) * (1 - smooth(range(t, [0.72, 0.78]))) * A;
    T.set('fb-sum', { text: '2 + 3 = 5    3 + 5 = 8    5 + 8 = 13    8 + 13 = 21    13 + 21 = 34', x: w / 2, y: h - m - small * 2.8, size: small, align: 'center', color: COLD, alpha: sumA });
    const s = this.sun;
    if (s) {
      const r = s.R * Math.sqrt(this.seeds.length);
      T.set('fb-21', { text: '21 spirals', x: s.cx - r - 16, y: s.cy - small, size: small + 1, align: 'right', color: COLD, alpha: s.f21 * A });
      T.set('fb-34', { text: '34 spirals', x: s.cx + r + 16, y: s.cy - small, size: small + 1, color: WARM, alpha: s.f34 * A });
    } else { T.set('fb-21', { alpha: 0 }); T.set('fb-34', { alpha: 0 }); }
    const j = this.junctionScreen;
    T.set('fb-arms', j ? { text: '21 arms meet on the antenna of the period-21 bulb', x: w / 2, y: h - m - small * 2.8, size: small, align: 'center', color: COLD, alpha: j.ja } : { alpha: 0 });
  }

  _finaleText(T, small) {
    const exp = this.exp, w = exp.w, h = exp.h, t = this.t, ch = CHAPTERS[7];
    const size = Math.min(26, w / 30), lh = size * 1.7;
    const n = ch.recap.length, top = h / 2 - (n * lh) / 2;
    const allOut = smooth(range(t, [0.6, 0.68]));
    ch.recap.forEach((line, k) => {
      const on = smooth(range(t, [0.08 + k * 0.085, 0.12 + k * 0.085]));
      const latest = t < 0.12 + (k + 1) * 0.085;
      const id = 'fin-' + k;
      if (on > 0.01 && this.born[id] == null) this.born[id] = exp.time;
      if (on <= 0.01) delete this.born[id];
      const scramble = exp.reduced || this.born[id] == null ? 0 : 1 - smooth((exp.time - this.born[id]) / 0.6);
      T.set(id, { text: (k > 0 ? '→  ' : '') + line, x: w / 2, y: top + k * lh, size, align: 'center', color: latest ? INK : DIM, alpha: on * (1 - allOut), scramble });
    });
    const fa = smooth(range(t, [0.7, 0.76])) * (1 - smooth(range(t, [0.93, 0.985])));
    if (fa > 0.01 && this.born.final == null) { this.born.final = exp.time; exp.audio.bowl(0.84, 1.2); }
    if (fa <= 0.01) delete this.born.final;
    T.set('fin-final', { text: ch.final, x: w / 2, y: h / 2 - size, size: Math.min(44, w / 16), align: 'center', color: INK, alpha: fa, scramble: exp.reduced || this.born.final == null ? 0 : 1 - smooth((exp.time - this.born.final) / 0.9) });
  }

  // ------------------------------------------------------------ timeline
  _timeline(T, sec, uiA, small, m) {
    const exp = this.exp, w = exp.w, h = exp.h, o = exp.overlay;
    const a = uiA * (sec === 'story' ? 1 : 0) * (exp.intro.done ? 1 : 0);
    const x = m + 4, y0 = h * 0.17, y1 = h * 0.47, n = CHAPTERS.length;
    const yOf = (k) => y0 + (y1 - y0) * k / (n - 1);
    const cur = Math.max(0, this.chapter);
    if (a > 0.01) {
      o.seg(x, y0, x, y1, ...DIM, 0.3 * a);
      // read progress: a brighter line down to the current chapter, then into it
      const yc = yOf(cur), yn = yOf(Math.min(n - 1, cur + 1));
      o.seg(x, y0, x, yc, ...COLD, 0.55 * a);
      o.seg(x, yc, x, lerp(yc, yn, this.t), ...WARM, 0.8 * a);
    }
    let hovered = null;
    for (let k = 0; k < n; k++) {
      const y = yOf(k), on = k === cur;
      const hov = exp.hover?.id === 'tl-' + k;
      if (hov) hovered = { k, y };
      if (a > 0.01) { o.circle(x, y, on ? 4 : hov ? 3.2 : 2.2, ...(on ? WARM : hov ? COLD : DIM), (on ? 0.95 : 0.6) * a, 24); if (on) o.circle(x, y, 8, ...WARM, 0.35 * a, 32); }
      T.set('tl-' + k, { text: CHAPTERS[k].mark, x: x + 14, y: y - small * 0.7, size: small, color: on ? INK : hov ? COLD : DIM, alpha: a, hit: a > 0.5, chapter: k, glitch: hov ? 0.7 : 0 });
    }
    // the hovered chapter's headline, scrambling in
    if (hovered && hovered.k !== this._tlHover) { this._tlHover = hovered.k; this._tlHoverT = exp.time; }
    if (!hovered) this._tlHover = null;
    T.set('tl-name', hovered ? { text: `${CHAPTERS[hovered.k].year ? CHAPTERS[hovered.k].year + ' · ' : ''}${CHAPTERS[hovered.k].headline}`, x: x + 58, y: hovered.y - small * 0.7, size: small, color: COLD, alpha: a, scramble: exp.reduced ? 0 : 1 - smooth((exp.time - this._tlHoverT) / 0.5) } : { alpha: 0 });
  }
}

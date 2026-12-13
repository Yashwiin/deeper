// The maths behind the story chapters. Everything here is computed in the
// browser (doubles) and checked by tools/verify-maths.mjs; nothing is typed in.

// ---------------------------------------------------------------- Feigenbaum
export const FEIGENBAUM_DELTA = 4.669201609102990671853;
/** Period of the attractor of x -> x^2 + c on the real axis (0 = chaotic / none found). */
export function attractorPeriod(c, warm = 4000, maxP = 4096, tol = 1e-11) {
  let x = 0;
  for (let i = 0; i < warm; i++) { x = x * x + c; if (x > 2) return 0; }
  const x0 = x;
  for (let p = 1; p <= maxP; p++) { x = x * x + c; if (Math.abs(x - x0) < tol) return p; }
  return 0;
}
/**
 * Period-doubling points c_1 (1 -> 2), c_2 (2 -> 4), ... on the real axis of the
 * Mandelbrot set: the parameters where the 2^k-cycle's multiplier reaches -1.
 * Solved by Newton in (x, c) on F = [f^P(x) - x, (f^P)'(x) + 1], seeded by the
 * Feigenbaum extrapolation of the previous two points.
 * Known: c_1 = -0.75, c_2 = -1.25, c_3 = -1.3680989, ..., c_inf = -1.401155189.
 */
export function feigenbaumPoints(count = 9) {
  const pts = [-0.75, -1.25];
  for (let k = 2; k < count; k++) {
    const P = 1 << k;                                           // the cycle that is about to double
    const prevGap = pts[k - 1] - pts[k - 2];
    let c = pts[k - 1] + prevGap / (k === 2 ? 4.24 : FEIGENBAUM_DELTA);
    // seed x on the attracting cycle a little to the right of the guess
    let x = 0; { const cc = c + Math.abs(prevGap) * 0.02; for (let i = 0; i < 3000; i++) x = x * x + cc; }
    let ok = false;
    for (let it = 0; it < 60; it++) {
      let z = x, a = 1, b = 0, a2 = 0, m = 0;                   // z, dz/dx, dz/dc, d2z/dx2, d2z/dxdc
      for (let i = 0; i < P; i++) {
        const na2 = 2 * (a * a + z * a2), nm = 2 * (b * a + z * m);
        a = 2 * z * a; b = 2 * z * b + 1; z = z * z + c; a2 = na2; m = nm;
      }
      const F0 = z - x, F1 = a + 1;
      // Jacobian: dF0/dx = a - 1, dF0/dc = b, dF1/dx = a2, dF1/dc = m
      const det = (a - 1) * m - b * a2;
      if (!Number.isFinite(det) || Math.abs(det) < 1e-300) break;
      const dx = (F0 * m - b * F1) / det, dc = ((a - 1) * F1 - a2 * F0) / det;
      x -= dx; c -= dc;
      if (Math.abs(dx) + Math.abs(dc) < 1e-13) { ok = true; break; }
    }
    if (!ok || !(c < pts[k - 1] && c > pts[k - 1] + prevGap)) break;
    pts.push(c);
  }
  return pts;
}
/** delta_n = (c_{n-1} - c_{n-2}) / (c_n - c_{n-1}) for n >= 2 (0-based array index). */
export function feigenbaumRatios(pts) {
  const out = [];
  for (let n = 2; n < pts.length; n++) out.push((pts[n - 1] - pts[n - 2]) / (pts[n] - pts[n - 1]));
  return out;
}
export const FEIGENBAUM_C_INF = -1.401155189092050955;

/** Bifurcation diagram raster: for columns c in [c0, c1], the attractor values x. Returns {cols, rows, data(Uint8)}. */
export function bifurcationRaster(c0, c1, cols, rows, x0 = -2, x1 = 2, warm = 400, plot = 300) {
  const data = new Uint8Array(cols * rows * 4);
  for (let i = 0; i < cols; i++) {
    const c = c0 + (c1 - c0) * (i + 0.5) / cols;
    let x = 0, esc = false;
    for (let k = 0; k < warm; k++) { x = x * x + c; if (x > 2) { esc = true; break; } }
    if (esc) continue;
    for (let k = 0; k < plot; k++) {
      x = x * x + c;
      const r = Math.floor((x - x0) / (x1 - x0) * rows);
      if (r >= 0 && r < rows) { const j = ((rows - 1 - r) * cols + i) * 4; const v = Math.min(255, data[j] + 70); data[j] = data[j + 1] = data[j + 2] = v; data[j + 3] = 255; }
    }
  }
  return { cols, rows, data };
}

// ---------------------------------------------------------------- Dave Boll's pi
/**
 * Incremental iteration counter for c = -0.75 + i*eps with the classic escape
 * radius 2 (|z|^2 > 4), as Dave Boll used in 1991. step(budgetIterations) advances
 * and returns true when finished; .n is the live count.
 */
export class BollCounter {
  constructor(eps) { this.eps = eps; this.zr = 0; this.zi = 0; this.n = 0; this.done = false; }
  step(budget) {
    if (this.done) return true;
    let { zr, zi, n } = this, cr = -0.75, ci = this.eps;
    for (let k = 0; k < budget; k++) {
      const t = zr * zr - zi * zi + cr; zi = 2 * zr * zi + ci; zr = t; n++;
      if (zr * zr + zi * zi > 4) { this.done = true; break; }
    }
    this.zr = zr; this.zi = zi; this.n = n;
    return this.done;
  }
}
export const BOLL_EPS = [0.1, 0.01, 0.001, 0.0001, 0.00001, 0.000001, 0.0000001];
/** Digits of pi that a count reproduces: "33" -> "3", "3143" -> "314", "31417" -> "3141". */
export function piPrefix(n) {
  const s = String(n), pi = '31415926535897932';
  let k = 0; while (k < s.length && s[k] === pi[k]) k++;
  return k;
}

// ---------------------------------------------------------------- bulbs & Fibonacci
/** Point on the main cardioid at internal angle theta (radians): c = e^{it}/2 (1 - e^{it}/2). */
export function cardioidPoint(theta) {
  const er = Math.cos(theta) / 2, ei = Math.sin(theta) / 2;   // e^{it}/2
  return [er - (er * er - ei * ei), ei - 2 * er * ei];          // e/2 - (e/2)^2
}
/** Is c inside the main cardioid? */
export function inCardioid(cr, ci) {
  const q = (cr - 0.25) * (cr - 0.25) + ci * ci;
  return q * (q + (cr - 0.25)) < 0.25 * ci * ci;
}
/**
 * The p/q bulb attached to the main cardioid: attach point, approximate centre
 * and radius (r ~ sin(pi p/q) / q^2), period q.
 */
export function bulb(p, q) {
  const th = 2 * Math.PI * p / q;
  const a = cardioidPoint(th);
  const h = 1e-5, b0 = cardioidPoint(th - h), b1 = cardioidPoint(th + h);
  let nx = -(b1[1] - b0[1]), ny = (b1[0] - b0[0]);      // tangent rotated 90 deg
  const nl = Math.hypot(nx, ny); nx /= nl; ny /= nl;
  if (inCardioid(a[0] + nx * 1e-3, a[1] + ny * 1e-3)) { nx = -nx; ny = -ny; }
  const r = Math.sin(Math.PI * p / q) / (q * q);
  return { p, q, period: q, attach: a, normal: [nx, ny], radius: r, center: [a[0] + nx * r, a[1] + ny * r] };
}
export const FIBONACCI_BULBS = [[1, 2], [1, 3], [2, 5], [3, 8], [5, 13], [8, 21], [13, 34]];

/** Vogel's sunflower: seed k at radius sqrt(k), angle k * golden angle. */
export function sunflower(n) {
  const ga = Math.PI * (3 - Math.sqrt(5));
  const pts = [];
  for (let k = 0; k < n; k++) pts.push([Math.sqrt(k + 0.5) * Math.cos(k * ga), Math.sqrt(k + 0.5) * Math.sin(k * ga)]);
  return pts;
}

// ---------------------------------------------------------------- Misiurewicz points (doubles)
/** Newton-solve f_c^{m+n}(0) = f_c^{m}(0) near a guess; returns [re, im] or null. */
export function misiurewicz(m, n, guess, iters = 60) {
  let cr = guess[0], ci = guess[1];
  for (let it = 0; it < iters; it++) {
    let zr = 0, zi = 0, dr = 0, di = 0, ar = 0, ai = 0, adr = 0, adi = 0;
    for (let k = 1; k <= m + n; k++) {
      const ndr = 2 * (zr * dr - zi * di) + 1, ndi = 2 * (zr * di + zi * dr);
      const nzr = zr * zr - zi * zi + cr, nzi = 2 * zr * zi + ci;
      zr = nzr; zi = nzi; dr = ndr; di = ndi;
      if (k === m) { ar = zr; ai = zi; adr = dr; adi = di; }
    }
    const gr = zr - ar, gi = zi - ai, hr = dr - adr, hi = di - adi;   // g = f^{m+n} - f^m, g' = ...
    const den = hr * hr + hi * hi; if (den < 1e-300) return null;
    const sr = (gr * hr + gi * hi) / den, si = (gi * hr - gr * hi) / den;
    cr -= sr; ci -= si;
    if (Math.hypot(sr, si) < 1e-15) break;
  }
  return Number.isFinite(cr) && Number.isFinite(ci) ? [cr, ci] : null;
}
/** The alpha fixed point of z^2 + c (the one with q rays in the p/q limb): alpha = (1 - sqrt(1 - 4c)) / 2. */
export function alphaFixed(cr, ci) {
  // sqrt(1 - 4c)
  const wr = 1 - 4 * cr, wi = -4 * ci;
  const r = Math.hypot(wr, wi);
  let sr = Math.sqrt((r + wr) / 2), si = Math.sign(wi || 1) * Math.sqrt((r - wr) / 2);
  return [(1 - sr) / 2, -si / 2];
}
/**
 * The principal branch point of the p/q limb (where q arms meet on the antenna):
 * the first preimage of alpha along the critical orbit, i.e. f^{m}(0) = alpha with
 * m = q + 1; solved by Newton from a point just outside the bulb.
 */
export function limbJunction(p, q) {
  const b = bulb(p, q);
  const k = 1.6 + 0.13 * q;
  const guess = [b.center[0] + b.normal[0] * b.radius * k, b.center[1] + b.normal[1] * b.radius * k];
  let cr = guess[0], ci = guess[1];
  const m = q + 1;
  for (let it = 0; it < 80; it++) {
    let zr = 0, zi = 0, dr = 0, di = 0;
    for (let k = 1; k <= m; k++) {
      const ndr = 2 * (zr * dr - zi * di) + 1, ndi = 2 * (zr * di + zi * dr);
      const nzr = zr * zr - zi * zi + cr, nzi = 2 * zr * zi + ci;
      zr = nzr; zi = nzi; dr = ndr; di = ndi;
    }
    const [ar, ai] = alphaFixed(cr, ci);
    // d alpha / dc = 1 / sqrt(1 - 4c)
    const wr = 1 - 4 * cr, wi = -4 * ci, r = Math.hypot(wr, wi);
    const sr = Math.sqrt((r + wr) / 2), si = Math.sign(wi || 1) * Math.sqrt((r - wr) / 2);
    const sd = sr * sr + si * si, adr = sr / sd, adi = -si / sd;
    const gr = zr - ar, gi = zi - ai, hr = dr - adr, hi = di - adi;
    const den = hr * hr + hi * hi; if (den < 1e-300) break;
    const stepR = (gr * hr + gi * hi) / den, stepI = (gi * hr - gr * hi) / den;
    cr -= stepR; ci -= stepI;
    if (Math.hypot(stepR, stepI) < 1e-15) break;
  }
  return { c: [cr, ci], guess, bulb: b };
}

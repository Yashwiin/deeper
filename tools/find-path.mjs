#!/usr/bin/env node
// Build-time tool: generates src/data/landmarks.js, the curated camera path.
//
//  1. Refines a Misiurewicz point M in Seahorse Valley with Newton's method in
//     BigInt fixed point. Its orbit lands on the repelling fixed point with
//     multiplier |lambda| ~ 3.03, so the set is self-similar around M and the
//     period of the embedded minibrots grows by only 1 every 0.48 decades.
//  2. Finds a satellite (minibrot) in one of M's rings with the ball-period
//     method + Newton, and estimates its complex size sigma (orientation!).
//  3. Inside the satellite the whole journey repeats: the satellite's own
//     copy of M (refined by Newton on the tuned Misiurewicz equation), and a
//     destination minibrot near it whose arrival zoom is ~10^TARGET.
//  4. Estimates each keyframe's iteration budget with CPU perturbation.
//
// Usage: node tools/find-path.mjs [targetZoomExp=30.5]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDecimal, toDecimal, fromDouble, toDouble } from '../src/engine/precision/bigfixed.js';

const TARGET_ZOOM = parseFloat(process.argv[2] || '30.5');
const BITS = 640;
const B = BigInt(BITS);
const ONE = 1n << B;
const mulF = (a, b) => (a * b) >> B;
const dbl = (v) => toDouble(v, BITS);
const big = (x) => fromDouble(x, BITS);
const dec = (v, d = 60) => toDecimal(v, BITS, d);
const log = (...a) => console.error(...a);
const DEBUG = !!process.env.DEBUG;

// ---------- complex helpers in doubles ----------
const cx = (re, im) => ({ re, im });
const cadd = (a, b) => cx(a.re + b.re, a.im + b.im);
const csub = (a, b) => cx(a.re - b.re, a.im - b.im);
const cmul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const cabs = (a) => Math.hypot(a.re, a.im);
const cscale = (a, k) => cx(a.re * k, a.im * k);

// ---------- BigInt orbit (with dz/dc), stops if it escapes ----------
function orbitBig(cr, ci, n, keep = false) {
  let zr = 0n, zi = 0n, dr = 0n, di = 0n;
  const zs = keep ? [cx(0, 0)] : null;
  let escaped = false, count = 0;
  for (let i = 0; i < n; i++) {
    const ndr = ((mulF(zr, dr) - mulF(zi, di)) << 1n) + ONE;
    const ndi = (mulF(zr, di) + mulF(zi, dr)) << 1n;
    dr = ndr; di = ndi;
    const zr2 = mulF(zr, zr), zi2 = mulF(zi, zi), zri = mulF(zr, zi);
    zr = zr2 - zi2 + cr; zi = (zri << 1n) + ci;
    count++;
    if (keep) zs.push(cx(dbl(zr), dbl(zi)));
    if (zr2 + zi2 > (ONE << 40n)) { escaped = true; break; }
  }
  return { zr, zi, dr, di, zs, escaped, count };
}
function cdivBig(ar, ai, br, bi) {
  const den = mulF(br, br) + mulF(bi, bi);
  if (den === 0n) return [0n, 0n];
  const nr = mulF(ar, br) + mulF(ai, bi);
  const ni = mulF(ai, br) - mulF(ar, bi);
  return [(nr << B) / den, (ni << B) / den];
}
// Newton for a nucleus of period p: z_p(c) = 0
function newtonNucleus(cr, ci, p, maxSteps = 64) {
  for (let k = 0; k < maxSteps; k++) {
    const o = orbitBig(cr, ci, p);
    if (o.escaped) return { cr, ci, residual: Infinity };
    const [sr, si] = cdivBig(o.zr, o.zi, o.dr, o.di);
    cr -= sr; ci -= si;
    if (Math.hypot(dbl(sr), dbl(si)) < 1e-70) break;
  }
  const o = orbitBig(cr, ci, p);
  return { cr, ci, residual: o.escaped ? Infinity : Math.hypot(dbl(o.zr), dbl(o.zi)) };
}
// Newton for a Misiurewicz point: z_{q+p}(c) - z_q(c) = 0
function newtonMisiurewicz(cr, ci, q, p, maxSteps = 64) {
  for (let k = 0; k < maxSteps; k++) {
    let zr = 0n, zi = 0n, dr = 0n, di = 0n, qzr = 0n, qzi = 0n, qdr = 0n, qdi = 0n;
    for (let i = 0; i < q + p; i++) {
      const ndr = ((mulF(zr, dr) - mulF(zi, di)) << 1n) + ONE;
      const ndi = (mulF(zr, di) + mulF(zi, dr)) << 1n;
      dr = ndr; di = ndi;
      const zr2 = mulF(zr, zr), zi2 = mulF(zi, zi), zri = mulF(zr, zi);
      zr = zr2 - zi2 + cr; zi = (zri << 1n) + ci;
      if (zr2 + zi2 > (ONE << 40n)) return { cr, ci, ok: false };
      if (i + 1 === q) { qzr = zr; qzi = zi; qdr = dr; qdi = di; }
    }
    const [sr, si] = cdivBig(zr - qzr, zi - qzi, dr - qdr, di - qdi);
    cr -= sr; ci -= si;
    if (Math.hypot(dbl(sr), dbl(si)) < 1e-70) return { cr, ci, ok: true, steps: k + 1 };
  }
  return { cr, ci, ok: false };
}
// Double-precision Newton for a Misiurewicz point (q, p); null if it diverges or is not primitive.
function misiurewiczDouble(c0, q, p) {
  let c = c0;
  for (let k = 0; k < 60; k++) {
    let z = cx(0, 0), d = cx(0, 0), zq = null, dq = null;
    for (let i = 0; i < q + p; i++) {
      d = cadd(cmul(cscale(z, 2), d), cx(1, 0));
      z = cadd(cmul(z, z), c);
      if (!Number.isFinite(z.re) || cabs(z) > 1e8) return null;
      if (i + 1 === q) { zq = z; dq = d; }
    }
    const step = cdiv(csub(z, zq), csub(d, dq));
    c = csub(c, step);
    if (cabs(step) < 1e-15) {
      let zz = cx(0, 0); const zs = [zz];
      for (let i = 0; i < q + p; i++) { zz = cadd(cmul(zz, zz), c); zs.push(zz); }
      for (let qq = 1; qq < q; qq++) if (cabs(csub(zs[qq + p], zs[qq])) < 1e-9) return null;
      if (cabs(csub(zs[q + p], zs[q])) > 1e-9) return null;
      let l = cx(1, 0); for (let i = q; i < q + p; i++) l = cmul(l, cscale(zs[i], 2));
      return { c, l };
    }
  }
  return null;
}
// Ball-period: smallest n such that the image of the c-disk of radius r contains 0.
function ballPeriod(cr, ci, r, maxIter) {
  let zr = 0n, zi = 0n, rz = 0;
  for (let n = 1; n <= maxIter; n++) {
    const az = Math.hypot(dbl(zr), dbl(zi));
    rz = (2 * az + rz) * rz + r;
    const zr2 = mulF(zr, zr), zi2 = mulF(zi, zi), zri = mulF(zr, zi);
    zr = zr2 - zi2 + cr; zi = (zri << 1n) + ci;
    const nz = Math.hypot(dbl(zr), dbl(zi));
    if (nz <= rz) return n;
    if (nz > 4) return 0;
  }
  return 0;
}
// Complex size of the minibrot with nucleus c and period p: 1 / (beta * lambda^2)
function sizeEstimate(cr, ci, p) {
  const { zs } = orbitBig(cr, ci, p - 1, true);
  let l = cx(1, 0), b = cx(1, 0);
  for (let i = 1; i < p; i++) { l = cmul(cscale(zs[i], 2), l); b = cadd(b, cdiv(cx(1, 0), l)); }
  return cdiv(cx(1, 0), cmul(b, cmul(l, l)));
}
function multiplier(cr, ci, q, p) {
  const { zs } = orbitBig(cr, ci, q + p, true);
  let l = cx(1, 0);
  for (let i = q; i < q + p; i++) l = cmul(l, cscale(zs[i], 2));
  return l;
}
// Find a nucleus near (cr, ci): ball of radius r, Newton, accept if within maxDist.
function findNucleusNear(cr, ci, r, maxDist, maxIter = 60000) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const p = ballPeriod(cr, ci, r, maxIter);
    if (p > 0) {
      const nuc = newtonNucleus(cr, ci, p);
      const dist = Math.hypot(dbl(nuc.cr - cr), dbl(nuc.ci - ci));
      if (nuc.residual < 1e-40 && dist < maxDist) {
        const sigma = sizeEstimate(nuc.cr, nuc.ci, p);
        if (DEBUG) log(`  r=${r.toExponential(1)} p=${p} dist=${dist.toExponential(2)} |sigma|=${cabs(sigma).toExponential(2)}`);
        return { cr: nuc.cr, ci: nuc.ci, p, sigma, dist };
      }
      if (DEBUG) log(`  r=${r.toExponential(1)} p=${p} rejected dist=${dist.toExponential(2)} res=${nuc.residual.toExponential(1)}`);
    } else if (DEBUG) log(`  r=${r.toExponential(1)} no period`);
    r *= 0.5;
  }
  return null;
}
// Search a ring at distance ~delta around (mr, mi) for a satellite whose size fits [minRel, maxRel]*delta
function findRingSatellite(mr, mi, delta, minRel = 1e-8, maxRel = 0.3) {
  for (let k = 0; k < 40; k++) {
    const ang = k * 2.399963 + 0.4;
    const cr = mr + big(delta * Math.cos(ang)), ci = mi + big(delta * Math.sin(ang));
    const n = findNucleusNear(cr, ci, delta * 0.5, delta * 8);
    if (n && cabs(n.sigma) < delta * maxRel && cabs(n.sigma) > delta * minRel) return { ...n, delta };
  }
  return null;
}

// ---------- iteration budget via CPU perturbation (same algorithm as the shader) ----------
function estimateIterations(centerRe, centerIm, scale, refRe, refIm, refOrbit, cap, period) {
  const d0 = cx(dbl(centerRe - refRe) / scale, dbl(centerIm - refIm) / scale);
  const N = 24, counts = [];
  const refLen = refOrbit.length;
  let interiorCount = 0, capped = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const px = ((i + 0.5) / N - 0.5) * 2 * 1.78, py = ((j + 0.5) / N - 0.5) * 2;
    const dc = cx(d0.re + px, d0.im + py);
    let d = cx(0, 0), m = 0, n = 0, escaped = false, interior = false;
    let wPrev = null, diffPrev = -1, shrinks = 0;
    while (n < cap) {
      if (period > 0 && m >= period) {
        // one period along the nucleus orbit (Z_p = Z_0 = 0): wrap the index, keep the
        // delta, and test convergence of the one-period return map (interior)
        m = 0;
        const wz = cscale(d, scale);
        if (wPrev) {
          const diff = cabs(csub(wz, wPrev));
          if (diffPrev >= 0) { if (diff < diffPrev * 0.5) { if (++shrinks >= 2) { interior = true; break; } } else shrinks = 0; }
          diffPrev = diff;
        }
        wPrev = wz;
      }
      const Z = refOrbit[m];
      const sd = cscale(d, scale);
      const z = cadd(Z, sd);
      const r2 = z.re * z.re + z.im * z.im;
      if (r2 > 65536) { escaped = true; break; }
      if (!period && m > 0 && m + 1 >= refLen) { d = cscale(z, 1 / scale); m = 0; continue; }
      if (m > 0 && r2 < sd.re * sd.re + sd.im * sd.im) { d = cscale(z, 1 / scale); m = 0; continue; }
      d = cadd(cadd(cmul(cscale(Z, 2), d), cmul(sd, d)), dc);
      m++; n++;
    }
    if (escaped) counts.push(n); else if (interior) interiorCount++; else capped++;
  }
  counts.sort((a, b) => a - b);
  if (DEBUG) log(`    escaped ${counts.length} interior ${interiorCount} capped ${capped} p50 ${counts[counts.length >> 1]} max ${counts[counts.length - 1]}`);
  if (!counts.length) return 500;
  const p99 = counts[Math.min(counts.length - 1, Math.floor(counts.length * 0.99))];
  return Math.max(300, Math.ceil(p99 * 1.35 / 50) * 50);
}

// ================================ main ================================
const t0 = Date.now();

// 1. Misiurewicz point in Seahorse Valley (near M_{23,2}), landing on the repelling fixed point.
let mr = parseDecimal('-0.774672447', BITS), mi = parseDecimal('0.137429292', BITS);
let MQ, MP, LAM;
{
  const c0 = cx(dbl(mr), dbl(mi));
  let best = null;
  for (let p = 1; p <= 3; p++) for (let q = 3; q <= 80; q++) {
    const r = misiurewiczDouble(c0, q, p);
    if (!r) continue;
    const dist = cabs(csub(r.c, c0));
    if (dist > 1e-3 || cabs(r.l) < 2.5) continue;
    const score = Math.log10(cabs(r.l)) / p - dist * 50;
    if (!best || score > best.score) best = { ...r, q, p, dist, score };
  }
  if (!best) throw new Error('no Misiurewicz point near the start');
  const res = newtonMisiurewicz(big(best.c.re), big(best.c.im), best.q, best.p);
  if (!res.ok) throw new Error('BigInt Newton diverged');
  mr = res.cr; mi = res.ci; MQ = best.q; MP = best.p; LAM = multiplier(mr, mi, MQ, MP);
  log(`M = ${dec(mr, 40)} + ${dec(mi, 40)}i  (q=${MQ}, p=${MP})  |lambda|=${cabs(LAM).toFixed(4)} arg=${(Math.atan2(LAM.im, LAM.re) * 180 / Math.PI).toFixed(1)}deg`);
}

// 2. A satellite in a ring of M, deep enough that the nested journey ends near TARGET_ZOOM.
//    Nested journey adds ~ (spiral zoom 6.5) + (final minibrot depth ~ 6.5 more) on top of the satellite's size.
const NESTED_DEPTH = 13.0; // decades from the satellite frame to the destination frame (tuned below)
let sat = null;
for (let e = TARGET_ZOOM - NESTED_DEPTH - 1.0; e > 6 && !sat; e -= 0.5) {
  const delta = Math.pow(10, -e);
  const s = findRingSatellite(mr, mi, delta);
  if (s) {
    const frameZoom = -Math.log10(cabs(s.sigma) * 1.3);
    log(`ring e=${e}: satellite period ${s.p}, |sigma|=${cabs(s.sigma).toExponential(3)}, frame zoom ${frameZoom.toFixed(2)}, dist/delta=${(s.dist / delta).toFixed(2)}`);
    sat = { ...s, e, frameZoom };
  }
}
if (!sat) throw new Error('no satellite found');
const SIG = sat.sigma, SIGABS = cabs(SIG), SIGARG = Math.atan2(SIG.im, SIG.re);

// 3. The satellite's own copy of M: Newton on the tuned equation (q*P, p*P)
const P = sat.p;
const mEst = cadd(cx(dbl(sat.cr), dbl(sat.ci)), cmul(SIG, cx(dbl(mr), dbl(mi))));
let m2r = big(mEst.re) + (sat.cr - big(dbl(sat.cr))), m2i = big(mEst.im) + (sat.ci - big(dbl(sat.ci)));
// (start from nucleus + sigma*M at full precision)
m2r = sat.cr + big(cmul(SIG, cx(dbl(mr), dbl(mi))).re);
m2i = sat.ci + big(cmul(SIG, cx(dbl(mr), dbl(mi))).im);
{
  const res = newtonMisiurewicz(m2r, m2i, MQ * P, MP * P, 80);
  if (!res.ok) throw new Error('nested Misiurewicz Newton failed');
  const moved = Math.hypot(dbl(res.cr - m2r), dbl(res.ci - m2i)) / SIGABS;
  m2r = res.cr; m2i = res.ci;
  const lam2 = multiplier(m2r, m2i, MQ * P, MP * P);
  log(`M' (copy of M inside satellite): moved ${moved.toExponential(2)} sigma from the estimate, |lambda'|=${cabs(lam2).toFixed(3)}, steps=${res.steps}`);
}

// 4. Destination minibrot near M' with arrival zoom in [TARGET, TARGET+1.5]
let dest = null;
for (let rel = 6.0; rel < 12 && !dest; rel += 0.25) {
  const delta = SIGABS * Math.pow(10, -rel);
  const s = findRingSatellite(m2r, m2i, delta, 1e-9, 0.3);
  if (!s) continue;
  const arrival = -Math.log10(cabs(s.sigma) * 1.3);
  if (DEBUG) log(`  rel ${rel}: period ${s.p} arrival ${arrival.toFixed(2)}`);
  if (arrival >= TARGET_ZOOM && arrival <= TARGET_ZOOM + 1.5) dest = { ...s, arrival };
  else if (arrival > TARGET_ZOOM + 1.5) break;
}
if (!dest) throw new Error('no destination minibrot found; adjust NESTED_DEPTH or target');
log(`destination: period ${dest.p}, |sigma|=${cabs(dest.sigma).toExponential(3)}, arrival zoom ${dest.arrival.toFixed(2)}`);

// 5. Keyframes. zoom = log10(1 / half-height). A keyframe is what the camera falls *towards*.
const FULL_CENTER = cx(-0.6, 0), FULL_HALF = 1.3;
const FULL_ZOOM = -Math.log10(FULL_HALF);
const keyframes = [];
const K = (k) => keyframes.push(k);
K({ id: 'whole', name: 'The Whole', re: '-0.6', im: '0', zoom: FULL_ZOOM, rotation: 0, dwell: 0.7,
  blurb: 'Every c for which the orbit of 0 under z -> z^2 + c stays bounded.' });
K({ id: 'elephant', name: 'Elephant Valley', re: '0.3', im: '0.02', zoom: 1.6, rotation: 0, dwell: 0.5, cut: true,
  blurb: 'East of the cusp at c = 1/4. Each trunk is a repelling orbit made visible.' });
K({ id: 'seahorse', name: 'Seahorse Valley', re: '-0.762', im: '0.126', zoom: 1.6, rotation: 0, dwell: 0.5, cut: true,
  blurb: 'The cleft at c = -3/4, where the cardioid meets the period-2 disc.' });
K({ id: 'tail', name: 'Seahorse Tail', re: dec(mr, 150), im: dec(mi, 150), zoom: 3.6, rotation: 0, dwell: 0.35,
  blurb: 'A Misiurewicz point. Its orbit is pre-periodic, and the set is self-similar here.' });
K({ id: 'spiral', name: 'Misiurewicz Spiral', re: dec(mr, 150), im: dec(mi, 150), zoom: 6.5, rotation: 0, dwell: 0.45,
  blurb: `Multiplier |lambda| = ${cabs(LAM).toFixed(2)}. Every ring repeats the last, ${Math.log10(cabs(LAM)).toFixed(2)} decades smaller, period + ${MP}.` });
K({ id: 'rings', name: 'Deeper Rings', re: dec(mr, 150), im: dec(mi, 150), zoom: (6.5 + sat.e) * 0.5, rotation: SIGARG * 0.5, dwell: 0.25,
  blurb: 'Nothing new will appear. That is the point.' });
K({ id: 'satellite', name: `Satellite, period ${P}`, re: dec(sat.cr + big(cmul(SIG, FULL_CENTER).re), 64), im: dec(sat.ci + big(cmul(SIG, FULL_CENTER).im), 64),
  zoom: sat.frameZoom, rotation: SIGARG, dwell: 0.8, period: P, sigma: [SIG.re, SIG.im], nucleusRe: dec(sat.cr, 64), nucleusIm: dec(sat.ci, 64),
  blurb: `A complete copy of the set, 10^${(-Math.log10(SIGABS)).toFixed(1)} times smaller and rolled by ${(SIGARG * 180 / Math.PI).toFixed(0)} degrees. We go in.` });
// nested pass (first-order tuning map c -> N + sigma c; M' is exact)
const nest = (c) => cadd(cx(dbl(sat.cr), dbl(sat.ci)), cmul(SIG, c));
const nestBig = (re, im) => [sat.cr + big(cmul(SIG, cx(re, im)).re), sat.ci + big(cmul(SIG, cx(re, im)).im)];
const dz = -Math.log10(SIGABS);
{
  const [r1, i1] = nestBig(-0.762, 0.126);
  K({ id: 'seahorse-2', name: 'Seahorse Valley, again', re: dec(r1, 64), im: dec(i1, 64), zoom: 1.6 + dz, rotation: SIGARG, dwell: 0.4, period: P, nucleusRe: dec(sat.cr, 64), nucleusIm: dec(sat.ci, 64),
    blurb: 'The copy has its own valley, its own seahorses, its own tail.' });
  K({ id: 'tail-2', name: 'Seahorse Tail, again', re: dec(m2r, 150), im: dec(m2i, 150), zoom: 3.6 + dz, rotation: SIGARG, dwell: 0.35,
    blurb: `The copy's Misiurewicz point. Pre-period ${MQ * P}, period ${MP * P}.` });
  K({ id: 'spiral-2', name: 'Spiral, again', re: dec(m2r, 150), im: dec(m2i, 150), zoom: 6.5 + dz, rotation: SIGARG, dwell: 0.45,
    blurb: 'Same multiplier, same rings. The depth counter is the only thing that changed.' });
}
const DS = dest.sigma, DSARG = Math.atan2(DS.im, DS.re);
const destOff = cmul(DS, FULL_CENTER);
K({ id: 'minibrot', name: 'Minibrot', re: dec(dest.cr + big(destOff.re), 72), im: dec(dest.ci + big(destOff.im), 72), zoom: dest.arrival, rotation: DSARG, dwell: 0.9,
  period: dest.p, sigma: [DS.re, DS.im], nucleusRe: dec(dest.cr, 72), nucleusIm: dec(dest.ci, 72), loop: true,
  blurb: `Period ${dest.p}. A whole Mandelbrot set, 10^${dest.arrival.toFixed(1)} times smaller than the first. The journey begins again.` });

// 6. Iteration budgets
for (const k of keyframes) {
  const cr = parseDecimal(k.re, BITS), ci = parseDecimal(k.im, BITS);
  const scale = Math.pow(10, -k.zoom);
  const cap = Math.min(400000, Math.max(4000, Math.round(400 * Math.pow(Math.max(k.zoom, 1), 1.7))));
  const refRe = k.period ? parseDecimal(k.nucleusRe, BITS) : cr;
  const refIm = k.period ? parseDecimal(k.nucleusIm, BITS) : ci;
  const o = orbitBig(refRe, refIm, k.period ? k.period : cap, true);
  const ref = o.zs;
  if (k.period) ref[k.period] = cx(0, 0);
  k.iterations = estimateIterations(cr, ci, scale, refRe, refIm, ref, cap, k.period || 0);
  k.refEscapes = o.escaped;
  log(`${k.id.padEnd(12)} zoom ${k.zoom.toFixed(2).padStart(6)}  iterations ${String(k.iterations).padStart(6)}  ref ${o.escaped ? 'escapes@' + o.count : 'bounded'}`);
}

const header = `// GENERATED by tools/find-path.mjs on ${new Date().toISOString()} (${((Date.now() - t0) / 1000).toFixed(1)}s).
// The curated camera path for the Descent. Edit freely: every entry is a
// keyframe the camera falls *towards*; the next keyframe's centre stays on
// screen while we zoom. Fields:
//   re, im      centre as decimal strings (arbitrary precision)
//   zoom        log10(1 / half-height of the view)
//   rotation    camera roll in radians at this keyframe
//   dwell       extra scroll time holding this view (relative units)
//   cut         arrive here by a dissolve at equal zoom instead of a zoom
//   period      minibrot nuclei only: the period (the reference orbit closes)
//   nucleusRe/Im  the nucleus itself (the centre is offset so the copy is framed like the whole set)
//   sigma       complex size/orientation estimate of the minibrot
//   iterations  iteration budget that renders this view cleanly
//   loop        the destination: cross-fades back to 'whole' at matching scale
`;
const out = header + `
export const FULL_VIEW = { re: '${FULL_CENTER.re}', im: '${FULL_CENTER.im}', zoom: ${FULL_ZOOM} };
export const MISIUREWICZ = { re: '${dec(mr, 44)}', im: '${dec(mi, 44)}', preperiod: ${MQ}, period: ${MP}, multiplier: [${LAM.re}, ${LAM.im}] };
export const landmarks = ${JSON.stringify(keyframes, null, 2)};
export default landmarks;
`;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const destFile = path.join(__dirname, '..', 'src', 'data', 'landmarks.js');
fs.writeFileSync(destFile, out);
log(`wrote ${path.relative(process.cwd(), destFile)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

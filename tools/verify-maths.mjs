// Verifies the maths the GPU relies on, on the CPU, against exact BigInt iteration.
//   1. Perturbation (scaled deltas, Zhuoran rebasing, periodic wrap) reproduces
//      the escape iteration and smooth iteration count of direct high-precision
//      iteration for sample pixels at every landmark, including the 10^31 minibrot.
//   2. Reference orbits of nuclei close up: |Z_period| is tiny.
//   3. Smooth colouring is continuous across the bailout.
// Run with: npm run verify
import { parseDecimal, referenceOrbit, toDouble, fromDouble, bitsForZoom, ANCHOR_BITS } from '../src/engine/precision/bigfixed.js';
import { landmarks } from '../src/data/landmarks.js';
import * as M from '../src/story/maths.js';

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };

// Direct iteration in BigInt fixed point: returns { n, zr, zi } at escape (|z|^2 > 65536) or cap.
function directIterate(cr, ci, bits, cap) {
  const B = BigInt(bits), esc2 = fromDouble(65536, bits);
  let zr = 0n, zi = 0n, n = 0;
  while (true) {
    const zr2 = (zr * zr) >> B, zi2 = (zi * zi) >> B;
    if (zr2 + zi2 > esc2) return { n, zr: toDouble(zr, bits), zi: toDouble(zi, bits), escaped: true };
    if (n >= cap) break;
    const zri = (zr * zi) >> B;
    zr = zr2 - zi2 + cr; zi = (zri << 1n) + ci; n++;
  }
  return { n, zr: toDouble(zr, bits), zi: toDouble(zi, bits), escaped: false };
}

// The shader's loop, in doubles (what the GPU does in float32 with scaled deltas).
function perturbIterate(orbit, len, period, s, dc, cap) {
  let d = [0, 0], m = 0, n = 0, z = [0, 0];
  for (let i = 0; i < cap * 2 + 10; i++) {
    if (n >= cap) break;
    if (period > 0 && m >= period) m = 0;                       // Z_p = Z_0 = 0: keep d
    const Zr = orbit[2 * m], Zi = orbit[2 * m + 1];
    const sdr = s * d[0], sdi = s * d[1];
    z = [Zr + sdr, Zi + sdi];
    const r2 = z[0] * z[0] + z[1] * z[1];
    if (r2 > 65536) return { n, z, escaped: true };
    if (!period && m > 0 && m + 1 >= len) { d = [z[0] / s, z[1] / s]; m = 0; continue; }
    if (m > 0 && r2 < sdr * sdr + sdi * sdi) { d = [z[0] / s, z[1] / s]; m = 0; continue; }
    d = [2 * (Zr * d[0] - Zi * d[1]) + (sdr * d[0] - sdi * d[1]) + dc[0], 2 * (Zr * d[1] + Zi * d[0]) + (sdr * d[1] + sdi * d[0]) + dc[1]];
    m++; n++;
  }
  return { n, z, escaped: false };
}

const smoothIter = (n, zr, zi) => n + 1 - Math.log2(0.5 * Math.log2(zr * zr + zi * zi));

console.log('--- perturbation vs direct BigInt iteration');
for (const k of landmarks) {
  const bits = bitsForZoom(k.zoom + 2) + 256;
  const cr = parseDecimal(k.re, bits), ci = parseDecimal(k.im, bits);
  const refRe = k.nucleusRe ? parseDecimal(k.nucleusRe, bits) : cr;
  const refIm = k.nucleusIm ? parseDecimal(k.nucleusIm, bits) : ci;
  const period = k.period || 0;
  const cap = Math.min(k.iterations, 20000);
  const ref = referenceOrbit(refRe, refIm, bits, period ? period + 1 : cap * 2);
  if (period) ok(Math.hypot(ref.orbit[2 * period], ref.orbit[2 * period + 1]) < 1e-6, `${k.id}: nucleus orbit closes, |Z_${period}| = ${Math.hypot(ref.orbit[2 * period], ref.orbit[2 * period + 1]).toExponential(1)}`);
  const s = Math.pow(10, -k.zoom);
  const d0 = [toDouble(cr - refRe, bits) / s, toDouble(ci - refIm, bits) / s];
  const rot = k.rotation || 0, c = Math.cos(rot), sn = Math.sin(rot);
  let worst = 0, tested = 0, mismatched = 0;
  for (const [px, py] of [[0.3, 0.2], [-0.9, 0.6], [1.2, -0.7], [-0.4, -0.9], [0.05, 0.9], [1.6, 0.4]]) {
    const dc = [d0[0] + c * px - sn * py, d0[1] + sn * px + c * py];
    const pr = perturbIterate(ref.orbit, ref.length, period, s, dc, cap);
    const sBig = fromDouble(s, bits);
    const B = BigInt(bits);
    const pcr = refRe + ((sBig * fromDouble(dc[0], bits)) >> B), pci = refIm + ((sBig * fromDouble(dc[1], bits)) >> B);
    const di = directIterate(pcr, pci, bits, cap);
    tested++;
    // Long orbits near the boundary are chaotic: no finite-precision method reproduces
    // their final z, so compare escape counts (within 1%) and nu only for short orbits.
    if (process.env.DEBUG) console.log(`    ${k.id} px(${px},${py}) pert n=${pr.n} esc=${pr.escaped} |z|=${Math.hypot(...pr.z).toFixed(3)}  direct n=${di.n} esc=${di.escaped} |z|=${Math.hypot(di.zr, di.zi).toFixed(3)}`);
    if (pr.escaped !== di.escaped || (pr.escaped && Math.abs(pr.n - di.n) > Math.max(1, 0.01 * di.n))) { mismatched++; continue; }
    if (pr.escaped && di.n < 100) worst = Math.max(worst, Math.abs(smoothIter(pr.n, pr.z[0], pr.z[1]) - smoothIter(di.n, di.zr, di.zi)));
  }
  ok(mismatched === 0 && worst < 1e-2, `${k.id.padEnd(12)} zoom 10^${k.zoom.toFixed(2).padStart(6)}  ${tested} pixels, ${mismatched ? `${mismatched} escape counts differ` : 'escape counts match'}, max |Δnu| = ${worst.toExponential(2)}`);
}

console.log('--- smooth colouring continuity');
{
  // nu must not jump when a point crosses the bailout between iterations
  let maxJump = 0;
  for (let i = 0; i < 2000; i++) {
    const cr = -0.75 + (Math.random() - 0.5) * 0.02, ci = 0.1 + (Math.random() - 0.5) * 0.02;
    let zr = 0, zi = 0, n = 0;
    while (n < 500 && zr * zr + zi * zi <= 65536) { const t = zr * zr - zi * zi + cr; zi = 2 * zr * zi + ci; zr = t; n++; }
    if (zr * zr + zi * zi <= 65536) continue;
    const nu = smoothIter(n, zr, zi);
    // the continuous count must not depend on where exactly the orbit was caught:
    // one more iteration (|z| -> |z|^2) leaves nu unchanged up to O(|c|/|z|)
    const zr2 = zr * zr - zi * zi + cr, zi2 = 2 * zr * zi + ci;
    maxJump = Math.max(maxJump, Math.abs(smoothIter(n + 1, zr2, zi2) - nu));
  }
  ok(maxJump < 0.03, `nu is invariant under an extra iteration past the bailout (max jump ${maxJump.toExponential(2)})`);
}

console.log('--- story: Feigenbaum (period-doubling points by Newton on the cycle multiplier)');
{
  const pts = M.feigenbaumPoints(12), ratios = M.feigenbaumRatios(pts);
  const known = [-0.75, -1.25, -1.3680989394, -1.3940461566, -1.3996312389, -1.4008287424, -1.4010852713];
  const err = Math.max(...known.map((k, i) => Math.abs(pts[i] - k)));
  ok(err < 2e-9, `first ${known.length} doubling points match the literature (max error ${err.toExponential(1)}), ${pts.length} points found`);
  const last = ratios[ratios.length - 1];
  ok(Math.abs(last - M.FEIGENBAUM_DELTA) < 2e-4, `width ratios ${ratios.map((r) => r.toFixed(4)).join(' ')} converge to ${M.FEIGENBAUM_DELTA.toFixed(6)}`);
  ok(Math.abs(pts[pts.length - 1] - M.FEIGENBAUM_C_INF) < 1e-5, `last point ${pts[pts.length - 1].toFixed(8)} approaches c_inf = ${M.FEIGENBAUM_C_INF.toFixed(8)}`);
}
console.log('--- story: Dave Boll\'s pi (escape radius 2)');
{
  const want = [33, 315, 3143, 31417, 314160, 3141593];
  const got = M.BOLL_EPS.slice(0, want.length).map((e) => { const b = new M.BollCounter(e); while (!b.step(1e6)); return b.n; });
  ok(got.every((n, i) => n === want[i]), `counts for eps = 0.1 .. 1e-6: ${got.join(' / ')}`);
  ok(M.piPrefix(31417) === 4 && M.piPrefix(3141593) === 6, 'pi-digit prefixes: 31417 -> 4 digits, 3141593 -> 6 digits');
}
console.log('--- story: bulbs and the sunflower');
{
  const b12 = M.bulb(1, 2);
  ok(Math.abs(b12.center[0] + 1) < 1e-9 && Math.abs(b12.radius - 0.25) < 1e-9, 'the 1/2 bulb is the period-2 disc centred at -1 with radius 1/4');
  const attach = M.FIBONACCI_BULBS.map(([p, q]) => { const b = M.bulb(p, q); return M.inCardioid(b.attach[0] + b.normal[0] * 1e-6, b.attach[1] + b.normal[1] * 1e-6) ? 0 : 1; });
  ok(attach.every(Boolean), 'bulb normals point out of the cardioid for 1/2, 1/3, 2/5, 3/8, 5/13, 8/21, 13/34');
  ok(M.FIBONACCI_BULBS.every(([p, q], i) => i < 2 || q === M.FIBONACCI_BULBS[i - 1][1] + M.FIBONACCI_BULBS[i - 2][1]), 'periods 2, 3, 5, 8, 13, 21, 34: each the sum of the previous two');
  const j = M.limbJunction(1, 3).c;
  ok(Math.hypot(j[0] + 0.1010963638, j[1] - 0.9562865108) < 1e-6, `1/3 limb junction = ${j[0].toFixed(7)} + ${j[1].toFixed(7)}i (the classical Misiurewicz point)`);
  const j21 = M.limbJunction(8, 21).c; let zr = 0, zi = 0, n = 0; while (n < 5000) { const t = zr * zr - zi * zi + j21[0]; zi = 2 * zr * zi + j21[1]; zr = t; n++; if (zr * zr + zi * zi > 4) break; }
  ok(n >= 2000, `8/21 limb junction ${j21[0].toFixed(6)} + ${j21[1].toFixed(6)}i is in the set (bounded for ${n} iterations)`);
}

console.log('--- fixed point helpers');
{
  const x = parseDecimal('-0.774672446935673808046117', ANCHOR_BITS);
  ok(Math.abs(toDouble(x, ANCHOR_BITS) + 0.774672446935673808046117) < 1e-15, 'parseDecimal/toDouble round trip');
  ok(toDouble(fromDouble(1.25e-20, ANCHOR_BITS), ANCHOR_BITS) === 1.25e-20, 'fromDouble/toDouble exact for a binary fraction');
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);

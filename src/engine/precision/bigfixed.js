// Arbitrary-precision fixed-point complex arithmetic on BigInt.
// Shared by the main thread (camera anchors), the Web Worker (reference
// orbits) and the build-time path tool. A value x is stored as
// BigInt(round(x * 2^bits)).

export const ANCHOR_BITS = 320; // precision of camera anchors on the main thread

const POW2 = new Map();
export function pow2(bits) {
  let v = POW2.get(bits);
  if (v === undefined) { v = 1n << BigInt(bits); POW2.set(bits, v); }
  return v;
}

/** Parse a decimal string ("-0.75", "1.5e-3", "0.13646737") to fixed point. */
export function parseDecimal(str, bits) {
  let s = String(str).trim().toLowerCase();
  let neg = false;
  if (s.startsWith('-')) { neg = true; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  let exp = 0;
  const ei = s.indexOf('e');
  if (ei >= 0) { exp = parseInt(s.slice(ei + 1), 10) || 0; s = s.slice(0, ei); }
  const di = s.indexOf('.');
  let intPart = s, fracPart = '';
  if (di >= 0) { intPart = s.slice(0, di); fracPart = s.slice(di + 1); }
  const digits = BigInt((intPart + fracPart).replace(/[^0-9]/g, '') || '0');
  let scale = fracPart.length - exp; // value = digits / 10^scale
  let num = digits << BigInt(bits);
  let v;
  if (scale >= 0) {
    const den = 10n ** BigInt(scale);
    v = (num + den / 2n) / den;
  } else {
    v = num * (10n ** BigInt(-scale));
  }
  return neg ? -v : v;
}

/** Fixed point to decimal string with `digits` fractional digits. */
export function toDecimal(v, bits, digits = 20) {
  const neg = v < 0n;
  if (neg) v = -v;
  const scale = 10n ** BigInt(digits);
  const scaled = (v * scale + pow2(bits) / 2n) >> BigInt(bits);
  const ip = scaled / scale;
  let fp = (scaled % scale).toString().padStart(digits, '0');
  return (neg ? '-' : '') + ip.toString() + (digits > 0 ? '.' + fp : '');
}

/** Exact conversion of a JS double to fixed point (rounded to 2^-bits). */
export function fromDouble(x, bits) {
  if (!Number.isFinite(x)) throw new Error('fromDouble: non-finite');
  if (x === 0) return 0n;
  // Scale in two steps to avoid overflow for very large `bits`.
  let e = bits, y = x;
  while (e > 900) { y *= 2 ** 900; e -= 900; }
  y *= 2 ** e;
  return BigInt(Math.round(y));
}

/** Fixed point to nearest double. */
export function toDouble(v, bits) {
  if (v === 0n) return 0;
  // Keep 64 significant bits before converting to avoid huge Number() work.
  const neg = v < 0n; if (neg) v = -v;
  const len = v.toString(2).length;
  let shift = len - 64;
  let d;
  if (shift > 0) d = Number(v >> BigInt(shift)) * 2 ** (shift - bits);
  else d = Number(v) * 2 ** (-bits);
  return neg ? -d : d;
}

/** Fixed point to a double-double [hi, lo]. */
export function toDD(v, bits) {
  const hi = toDouble(v, bits);
  const lo = toDouble(v - fromDouble(hi, bits), bits);
  return [hi, lo];
}

export function rescale(v, fromBits, toBits) {
  if (toBits === fromBits) return v;
  if (toBits > fromBits) return v << BigInt(toBits - fromBits);
  return v >> BigInt(fromBits - toBits);
}

export function mul(a, b, bits) { return (a * b) >> BigInt(bits); }

/** Bits of fixed-point precision needed to resolve a view at zoom 10^zoomExp. */
export function bitsForZoom(zoomExp) {
  const b = Math.ceil(zoomExp * 3.3219281) + 72;
  return Math.max(96, Math.ceil(b / 32) * 32);
}

/**
 * Reference orbit Z_n for c = (cr, ci), both fixed point at `bits`.
 * Returns Float32Array [re0, im0, re1, im1, ...] starting at Z_0 = 0.
 * Stops when |Z| > escapeRadius (so the GPU can rebase) or at maxIter.
 */
export function referenceOrbit(cr, ci, bits, maxIter, escapeRadius = 1e3, onProgress = null) {
  const B = BigInt(bits);
  const one = 1n << B;
  const esc2 = fromDouble(escapeRadius * escapeRadius, bits);
  const out = new Float32Array(2 * (maxIter + 1));
  let zr = 0n, zi = 0n;
  let n = 0;
  out[0] = 0; out[1] = 0;
  let escaped = false;
  while (n < maxIter) {
    const zr2 = (zr * zr) >> B;
    const zi2 = (zi * zi) >> B;
    const zri = (zr * zi) >> B;
    zr = zr2 - zi2 + cr;
    zi = (zri << 1n) + ci;
    n++;
    out[2 * n] = toDouble(zr, bits);
    out[2 * n + 1] = toDouble(zi, bits);
    if (zr2 + zi2 > esc2) { escaped = true; break; }
    if (onProgress && (n & 4095) === 0) onProgress(n / maxIter);
  }
  void one;
  return { orbit: out.subarray(0, 2 * (n + 1)), length: n + 1, escaped };
}

/** Hex (de)serialisation for structured-clone-free transfer to workers. */
export function bigToHex(v) { return (v < 0n ? '-' : '') + (v < 0n ? -v : v).toString(16); }
export function hexToBig(s) { return s.startsWith('-') ? -BigInt('0x' + s.slice(1)) : BigInt('0x' + s); }

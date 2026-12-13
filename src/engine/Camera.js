// The camera is a view of the complex plane: a high-precision anchor (BigInt
// fixed point) plus a small double offset, a zoom exponent and a rotation.
// scale = 10^-zoom is the half-height of the view in complex units.
import { ANCHOR_BITS, parseDecimal, toDecimal, fromDouble, toDouble, toDD } from './precision/bigfixed.js';

export class Camera {
  constructor() {
    this.anchorRe = 0n; this.anchorIm = 0n;  // ANCHOR_BITS fixed point
    this.offX = 0; this.offY = 0;            // doubles, complex units
    this.zoom = 0;                           // log10(1 / scale)
    this.rotation = 0;                       // radians
  }
  get scale() { return Math.pow(10, -this.zoom); }

  copy(o) {
    this.anchorRe = o.anchorRe; this.anchorIm = o.anchorIm;
    this.offX = o.offX; this.offY = o.offY; this.zoom = o.zoom; this.rotation = o.rotation;
    return this;
  }
  clone() { return new Camera().copy(this); }

  setAnchorDecimal(re, im) {
    this.anchorRe = parseDecimal(re, ANCHOR_BITS);
    this.anchorIm = parseDecimal(im, ANCHOR_BITS);
    this.offX = 0; this.offY = 0;
    return this;
  }
  setAnchorBig(re, im) { this.anchorRe = re; this.anchorIm = im; this.offX = 0; this.offY = 0; return this; }

  /** Move the double offset into the anchor so it never loses precision. */
  foldOffset(force = false) {
    const s = this.scale;
    if (force || Math.abs(this.offX) > s || Math.abs(this.offY) > s) {
      this.anchorRe += fromDouble(this.offX, ANCHOR_BITS);
      this.anchorIm += fromDouble(this.offY, ANCHOR_BITS);
      this.offX = 0; this.offY = 0;
    }
  }

  /** Center as approximate doubles (fine for display and shallow views). */
  centerDouble() {
    return [toDouble(this.anchorRe, ANCHOR_BITS) + this.offX, toDouble(this.anchorIm, ANCHOR_BITS) + this.offY];
  }

  /** Center as two float32 pairs (hi, lo) for the double-float shader. */
  centerDF() {
    const [reHi, reLo] = toDD(this.anchorRe, ANCHOR_BITS);
    const [imHi, imLo] = toDD(this.anchorIm, ANCHOR_BITS);
    const re = ddAddDouble(reHi, reLo, this.offX);
    const im = ddAddDouble(imHi, imLo, this.offY);
    const rh = Math.fround(re[0]), ih = Math.fround(im[0]);
    return { hi: [rh, ih], lo: [Math.fround(re[0] - rh + re[1]), Math.fround(im[0] - ih + im[1])] };
  }

  /** (center - reference) as doubles; reference given as BigInt anchor. */
  deltaFrom(refRe, refIm) {
    const dre = toDouble(this.anchorRe - refRe, ANCHOR_BITS) + this.offX;
    const dim = toDouble(this.anchorIm - refIm, ANCHOR_BITS) + this.offY;
    return [dre, dim];
  }

  /** Anchor including the offset, as BigInts (for worker requests / hashing). */
  centerBig() {
    return [this.anchorRe + fromDouble(this.offX, ANCHOR_BITS), this.anchorIm + fromDouble(this.offY, ANCHOR_BITS)];
  }

  centerDecimal(digits) {
    const [re, im] = this.centerBig();
    const d = digits ?? Math.max(6, Math.ceil(this.zoom) + 6);
    return [toDecimal(re, ANCHOR_BITS, d), toDecimal(im, ANCHOR_BITS, d)];
  }

  /** Project a complex point (given as delta from center, doubles) to normalized screen coords (half-height = 1). */
  projectDelta(dx, dy) {
    const s = this.scale, c = Math.cos(-this.rotation), sn = Math.sin(-this.rotation);
    const x = (c * dx - sn * dy) / s, y = (sn * dx + c * dy) / s;
    return [x, y];
  }

  /** Pan by a normalized screen delta (half-height units). */
  panScreen(nx, ny) {
    const s = this.scale, c = Math.cos(this.rotation), sn = Math.sin(this.rotation);
    this.offX += (c * nx - sn * ny) * s;
    this.offY += (sn * nx + c * ny) * s;
    this.foldOffset();
  }

  /** Zoom by dZoom keeping the point at normalized screen coords (nx, ny) fixed. */
  zoomAbout(dZoom, nx, ny) {
    const s0 = this.scale;
    this.zoom += dZoom;
    const s1 = this.scale;
    const k = s0 - s1;
    const c = Math.cos(this.rotation), sn = Math.sin(this.rotation);
    this.offX += (c * nx - sn * ny) * k;
    this.offY += (sn * nx + c * ny) * k;
    this.foldOffset();
  }

  rotMatrix() {
    const c = Math.cos(this.rotation), s = Math.sin(this.rotation);
    return [c, s, -s, c]; // column-major mat2: col0=(c,s) col1=(-s,c)
  }

  toHash() {
    const [re, im] = this.centerDecimal();
    return `#c=${trimZeros(re)},${trimZeros(im)}&z=${this.zoom.toFixed(3)}&r=${(this.rotation).toFixed(3)}`;
  }
  static fromHash(hash) {
    const m = /c=(-?[0-9.]+),(-?[0-9.]+)&z=(-?[0-9.]+)(?:&r=(-?[0-9.]+))?/.exec(hash || '');
    if (!m) return null;
    const re = parseFloat(m[1]), im = parseFloat(m[2]), zoom = parseFloat(m[3]);
    if (!(Math.abs(re) <= 4 && Math.abs(im) <= 4 && zoom >= -1 && zoom <= 40)) return null;
    const cam = new Camera().setAnchorDecimal(m[1], m[2]);
    cam.zoom = zoom; cam.rotation = m[4] ? parseFloat(m[4]) || 0 : 0;
    return cam;
  }
}

function trimZeros(s) { return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; }

// double-double + double in JS (error-free transforms)
function twoSum(a, b) { const s = a + b, bb = s - a; return [s, (a - (s - bb)) + (b - bb)]; }
function ddAddDouble(hi, lo, x) {
  const [s, e] = twoSum(hi, x);
  const l = e + lo;
  const h2 = s + l;
  return [h2, l - (h2 - s)];
}

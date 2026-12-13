// Runtime SDF font atlas: rasterises glyphs with Canvas 2D, then computes a
// signed distance field with the Felzenszwalb/Huttenlocher 1D EDT applied to
// columns then rows. Result is an R8 texture; 0.5 is the glyph edge.
import * as THREE from 'three';

const INF = 1e20;
const CHARS = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~→↔←²·×∞≈°λσ∈ℂ−πδεφ√…±';

function edt1d(f, d, v, z, n) {
  v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1, k = 0; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    if (q === n - 1) { // emit
      for (let qq = 0, kk = 0; qq < n; qq++) { while (z[kk + 1] < qq) kk++; const r = v[kk]; d[qq] = (qq - r) * (qq - r) + f[r]; }
    }
  }
  if (n === 1) d[0] = f[0];
}
function edt2d(grid, w, h, f, d, v, z) {
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, d, v, z, h);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, d, v, z, w);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }
}

export class SDFFont {
  constructor({ fontSize = 40, pad = 12, family = "'Consolas', 'SF Mono', Menlo, 'DejaVu Sans Mono', 'Liberation Mono', ui-monospace, monospace", weight = '300' } = {}) {
    this.fontSize = fontSize; this.pad = pad; this.family = family; this.weight = weight;
    this.cell = fontSize + pad * 2;         // 64
    this.cols = 16;
    this.atlasSize = this.cell * this.cols; // 1024
    this.glyphs = new Map();
    this.texture = null;
    this.radius = pad;
  }

  async build(onProgress) {
    if (document.fonts?.load) { try { await document.fonts.load(`${this.weight} ${this.fontSize}px ${this.family}`); } catch (e) { /* ignore */ } }
    const { cell, fontSize, pad } = this;
    const can = document.createElement('canvas');
    can.width = cell; can.height = cell;
    const ctx = can.getContext('2d', { willReadFrequently: true });
    ctx.font = `${this.weight} ${fontSize}px ${this.family}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    const m = ctx.measureText('Hg');
    const ascent = Math.ceil(m.actualBoundingBoxAscent || fontSize * 0.75);
    this.ascent = ascent;
    this.lineHeight = fontSize * 1.25;
    const data = new Uint8Array(this.atlasSize * this.atlasSize);
    const n = cell * cell;
    const gridOuter = new Float64Array(n), gridInner = new Float64Array(n);
    const f = new Float64Array(cell), d = new Float64Array(cell), v = new Uint16Array(cell), z = new Float64Array(cell + 1);
    let i = 0;
    for (const ch of CHARS) {
      const col = i % this.cols, row = Math.floor(i / this.cols);
      ctx.clearRect(0, 0, cell, cell);
      ctx.fillText(ch, pad, pad + ascent);
      const adv = ctx.measureText(ch).width;
      const img = ctx.getImageData(0, 0, cell, cell).data;
      for (let p = 0; p < n; p++) {
        const a = img[p * 4 + 3] / 255;
        gridOuter[p] = a === 1 ? 0 : a === 0 ? INF : Math.pow(Math.max(0, 0.5 - a), 2);
        gridInner[p] = a === 1 ? INF : a === 0 ? 0 : Math.pow(Math.max(0, a - 0.5), 2);
      }
      edt2d(gridOuter, cell, cell, f, d, v, z);
      edt2d(gridInner, cell, cell, f, d, v, z);
      for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
        const p = y * cell + x;
        const dist = Math.sqrt(gridOuter[p]) - Math.sqrt(gridInner[p]);
        const val = 255 - 255 * (dist / this.radius + 0.5);
        data[(row * cell + y) * this.atlasSize + col * cell + x] = Math.max(0, Math.min(255, Math.round(val)));
      }
      const u0 = (col * cell) / this.atlasSize, v0 = (row * cell) / this.atlasSize;
      this.glyphs.set(ch, { u0, v0, u1: u0 + cell / this.atlasSize, v1: v0 + cell / this.atlasSize, advance: adv });
      i++;
      if (onProgress && (i & 15) === 0) { onProgress(i / CHARS.length); await new Promise((r) => setTimeout(r, 0)); }
    }
    const tex = new THREE.DataTexture(data, this.atlasSize, this.atlasSize, THREE.RedFormat, THREE.UnsignedByteType);
    tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    tex.flipY = false; tex.needsUpdate = true;
    this.texture = tex;
    return this;
  }

  glyph(ch) { return this.glyphs.get(ch) || this.glyphs.get('?'); }
  measure(text, size, tracking = 0) {
    const k = size / this.fontSize; let w = 0;
    for (const ch of text) w += this.glyph(ch).advance * k + tracking;
    return w;
  }
  static get CHARS() { return CHARS; }
}

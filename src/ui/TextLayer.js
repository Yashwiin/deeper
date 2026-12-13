// All on-screen text is drawn here, in WebGL, as instanced SDF glyph quads.
// Items are retained by id and re-laid-out every frame (cheap: a few hundred
// glyphs). Supports scramble (random glyphs resolve into the real ones),
// per-item glitch and hit-testing for the WebGL UI.
import * as THREE from 'three';
import { SH } from '../engine/shaders.js';
import { SDFFont } from './SDFFont.js';

const POOL = 'abcdefghijklmnopqrstuvwxyz0123456789+-=<>/\\|*#%&';
const MAX_GLYPHS = 6000;

export class TextLayer {
  constructor(font) {
    this.font = font;
    this.items = new Map();
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index; geo.attributes.position = base.attributes.position; geo.attributes.uv = base.attributes.uv;
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLYPHS * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLYPHS * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.aUV = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLYPHS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLYPHS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aFx = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLYPHS * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.aPos); geo.setAttribute('aSize', this.aSize); geo.setAttribute('aUV', this.aUV);
    geo.setAttribute('aColor', this.aColor); geo.setAttribute('aFx', this.aFx);
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: SH.textVert, fragmentShader: SH.textFrag,
      uniforms: { uRes: { value: new THREE.Vector2(1, 1) }, tAtlas: { value: font.texture }, uTime: { value: 0 } },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.width = 1; this.height = 1;
    this.scrambleSeed = 0;
  }

  /** Create or update an item. Coordinates in CSS px; y is the top of the line box. */
  set(id, props) {
    let it = this.items.get(id);
    if (!it) {
      it = { id, text: '', x: 0, y: 0, size: 14, color: [0.85, 0.88, 0.92], alpha: 1, align: 'left', scramble: 0, glitch: 0, tracking: 0, lineHeight: 1.35, maxWidth: 0, bounds: null, visible: true, hit: false };
      this.items.set(id, it);
    }
    Object.assign(it, props);
    return it;
  }
  get(id) { return this.items.get(id); }
  remove(id) { this.items.delete(id); }

  /** Items flagged `hit` whose bounds contain (x, y). */
  hitTest(x, y) {
    for (const it of this.items.values()) {
      if (!it.hit || !it.bounds || !it.visible || it.alpha <= 0.02) continue;
      const b = it.bounds;
      if (x >= b.x - 8 && x <= b.x + b.w + 8 && y >= b.y - 6 && y <= b.y + b.h + 6) return it;
    }
    return null;
  }

  /** Word-wrap helper. */
  wrap(text, size, maxWidth, tracking = 0) {
    const words = text.split(' '); const lines = []; let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (this.font.measure(t, size, tracking) > maxWidth && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  render(gl, width, height, time) {
    this.width = width; this.height = height;
    this.mat.uniforms.uRes.value.set(width, height);
    this.mat.uniforms.uTime.value = time;
    const seed = Math.floor(time * 18);
    const font = this.font, cell = font.cell, pad = font.pad, asc = font.ascent;
    let n = 0;
    const P = this.aPos.array, S = this.aSize.array, U = this.aUV.array, C = this.aColor.array, F = this.aFx.array;
    for (const it of this.items.values()) {
      if (!it.visible || it.alpha <= 0.003 || !it.text) { it.bounds = null; continue; }
      const k = it.size / font.fontSize;
      const lines = it.maxWidth > 0 ? this.wrap(it.text, it.size, it.maxWidth, it.tracking) : it.text.split('\n');
      const lh = it.size * it.lineHeight;
      let bx0 = Infinity, bx1 = -Infinity;
      let charIndex = 0;
      const total = it.text.length;
      lines.forEach((line, li) => {
        const w = font.measure(line, it.size, it.tracking);
        let x = it.align === 'center' ? it.x - w / 2 : it.align === 'right' ? it.x - w : it.x;
        bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x + w);
        const baseline = it.y + li * lh + it.size * 0.95;
        for (const ch of line) {
          const resolved = it.scramble <= 0 || (charIndex / Math.max(1, total)) < (1 - it.scramble);
          let g;
          if (resolved || ch === ' ') g = font.glyph(ch);
          else {
            const r = (Math.sin((charIndex * 12.9898 + seed * 78.233) * 43758.5453) * 0.5 + 0.5);
            g = font.glyph(POOL[Math.floor(r * POOL.length) % POOL.length]);
          }
          if (ch !== ' ' && n < MAX_GLYPHS) {
            P[n * 2] = x - pad * k; P[n * 2 + 1] = baseline - (pad + asc) * k;
            S[n * 2] = cell * k; S[n * 2 + 1] = cell * k;
            U[n * 4] = g.u0; U[n * 4 + 1] = g.v0; U[n * 4 + 2] = g.u1; U[n * 4 + 3] = g.v1;
            C[n * 4] = it.color[0]; C[n * 4 + 1] = it.color[1]; C[n * 4 + 2] = it.color[2]; C[n * 4 + 3] = it.alpha * (resolved ? 1 : 0.7);
            F[n * 2] = it.glitch; F[n * 2 + 1] = (charIndex * 0.37) % 1;
            n++;
          }
          x += g.advance * k + it.tracking;
          charIndex++;
        }
        charIndex++; // the newline / space between lines
      });
      it.bounds = { x: bx0, y: it.y, w: bx1 - bx0, h: lines.length * lh };
    }
    this.geo.instanceCount = n;
    for (const a of [this.aPos, this.aSize, this.aUV, this.aColor, this.aFx]) { a.needsUpdate = true; a.updateRanges = []; }
    if (n === 0) return;
    gl.setRenderTarget(null);
    gl.render(this.scene, this.cam);
  }
}

export { SDFFont };

// Main-thread manager for reference orbits: talks to the worker, caches
// results and uploads them as RG32F textures for the perturbation shader.
import * as THREE from 'three';
import { bigToHex } from './bigfixed.js';

export const REF_TEX_WIDTH = 4096;

export class ReferenceOrbits {
  constructor() {
    this.worker = new Worker(new URL('./reference.worker.js', import.meta.url), { type: 'module' });
    this.pending = new Map();
    this.cache = new Map();
    this.nextId = 1;
    this.onProgress = null;
    this.worker.onmessage = (ev) => {
      const m = ev.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') { p.progress = m.progress; this.onProgress?.(); return; }
      this.pending.delete(m.id);
      const entry = {
        key: p.key, anchorRe: p.anchorRe, anchorIm: p.anchorIm,
        orbit: m.orbit, length: m.length, escaped: m.escaped, bits: m.bits, maxIter: p.maxIter,
        texture: null, ms: m.ms
      };
      this.cache.set(p.key, entry);
      p.resolve(entry);
    };
  }

  /** Request an orbit for a BigInt anchor (ANCHOR_BITS fixed point). */
  request(key, anchorRe, anchorIm, bits, maxIter) {
    const have = this.cache.get(key);
    if (have && have.maxIter >= maxIter && have.bits >= bits) return Promise.resolve(have);
    for (const p of this.pending.values()) if (p.key === key && p.maxIter >= maxIter) return p.promise;
    const id = this.nextId++;
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    this.pending.set(id, { key, anchorRe, anchorIm, maxIter, resolve, promise, progress: 0 });
    this.worker.postMessage({ type: 'orbit', id, reHex: bigToHex(anchorRe), imHex: bigToHex(anchorIm), bits, maxIter });
    return promise;
  }

  get(key) { return this.cache.get(key) || null; }

  /** Aggregate progress of pending work, 0..1 (1 when idle). */
  progress() {
    if (this.pending.size === 0) return 1;
    let s = 0; for (const p of this.pending.values()) s += p.progress;
    return s / this.pending.size;
  }

  /** Lazily build/update the RG32F texture holding an orbit. */
  texture(entry) {
    if (entry.texture) return entry.texture;
    const rows = Math.ceil(entry.length / REF_TEX_WIDTH);
    const data = new Float32Array(REF_TEX_WIDTH * rows * 2);
    data.set(entry.orbit.subarray(0, entry.length * 2));
    const tex = new THREE.DataTexture(data, REF_TEX_WIDTH, rows, THREE.RGFormat, THREE.FloatType);
    tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false; tex.needsUpdate = true;
    entry.texture = tex;
    return tex;
  }

  dispose() { this.worker.terminate(); for (const e of this.cache.values()) e.texture?.dispose(); }
}

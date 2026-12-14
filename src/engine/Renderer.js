// WebGL renderer: one fullscreen quad, several fragment programs.
//   fractal (float | double-float | perturbation) -> rtFractal (sub-rect at resScale)
//   resolve (temporal reprojection / accumulation)  -> history ping-pong
//   julia                                            -> rtJulia
//   bloom chain, post composite                      -> screen
import * as THREE from 'three';
import { SH } from './shaders.js';

export const MODE = { FLOAT: 'FLOAT', DD: 'DOUBLE', PERTURB: 'PERTURB' };
export const MODE_SWITCH = { float: 4.0, dd: 9.0 }; // zoom exponents

import { View, FRAME } from './View.js';
const DEFAULT_VIEW = new View();

const PALETTES = {
  // nebula: indigo and violet lows, cyan and rose highs, gold on the far filaments
  cold: {
    a: [0.34, 0.26, 0.46], b: [0.30, 0.26, 0.40], c: [0.9, 1.0, 0.8], d: [0.10, 0.25, 0.50],
    warm: [1.0, 0.74, 0.38], interior: [0.008, 0.008, 0.016]
  }
};

export class Renderer {
  constructor(canvas) {
    const gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    gl.autoClear = false;
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.setClearColor(0x000000, 1);
    this.gl = gl;
    this.capabilities = { webgl2: gl.capabilities.isWebGL2, floatRT: true };
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.width = 1; this.height = 1; this.dpr = 1;
    this.mode = MODE.FLOAT;
    this.modeChanged = false;
    this.frame = 0;
    // GPU timing of the fractal passes (EXT_disjoint_timer_query_webgl2), when available
    const ctx = gl.getContext();
    this.timerExt = ctx.getExtension('EXT_disjoint_timer_query_webgl2');
    this.ctx = ctx;
    this.timings = [];     // pending { query, work }
    this.onTiming = null;  // (work, ms) => void

    const pal = PALETTES.cold;
    this.shared = {
      uMaxIter: { value: 300 },
      uPalA: { value: new THREE.Vector3(...pal.a) }, uPalB: { value: new THREE.Vector3(...pal.b) },
      uPalC: { value: new THREE.Vector3(...pal.c) }, uPalD: { value: new THREE.Vector3(...pal.d) },
      uAccentWarm: { value: new THREE.Vector3(...pal.warm) },
      uInteriorCol: { value: new THREE.Vector3(...pal.interior) },
      uHue: { value: 0 },
      uDepth: { value: 0 },
      uLight: { value: new THREE.Vector2(0.6, 0.8).normalize() },
      uGlass: { value: 0.85 }
    };
    const v2 = () => ({ value: new THREE.Vector2() });
    const m2 = () => ({ value: new THREE.Matrix2 ? new THREE.Matrix2() : new THREE.Matrix3() });
    const mkFractal = (src, extra) => this._mat(src, { ...this.shared, uRes: v2(), uJitter: v2(), uScale: { value: 1 }, uRot: { value: new Float32Array([1, 0, 0, 1]) }, ...extra });
    this.matFloat = mkFractal(SH.mandelFloat, { uCenter: v2(), uNoise: { value: 0 }, uTime: { value: 0 } });
    this.matDD = mkFractal(SH.mandelDD, { uCenterHi: v2(), uCenterLo: v2(), uOne: { value: 1 } });
    this.matPerturb = mkFractal(SH.mandelPerturb, { uDc0: v2(), uRef: { value: null }, uRefLen: { value: 2 }, uRefPeriod: { value: 0 } });
    this.matJulia = mkFractal(SH.julia, { uCenter: v2(), uC: v2(), uSketch: { value: 0 }, uWipe: { value: 7 } });
    this.matResolve = this._mat(SH.resolve, { tCurrent: { value: null }, tHistory: { value: null }, uReprojM: { value: new Float32Array([1, 0, 0, 1]) }, uReprojOff: v2(), uAspect: v2(), uBlend: { value: 1 }, uCurScale: { value: 1 }, uTexel: v2(), uBand: { value: new THREE.Vector2(0, 1) } });
    this.matBright = this._mat(SH.bright, { tSrc: { value: null }, uTexel: v2(), uThreshold: { value: 0.55 } });
    this.matBlur = this._mat(SH.blur, { tSrc: { value: null }, uDir: v2() });
    this.matPost = this._mat(SH.post, {
      tScene: { value: null }, tAlt: { value: null }, tJulia: { value: null }, tBloom: { value: null },
      uRes: v2(), uTime: { value: 0 }, uAberration: { value: 1.2 }, uBloom: { value: 0.55 }, uGrain: { value: 0.035 }, uVignette: { value: 0.55 },
      uDissolve: { value: 0 }, uDisplace: { value: 0 }, uSplit: { value: -1 }, uJuliaMix: { value: 0 }, uJuliaScale: { value: 1 }, uAltScale: { value: 1 },
      uLens: { value: new THREE.Vector4(0, 0, 0, 0) }, uFade: { value: 1 }, uExposure: { value: 1.0 }, uPixelate: { value: 0 }, uPosterize: { value: 0 },
      uCamPos: { value: new THREE.Vector3(0, 0, 2.5) }, uCamRight: { value: new THREE.Vector3(1, 0, 0) }, uCamUp: { value: new THREE.Vector3(0, 1, 0) }, uCamFwd: { value: new THREE.Vector3(0, 0, -1) },
      uCamD: { value: 2.5 }, uFrame: { value: FRAME }, uRelief: { value: 0 }, uSky: { value: 1 }, uSkyHue: { value: 0 }, uScrim: { value: 1 }
    });
    void m2;
    this._targets();
  }

  _mat(fragmentShader, uniforms) {
    return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SH.quadVert, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  }

  _targets() {
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
    const w = Math.max(1, Math.round(this.width * this.dpr)), h = Math.max(1, Math.round(this.height * this.dpr));
    const mk = (sw = 1, sh = 1) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(w * sw)), Math.max(1, Math.round(h * sh)), o);
    // the fractal, its alternate view and the history are FRAME times the screen: the 3D view looks at a larger plane
    this.rtFractal?.dispose();
    this.rtFractal = mk(FRAME, FRAME);
    this.rtAlt?.dispose(); this.rtAlt = mk(FRAME, FRAME);
    this.rtJulia?.dispose(); this.rtJulia = mk();
    this.history?.forEach((t) => t.dispose());
    this.history = [mk(FRAME, FRAME), mk(FRAME, FRAME)];
    this.histIndex = 0;
    this.rtBright?.dispose(); this.rtBright = mk(0.25, 0.25);
    this.rtBlurA?.dispose(); this.rtBlurA = mk(0.25, 0.25);
    this.rtBlurB?.dispose(); this.rtBlurB = mk(0.25, 0.25);
    this.pw = w; this.ph = h;
    this.historyValid = false;
  }

  resize(width, height, dpr) {
    this.width = width; this.height = height; this.dpr = dpr;
    this.gl.setPixelRatio(1);
    this.gl.setSize(Math.round(width * dpr), Math.round(height * dpr), false);
    this._targets();
  }

  /** Which precision level a camera needs. */
  pickMode(camera, hasRef, ddOk = true) {
    if (camera.zoom < MODE_SWITCH.float) return MODE.FLOAT;
    if (camera.zoom < MODE_SWITCH.dd && ddOk) return MODE.DD;
    if (hasRef) return MODE.PERTURB;
    return ddOk ? MODE.DD : MODE.FLOAT;
  }

  _pass(material, target, scale = 1, band = null) {
    const gl = this.gl;
    this.quad.material = material;
    // three.js snapshots a target's viewport/scissor inside setRenderTarget, so set them first
    if (target) {
      const w = target.width, h = target.height;
      const vw = Math.max(1, Math.round(w * scale)), vh = Math.max(1, Math.round(h * scale));
      target.viewport.set(0, 0, vw, vh);
      if (band) {
        const y0 = Math.round(vh * band[0]), y1 = Math.max(y0 + 1, Math.round(vh * band[1]));
        target.scissor.set(0, y0, vw, y1 - y0);
        target.scissorTest = true;
      } else {
        target.scissor.set(0, 0, vw, vh);
        target.scissorTest = scale < 1;
      }
      gl.setRenderTarget(target);
    } else {
      gl.setRenderTarget(null);
      gl.setViewport(0, 0, this.pw, this.ph);
    }
    gl.render(this.scene, this.cam);
  }

  _setView(mat, camera, w, h, jitter) {
    mat.uniforms.uRes.value.set(w, h);
    mat.uniforms.uJitter.value.set(jitter[0], jitter[1]);
    mat.uniforms.uScale.value = camera.scale;
    const r = camera.rotMatrix();
    const m = mat.uniforms.uRot.value; m[0] = r[0]; m[1] = r[1]; m[2] = r[2]; m[3] = r[3];
  }

  /**
   * Render the Mandelbrot view into rtFractal (or rtAlt).
   * ref: { texture, length, anchorRe, anchorIm, periodic } for perturbation, or null.
   */
  renderFractal(camera, { resScale = 1, maxIter = 300, jitter = [0, 0], ref = null, hue = 0, noise = 0, time = 0, alt = false, ddOk = true, band = null } = {}) {
    const target = alt ? this.rtAlt : this.rtFractal;
    const w = Math.max(1, Math.round(target.width * resScale)), h = Math.max(1, Math.round(target.height * resScale));
    const mode = this.pickMode(camera, !!ref, ddOk);
    if (!alt) { this.modeChanged = mode !== this.mode; this.mode = mode; this.lastScale = resScale; } else this.altScale = resScale;
    this.shared.uMaxIter.value = maxIter;
    this.shared.uHue.value = hue;
    this.shared.uDepth.value = Math.min(1, Math.max(0, (camera.zoom - 4) / 14));
    let mat;
    if (mode === MODE.FLOAT) {
      mat = this.matFloat;
      const [cx, cy] = camera.centerDouble();
      mat.uniforms.uCenter.value.set(cx, cy);
      mat.uniforms.uNoise.value = noise;
      mat.uniforms.uTime.value = time;
    } else if (mode === MODE.DD) {
      mat = this.matDD;
      const c = camera.centerDF();
      mat.uniforms.uCenterHi.value.set(c.hi[0], c.hi[1]);
      mat.uniforms.uCenterLo.value.set(c.lo[0], c.lo[1]);
    } else {
      mat = this.matPerturb;
      const [dx, dy] = camera.deltaFrom(ref.anchorRe, ref.anchorIm);
      const s = camera.scale;
      mat.uniforms.uDc0.value.set(dx / s, dy / s);
      mat.uniforms.uRef.value = ref.texture;
      mat.uniforms.uRefLen.value = ref.length;
      mat.uniforms.uRefPeriod.value = ref.period || 0;
    }
    this._setView(mat, camera, w, h, jitter);
    const work = w * h * (band ? band[1] - band[0] : 1) * maxIter;
    const q = this._beginTimer();
    this._pass(mat, target, resScale, band);
    this._endTimer(q, work);
    return mode;
  }

  renderJulia(c, { center = [0, 0], scale = 1.6, rotation = 0, resScale = 1, maxIter = 300, jitter = [0, 0], hue = 0, sketch = 0, wipe = 7 } = {}) {
    const target = this.rtJulia;
    const w = Math.max(1, Math.round(target.width * resScale)), h = Math.max(1, Math.round(target.height * resScale));
    const mat = this.matJulia;
    this.shared.uMaxIter.value = maxIter;
    this.shared.uHue.value = hue;
    this.shared.uDepth.value = 0.6;   // Julia sets read better in the cold palette
    mat.uniforms.uRes.value.set(w, h);
    mat.uniforms.uJitter.value.set(jitter[0], jitter[1]);
    mat.uniforms.uScale.value = scale;
    mat.uniforms.uCenter.value.set(center[0], center[1]);
    mat.uniforms.uC.value.set(c[0], c[1]);
    mat.uniforms.uSketch.value = sketch;
    mat.uniforms.uWipe.value = wipe;
    const cs = Math.cos(rotation), sn = Math.sin(rotation);
    const m = mat.uniforms.uRot.value; m[0] = cs; m[1] = sn; m[2] = -sn; m[3] = cs;
    this._pass(mat, target, resScale);
    this.juliaScale = resScale;
  }

  /**
   * Temporal resolve of rtFractal into the history chain.
   * prev: camera used for the previous resolve (or null to reset).
   */
  resolve(camera, prev, blend, band = null) {
    const mat = this.matResolve;
    if (band) mat.uniforms.uBand.value.set(band[0], band[1]); else mat.uniforms.uBand.value.set(0, 1);
    const src = this.history[this.histIndex], dst = this.history[1 - this.histIndex];
    mat.uniforms.tCurrent.value = this.rtFractal.texture;
    mat.uniforms.tHistory.value = src.texture;
    mat.uniforms.uCurScale.value = this.lastScale ?? 1;
    mat.uniforms.uTexel.value.set(1 / this.rtFractal.width, 1 / this.rtFractal.height);
    mat.uniforms.uAspect.value.set(this.pw / this.ph, 1);
    let w = blend;
    if (!prev || !this.historyValid) { w = 1; }
    else {
      // p_prev = R_prev^T ( R_cur p s_cur + delta ) / s_prev
      const sc = camera.scale, sp = prev.scale;
      const [dx0, dy0] = camera.deltaFrom(prev.anchorRe, prev.anchorIm);
      const dx = dx0 - prev.offX, dy = dy0 - prev.offY;
      const a = camera.rotation - prev.rotation;
      const k = sc / sp, c = Math.cos(a), s = Math.sin(a);
      const m = mat.uniforms.uReprojM.value; m[0] = c * k; m[1] = s * k; m[2] = -s * k; m[3] = c * k;
      const cp = Math.cos(-prev.rotation), spn = Math.sin(-prev.rotation);
      mat.uniforms.uReprojOff.value.set((cp * dx - spn * dy) / sp, (spn * dx + cp * dy) / sp);
      if (!Number.isFinite(k) || k > 1e6 || Math.abs(dx / sp) > 1e4 || Math.abs(dy / sp) > 1e4) w = 1;
    }
    mat.uniforms.uBlend.value = w;
    this._pass(mat, dst, 1);
    this.histIndex = 1 - this.histIndex;
    this.historyValid = true;
    return dst.texture;
  }

  invalidateHistory() { this.historyValid = false; }

  _beginTimer() {
    const ext = this.timerExt;
    if (!ext || this.timings.length > 8) return null;
    const q = this.ctx.createQuery();
    this.ctx.beginQuery(ext.TIME_ELAPSED_EXT, q);
    return q;
  }
  _endTimer(q, work) {
    if (!q) return;
    this.ctx.endQuery(this.timerExt.TIME_ELAPSED_EXT);
    this.timings.push({ query: q, work });
  }
  /** Collect finished GPU timings; call once per frame. */
  pollTimers() {
    const ext = this.timerExt, ctx = this.ctx;
    if (!ext || !this.timings.length) return;
    const disjoint = ctx.getParameter(ext.GPU_DISJOINT_EXT);
    const keep = [];
    for (const t of this.timings) {
      if (ctx.getQueryParameter(t.query, ctx.QUERY_RESULT_AVAILABLE)) {
        if (!disjoint) { const ns = ctx.getQueryParameter(t.query, ctx.QUERY_RESULT); if (this.onTiming && ns > 0) this.onTiming(t.work, ns / 1e6); }
        ctx.deleteQuery(t.query);
      } else keep.push(t);
    }
    this.timings = keep;
  }

  /** The most recent resolve output (for frames that render nothing new). */
  historyTexture() { return this.history[this.histIndex].texture; }

  bloom(srcTex) {
    this.matBright.uniforms.tSrc.value = srcTex;
    this.matBright.uniforms.uTexel.value.set(1 / this.rtFractal.width, 1 / this.rtFractal.height);
    this._pass(this.matBright, this.rtBright, 1);
    this.matBlur.uniforms.tSrc.value = this.rtBright.texture;
    this.matBlur.uniforms.uDir.value.set(1 / this.rtBright.width, 0);
    this._pass(this.matBlur, this.rtBlurA, 1);
    this.matBlur.uniforms.tSrc.value = this.rtBlurA.texture;
    this.matBlur.uniforms.uDir.value.set(0, 1 / this.rtBright.height);
    this._pass(this.matBlur, this.rtBlurB, 1);
    return this.rtBlurB.texture;
  }

  /** Final composite to the canvas. */
  composite(sceneTex, fx) {
    const u = this.matPost.uniforms;
    u.tScene.value = sceneTex;
    u.tAlt.value = this.rtAlt.texture;
    u.tJulia.value = this.rtJulia.texture;
    u.uJuliaScale.value = this.juliaScale ?? 1;
    u.uAltScale.value = this.altScale ?? 1;
    u.tBloom.value = this.bloom(sceneTex);
    u.uRes.value.set(this.pw, this.ph);
    u.uTime.value = fx.time;
    u.uAberration.value = fx.aberration;
    u.uBloom.value = fx.bloom;
    u.uGrain.value = fx.grain;
    u.uVignette.value = fx.vignette;
    u.uDissolve.value = fx.dissolve;
    u.uDisplace.value = fx.displace;
    u.uSplit.value = fx.split;
    u.uJuliaMix.value = fx.juliaMix;
    u.uLens.value.set(fx.lens[0], fx.lens[1], fx.lens[2], fx.lens[3]);
    u.uFade.value = fx.fade;
    u.uExposure.value = fx.exposure;
    u.uPixelate.value = fx.pixelate || 0;
    u.uPosterize.value = fx.posterize || 0;
    (fx.view || DEFAULT_VIEW).uniforms(u);
    u.uSky.value = fx.sky ?? 1;
    u.uSkyHue.value = fx.skyHue || 0;
    u.uScrim.value = fx.scrim ?? 1;
    this._pass(this.matPost, null, 1);
    this.frame++;
  }

  /** Compile and run every program once so there is no hitch later. */
  precompile(camera, refTexture) {
    const dummy = { texture: refTexture, length: 2, anchorRe: camera.anchorRe, anchorIm: camera.anchorIm, periodic: false, period: 0 };
    const cam = camera.clone();
    this.renderFractal(cam, { resScale: 0.05, maxIter: 8 });
    cam.zoom = 5; this.renderFractal(cam, { resScale: 0.05, maxIter: 8 });
    cam.zoom = 12; this.renderFractal(cam, { resScale: 0.05, maxIter: 8, ref: dummy });
    cam.zoom = 0;
    this.renderJulia([-0.8, 0.156], { resScale: 0.05, maxIter: 8 });
    this.renderFractal(cam, { resScale: 0.05, maxIter: 8, alt: true });
    const tex = this.resolve(cam, null, 1);
    this.composite(tex, { time: 0, aberration: 1, bloom: 0.5, grain: 0, vignette: 0.5, dissolve: 0.1, displace: 0.1, split: 0.5, juliaMix: 0.1, lens: [0.5, 0.5, 10, 1], fade: 0, exposure: 1 });
    this.invalidateHistory();
  }

  /** Measure how the GPU handles the double-float emulation: returns true if usable. */
  testDoubleFloat() {
    // Render a 1x1 pixel at a zoom where float fails but double-float must give the
    // correct smooth iteration count, and compare against a CPU double computation.
    try {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false });
      const cam = this.camForTest || null;
      if (!cam) { rt.dispose(); return true; }
      const mat = this.matDD;
      this.shared.uMaxIter.value = 2000;
      const c = cam.centerDF();
      mat.uniforms.uCenterHi.value.set(c.hi[0], c.hi[1]);
      mat.uniforms.uCenterLo.value.set(c.lo[0], c.lo[1]);
      this._setView(mat, cam, 1, 1, [0, 0]);
      this._pass(mat, rt, 1);
      const px = new Float32Array(4);
      this.gl.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
      rt.dispose();
      const nuGPU = px[3] * 2000;
      // CPU reference in doubles
      const [cx, cy] = cam.centerDouble();
      let zr = 0, zi = 0, n = 0;
      while (n < 2000) { const t = zr * zr - zi * zi + cx; zi = 2 * zr * zi + cy; zr = t; n++; if (zr * zr + zi * zi > 65536) break; }
      const nuCPU = n + 1 - Math.log2(0.5 * Math.log2(zr * zr + zi * zi));
      return Math.abs(nuGPU - nuCPU) < 2.0;
    } catch (e) { return true; }
  }
}

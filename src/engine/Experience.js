// The whole experience: one canvas, one frame loop. Sections are derived from
// scroll progress; the intro is time-driven. Everything visible is WebGL.
import { gsap } from 'gsap';
import { Renderer, MODE } from './Renderer.js';
import { Camera } from './Camera.js';
import { View, FRAME } from './View.js';
import { Quality, WorkBudget } from './Quality.js';
import { ReferenceOrbits } from './precision/ReferenceOrbits.js';
import { bitsForZoom, toDouble, ANCHOR_BITS, parseDecimal } from './precision/bigfixed.js';
import { SDFFont } from '../ui/SDFFont.js';
import { TextLayer } from '../ui/TextLayer.js';
import { Overlay } from '../ui/Overlay.js';
import { Path } from '../scroll/Path.js';
import { Controls } from '../explore/Controls.js';
import { Sonata } from '../audio/Sonata.js';
import { Story } from '../story/Story.js';
import { SITE } from '../data/copy.js';
import { COLD, WARM, DIM, INK, clamp01, smooth, lerp, range } from '../ui/palette.js';

// story: the eight chapters; descent: the scripted zoom (loops); explore: free controls
export const SECTIONS = { story: [0, 0.56], descent: [0.56, 0.93], explore: [0.93, 1.0] };
export const SCROLL_SCREENS = 50;
export const FEIGENBAUM_REF = '-1.401155189092050955';

const ZOOM_MIN = -0.6, ZOOM_MAX = 36;   // float32-scaled perturbation is exact up to ~10^36
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export class Experience {
  constructor(canvas, { reducedMotion = false, onProgress = () => {}, onReady = () => {}, onState = () => {} } = {}) {
    this.canvas = canvas;
    this.reduced = reducedMotion;
    this.onProgress = onProgress; this.onReady = onReady; this.onState = onState;
    this.progress = 0; this.progressTarget = 0;
    this.time = 0; this.started = false; this.entered = false;
    this.intro = { t: 0, done: reducedMotion, skip: false };
    this.exploreCam = null; this.flight = null;
    this.view = new View(); this.viewVec = [0, 0]; this.viewRelief = 0;
    this.juliaC = [-0.7746724469, 0.1374292923];
    this.lensOn = true;
    this.hover = null;
    this.fps = 0;
    this.ddOk = true;
    this.lastTickKey = null;
    this.hashTimer = 0;
    this.section = 'story';
    this.budget = new WorkBudget();
    this.prog = { sample: -1, band: 0, N: 1, maxIter: 1 };   // progressive refinement state
    this.lastRefTex = null;
    this.contextLost = false;
  }

  async init() {
    const r = (this.renderer = new Renderer(this.canvas));
    r.onTiming = (work, ms) => this.budget.observe(work, ms);
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; console.warn('[deeper] WebGL context lost; waiting for restore'); });
    this.canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; r.invalidateHistory(); this.prog.sample = -1; this.budget.tp *= 0.5; });
    this._resize();
    window.addEventListener('resize', () => this._resize());
    this.onProgress(0.05, 'shaders');
    this.font = await new SDFFont().build((p) => this.onProgress(0.05 + p * 0.35, 'glyphs'));
    this.text = new TextLayer(this.font);
    this.overlay = new Overlay();
    this.path = new Path(this.reduced);
    this.refs = new ReferenceOrbits();
    this.quality = new Quality({ targetMs: 1000 / 60 });
    this.story = new Story(this);
    // reference orbits for every keyframe, off the main thread
    const jobs = this.path.keys.map((k) => this.refs.request(k.id, k.refRe, k.refIm, bitsForZoom(k.zoom + 2) + (k.periodic ? 0 : 384), k.periodic ? k.period + 1 : Math.min(k.iterations * 2, 400000)));
    // the Feigenbaum point: a bounded real reference for the needle chapter
    jobs.push(this.refs.request('feig', parseDecimal(FEIGENBAUM_REF, ANCHOR_BITS), 0n, bitsForZoom(9) + 128, 20000));
    this.refs.onProgress = () => this.onProgress(0.45 + this.refs.progress() * 0.4, 'reference orbits');
    const tick = setInterval(() => this.onProgress(0.45 + this.refs.progress() * 0.4, 'reference orbits'), 100);
    await Promise.all(jobs);
    clearInterval(tick);
    this.onProgress(0.88, 'compiling');
    await new Promise((res) => setTimeout(res, 0));
    const whole = this.path.keyById('whole');
    r.precompile(whole.cam, this.refs.texture(this.refs.get(whole.id)));
    const testCam = this.path.keyById('spiral').cam.clone(); testCam.zoom = 6.0; r.camForTest = testCam;
    this.ddOk = r.testDoubleFloat();
    if (!this.ddOk) console.warn('[deeper] double-float emulation unreliable on this GPU; using perturbation from zoom 10^4');
    this.exploreCam = Camera.fromHash(location.hash) || whole.cam.clone();
    this.audio = new Sonata();
    this.controls = new Controls(this.canvas, this._handlers());
    this.prevCam = null;
    this.onProgress(1, 'ready');
    this.onReady();
  }

  /** Called by the preloader's "enter" gesture. */
  enter({ sound = true } = {}) {
    if (this.entered) return;
    this.entered = true;
    if (sound) this.audio.start().then(() => this.audio.setMuted(false));
    else this.audio.muted = true;
    this.started = true;
    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  setScroll(P) { this.progressTarget = clamp01(P); if (!this.intro.done && P > 0.002) this.intro.skip = true; }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight; this.dpr = dpr;
    this.renderer.resize(this.w, this.h, dpr);
    this.renderer.invalidateHistory();
  }

  // ----------------------------------------------------------------- input
  _handlers() {
    return {
      onGesture: () => { if (this.entered && this.audio && !this.audio.started && !this.audio.muted) this.audio.start(); },
      onMove: (x, y) => { this._hover(x, y); },
      onDown: (x, y) => { this.downHit = this.text.hitTest(x, y); },
      onDrag: (dx, dy) => {
        if (this.downHit) return;
        if (this.section === 'explore') {
          this.flight?.kill(); this.flight = null;
          const k = 2 / this.h;
          this.exploreCam.panScreen(-dx * k, dy * k);
          this._hashDirty();
        }
      },
      onTap: (x, y, e) => {
        const hit = this.text.hitTest(x, y);
        if (hit) this._activate(hit, e);
        else if (this.section === 'story' && this.intro.done) this.story.onTap(x, y);
      },
      onDoubleTap: (x, y) => {
        if (this.section !== 'explore') return;
        const [nx, ny] = this._normPlane(x, y);
        const cam = this.exploreCam;
        const start = { z: cam.zoom }, target = Math.min(ZOOM_MAX, cam.zoom + 2.5);
        this.flight?.kill(); this.flight = null;
        gsap.to(start, { z: target, duration: 1.6, ease: 'power2.inOut', onUpdate: () => { this._exploreZoom(start.z - cam.zoom, nx, ny); } });
        this.audio.tick(1.2);
      },
      onWheel: (dy, x, y) => {
        if (this.section !== 'explore' || this.text.hitTest(x, y)) return false;
        // Wheel down = deeper, like the rest of the page. The page keeps scrolling
        // until its end; wheel up at the shallowest zoom scrolls back up.
        if (dy > 0 && this.progressTarget < 0.985) return false;
        if (dy < 0 && this.exploreCam.zoom <= ZOOM_MIN + 1e-6) return false;
        const [nx, ny] = this._normPlane(x, y);
        this.flight?.kill(); this.flight = null;
        this._exploreZoom(dy * 0.0012, nx, ny);
        return true;
      },
      onPinch: (ratio, x, y) => {
        if (this.section !== 'explore') return;
        const [nx, ny] = this._normPlane(x, y);
        this._exploreZoom(Math.log10(ratio), nx, ny);
      },
      onKey: (e) => {
        if (e.key === 'm' || e.key === 'M') { this.toggleSound(); return; }
        if (this.section !== 'explore') return;
        const cam = this.exploreCam; const step = 0.15;
        const map = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        if (map[e.key]) { cam.panScreen(...map[e.key]); e.preventDefault(); }
        else if (e.key === '+' || e.key === '=') this._exploreZoom(0.25, 0, 0);
        else if (e.key === '-' || e.key === '_') this._exploreZoom(-0.25, 0, 0);
        else if (e.key === 'r' || e.key === 'R') { cam.copy(this.path.keyById('whole').cam); }
        else return;
        this.flight?.kill(); this.flight = null; this._hashDirty();
      },
      onLeave: () => { this.hover = null; }
    };
  }
  _norm(x, y) { return [(x - this.w / 2) / (this.h / 2), (this.h / 2 - y) / (this.h / 2)]; }
  /** Pointer -> the point of the fractal plane under it (half-height units), through the 3D view. */
  _normPlane(x, y) { return this.view.toPlane(...this._norm(x, y)); }
  /** Normalized plane point -> pixels, through the 3D view. */
  _planeToPx(nx, ny) { const [sx, sy] = this.view.toScreen(nx, ny); return [this.w / 2 + sx * this.h / 2, this.h / 2 - sy * this.h / 2]; }

  /** Where the 3D camera wants to be this frame: tilt as a 2D vector (pitch along azimuth), plus relief. */
  _viewTarget(sec, P, story) {
    const DEG = Math.PI / 180, cur = this.controls.cursor;
    const mouse = !cur.touch && cur.inside ? [(cur.x - this.w / 2) / (this.w / 2), (this.h / 2 - cur.y) / (this.h / 2)] : [0, 0];
    let pitch = 0, az = 0, relief = 0.07, lean = 2.5 * DEG;
    if (!this.intro.done) { pitch = 0; relief = 0; lean = 0; }
    else if (this.reduced) { pitch = sec === 'story' && this.story.chapter <= 3 ? 0 : 7 * DEG; az = 0.8; lean = 0; }
    else if (sec === 'story') {
      const i = this.story.chapter, t = this.story.t;
      // flat for the plane drawing, the 1980 pixels and the atlas (the cursor is c); tilted for the rest
      pitch = [0, 10, 0, 0, 14, 12, 10, 9][i] * DEG * (1 - story.juliaMix) * (1 - story.cut);
      az = 0.9 + 1.4 * t + i * 0.8;
      if (i === 0 || i === 2) relief = 0;
    } else if (sec === 'descent') {
      const u = range(P, SECTIONS.descent);
      pitch = (15 + 6 * Math.sin(u * Math.PI * 6)) * DEG;
      az = u * Math.PI * 4 + this.time * 0.03;          // the camera orbits as you fall, and keeps drifting while you rest
    } else {
      // explore: the mouse leans the camera
      const r = Math.min(1, Math.hypot(mouse[0], mouse[1]));
      pitch = 12 * DEG * r; az = Math.atan2(mouse[1], mouse[0]) + Math.PI; lean = 0;
    }
    const v = [pitch * Math.cos(az) + lean * -mouse[0], pitch * Math.sin(az) + lean * -mouse[1]];
    return { v, relief };
  }
  _easeView(dt, target) {
    const k = this.reduced ? 1 : 1 - Math.exp(-dt * 3.5);
    this.viewVec[0] += (target.v[0] - this.viewVec[0]) * k; this.viewVec[1] += (target.v[1] - this.viewVec[1]) * k;
    this.viewRelief += (target.relief - this.viewRelief) * k;
    const pitch = Math.hypot(this.viewVec[0], this.viewVec[1]);
    this.view.set(pitch, pitch > 1e-6 ? Math.atan2(this.viewVec[1], this.viewVec[0]) : 0);
    this.view.relief = this.viewRelief;
  }
  _nativeCursor(hit) {
    if (!this.reduced && !this.controls.cursor.touch && this.intro.done) return 'none';   // the WebGL ring replaces it
    return hit ? 'pointer' : (this.section === 'explore' ? 'grab' : 'default');
  }
  /** Zoom the explore camera by dz about a screen point, within the supported depth range. */
  _exploreZoom(dz, nx, ny) {
    const cam = this.exploreCam;
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, cam.zoom + dz));
    dz = z - cam.zoom;
    if (Math.abs(dz) < 1e-9) return false;
    cam.zoomAbout(dz, nx, ny);
    this._hashDirty();
    return true;
  }
  _hover(x, y) {
    const hit = this.text.hitTest(x, y);
    if (hit !== this.hover) {
      this.hover = hit;
      this.canvas.style.cursor = this._nativeCursor(hit);
      if (hit?.landmark) this.flyTo(hit.landmark);
      if (hit && this.audio?.started) this.audio.click();
    }
  }
  _activate(hit) {
    const id = hit.id;
    if (id === 'ui-sound') this.toggleSound();
    else if (id === 'ui-skip') { this.intro.skip = true; }
    else if (id === 'ui-back') this.story.back();
    else if (id.startsWith('tl-')) this.scrollToProgress(SECTIONS.story[0] + this.story.startOf(hit.chapter) * (SECTIONS.story[1] - SECTIONS.story[0]));
    else if (id.startsWith('footer-')) {
      const link = SITE.footer.find((f) => 'footer-' + f.id === id);
      if (!link) return;
      if (link.id === 'about') window.scrollTo({ top: 0, behavior: this.reduced ? 'auto' : 'smooth' });
      else if (link.id === 'share') this.share();
      else if (link.id === 'landmarks') { this._lmIndex = ((this._lmIndex ?? 0) + 1) % this.path.keys.length; this.flyTo(this.path.keys[this._lmIndex].id); }
      else if (link.href?.startsWith('http')) window.open(link.href, '_blank', 'noopener');
      this.audio.tick(1.4);
    }
  }
  toggleSound() {
    if (!this.audio.started) { this.audio.muted = false; this.audio.start().then(() => this.audio.setMuted(false)); }
    else this.audio.toggle();
    this.onState({ muted: this.audio.muted });
  }
  share() {
    const url = location.origin + location.pathname + this.exploreCam.toHash();
    navigator.clipboard?.writeText(url).then(() => { this.flash = { text: 'link copied', t: this.time }; }).catch(() => { this.flash = { text: url, t: this.time }; });
  }
  _hashDirty() { this.hashTimer = this.time + 0.3; }
  /** Scroll the page so that the experience lands on progress P (timeline dots). */
  scrollToProgress(P) {
    const top = clamp01(P) * Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo({ top, behavior: this.reduced ? 'auto' : 'smooth' });
    this.audio.tick(1.1);
  }

  /** Animate the explore camera to a landmark (hover on footer links). */
  flyTo(id) {
    const key = this.path.keyById(id);
    if (!key || this.section !== 'explore') return;
    const from = this.exploreCam.clone(), to = key.cam;
    const st = { t: 0 };
    this.flight?.kill();
    this.flight = gsap.to(st, {
      t: 1, duration: 1.8, ease: 'power2.inOut', onUpdate: () => {
        const cam = this.exploreCam, t = st.t;
        const zoom = lerp(from.zoom, to.zoom, t);
        const s = Math.pow(10, -zoom), sa = from.scale, sb = to.scale;
        const f = Math.abs(sa - sb) < 1e-300 ? 1 - t : (s - sb) / (sa - sb);
        const [fx, fy] = from.centerBig();
        cam.anchorRe = to.anchorRe; cam.anchorIm = to.anchorIm;
        cam.offX = toDouble(fx - to.anchorRe, ANCHOR_BITS) * f; cam.offY = toDouble(fy - to.anchorIm, ANCHOR_BITS) * f;
        cam.zoom = zoom; cam.rotation = lerp(from.rotation, to.rotation, smooth(t));
        this._hashDirty();
      }
    });
    this.audio?.tick(0.9);
  }

  // ------------------------------------------------------------------ loop
  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.1, (now - this._last) / 1000); this._last = now;
    this.time += dt; this._dt = dt;
    try { this._frame(dt); } catch (e) { console.error(e); }
  }

  _frame(dt) {
    if (this.contextLost) return;
    const r = this.renderer, w = this.w, h = this.h, aspect = w / h;
    r.pollTimers();
    this.budget.frame(dt * 1000);
    // scroll smoothing
    const k = this.reduced ? 1 : 1 - Math.exp(-dt * 7);
    this.progress += (this.progressTarget - this.progress) * k;
    if (Math.abs(this.progressTarget - this.progress) < 1e-5) this.progress = this.progressTarget;
    const P = this.intro.done ? this.progress : 0;

    // intro timing
    const intro = this.intro;
    if (!intro.done) {
      intro.t += dt * (intro.skip ? 6 : 1);
      if (intro.t > 7.2) intro.done = true;
    }

    // ---- which section, and the camera for it
    let cam, alt = null, dissolve = 0, iterations = 300, ref = null, altRef = null, hue = 0, noise = 0, fade = 1, displace = 0, aberration = 1.2, bloom = 0.55;
    let split = -1, juliaMix = 0, lens = [0, 0, 0, 0], exposure = 1, pixelate = 0, posterize = 0;
    let story = null;
    const whole = this.path.keyById('whole');
    const sec = P < SECTIONS.descent[0] ? 'story' : P < SECTIONS.explore[0] ? 'descent' : 'explore';
    if (sec !== this.section) { this.section = sec; this.canvas.style.cursor = this._nativeCursor(this.hover); this.onState({ section: sec }); }
    const labels = {};

    if (sec === 'story') {
      story = this.story.frame(range(P, SECTIONS.story));
      cam = story.cam; iterations = story.iterations; ref = story.ref; hue = story.hue; fade = story.fade; exposure = story.exposure;
      lens = story.lens; juliaMix = story.juliaMix; pixelate = story.pixelate; posterize = story.posterize; aberration = story.aberration; bloom = story.bloom;
      displace = story.displace; noise = this.reduced ? 0 : story.cut * 0.5;
    } else if (sec === 'descent') {
      const u = range(P, SECTIONS.descent);
      const st = this.path.evaluate(u);
      cam = st.cam; alt = st.alt; dissolve = st.dissolve; iterations = st.iterations; ref = st.ref; altRef = st.altRef; hue = st.hue;
      Object.assign(labels, st.proximity);
      if (st.segment.type === 'cut' || st.segment.type === 'loop') { displace = Math.sin(dissolve * Math.PI) * 0.8; aberration = 1.2 + 6 * Math.sin(dissolve * Math.PI); }
      const tkey = st.target?.id;
      if (tkey !== this.lastTickKey) { if (this.lastTickKey) this.audio.tick(1 + (st.target.zoom || 0) * 0.01); this.lastTickKey = tkey; }
    } else {
      cam = this.exploreCam;
      iterations = Math.min(60000, Math.round(300 * Math.pow(1 + Math.max(0, cam.zoom), 1.35)));
      for (const key of this.path.keys) if (Math.abs(key.zoom - cam.zoom) < 1.5) iterations = Math.max(iterations, Math.round(key.iterations * 0.8));
      ref = this._exploreRef(cam, iterations);
      hue = cam.zoom * 0.021;
      if (this.time > this.hashTimer && this.hashTimer > 0) { history.replaceState(null, '', cam.toHash()); this.hashTimer = 0; }
    }
    void aspect;

    // ---- intro overrides
    if (!intro.done) {
      const t = intro.t;
      fade = smooth(range(t, [1.6, 3.4]));
      exposure = 1; pixelate = 0; posterize = 0; lens = [0, 0, 0, 0]; juliaMix = 0; bloom = 0.55;
      noise = this.reduced ? 0 : 1.6 * (1 - smooth(range(t, [2.2, 5.2])));
      const ramp = smooth(range(t, [2.0, 5.6]));
      iterations = Math.max(2, Math.round(Math.pow(whole.iterations, ramp)));
      exposure = lerp(0.6, 1, smooth(range(t, [3, 5.5])));
    }

    // ---- movement & quality
    // the 3D view (moving it costs nothing: the flat image is simply looked at from elsewhere)
    this._easeView(dt, this._viewTarget(sec, P, story || { juliaMix: 0, cut: 0 }));
    // the fractal image covers FRAME screen half-heights, so render it that much further out
    const rcam = cam.clone(); rcam.zoom -= Math.log10(FRAME);
    const ralt = alt ? alt.clone() : null; if (ralt) ralt.zoom -= Math.log10(FRAME);
    const altMoved = alt !== null && (!this.prevAlt || this._movedFrom(alt, this.prevAlt));
    if (alt) this.prevAlt = (this.prevAlt || new Camera()).copy(alt); else { this.prevAlt = null; this.altFull = false; }
    const moving = this._moved(rcam) || noise > 0 || altMoved;
    const q = this.quality.update(moving, iterations / 2000);
    this.fps = this.quality.fps;

    // ---- render fractal, within the GPU budget
    const refEntry = this._refEntry(ref, cam);
    const refTex = refEntry ? refEntry.texture : null;
    const refChanged = refTex !== this.lastRefTex; this.lastRefTex = refTex;
    const px = r.pw * r.ph * FRAME * FRAME, budget = this.budget, prog = this.prog;
    let maxIter = Math.max(2, Math.round(iterations * q.iterScale));
    let resScale = q.resScale, band = null, blend = q.blend, jitter = [0, 0], skip = false;
    if (moving || this.quality.stillFrames <= 2 || !r.historyValid) {
      // moving: whole frame at a resolution the budget allows (reprojection hides the rest)
      prog.sample = -1;
      resScale = Math.min(resScale, budget.resCap(px, maxIter));
    } else {
      // still: full iterations, full resolution, in bands of bounded GPU time; then
      // jittered samples accumulate into a supersampled image, then the GPU rests.
      maxIter = Math.max(2, Math.round(iterations));
      if (refChanged) prog.sample = -1;
      if (prog.sample < 0 || prog.band >= prog.N) { prog.sample++; prog.band = 0; prog.N = budget.bands(px, maxIter); prog.maxIter = maxIter; }
      if (prog.sample >= 24) skip = true;
      else {
        maxIter = prog.maxIter; resScale = 1;
        band = [1 - (prog.band + 1) / prog.N, 1 - prog.band / prog.N];
        jitter = prog.sample === 0 ? [0, 0] : [halton(prog.sample, 2) - 0.5, halton(prog.sample, 3) - 0.5];
        blend = 1 / (prog.sample + 1);
      }
    }
    this.refineState = { sample: prog.sample, band: prog.band, N: prog.N, skip };
    let sceneTex;
    if (skip) sceneTex = r.historyTexture();
    else {
      const prevMode = r.mode;
      r.renderFractal(rcam, { resScale, maxIter, jitter, ref: refEntry, hue, noise, time: this.time, ddOk: this.ddOk, band });
      budget.submit(px * resScale * resScale * (band ? band[1] - band[0] : 1) * maxIter);
      if (r.modeChanged && prevMode !== r.mode) { this.modeBlendUntil = this.time + 0.35; }
      if (!band && this.time < (this.modeBlendUntil || 0)) blend = Math.min(blend, 0.35);
      sceneTex = r.resolve(rcam, this.prevCam, blend, band);
      if (band) prog.band++;
    }
    this.prevCam = (this.prevCam || new Camera()).copy(rcam);
    if (alt && (moving || !this.altFull)) {
      const altKey = altRef || null;
      const altIter = Math.max(2, Math.round((altKey?.iterations || iterations) * (moving ? q.iterScale : 1)));
      const altScale = moving ? Math.min(Math.max(0.5, q.resScale), budget.resCap(px, altIter)) : 1;
      r.renderFractal(ralt, { alt: true, resScale: altScale, maxIter: altIter, ref: this._refEntry(altRef, alt), hue: 0, ddOk: this.ddOk });
      budget.submit(px * altScale * altScale * altIter);
      this.altFull = !moving;
    }

    // ---- Julia (story chapters: the hand drawing, the portal, the dive)
    if (story && story.juliaC) {
      this.juliaC = story.juliaC; this.juliaView = story.juliaView;
      if (lens[3] > 0 || juliaMix > 0) {
        const jScale = juliaMix >= 0.999 ? Math.max(0.6, q.resScale) : Math.max(0.5, q.resScale);
        r.renderJulia(story.juliaC, { ...story.juliaView, resScale: jScale, maxIter: story.juliaIter, hue, jitter, sketch: story.sketch, wipe: story.wipe });
      }
    }

    // ---- composite
    const grainBase = this.reduced ? 0.015 : 0.035;
    r.composite(sceneTex, {
      time: this.time, aberration, bloom, grain: pixelate > 0 ? 0 : grainBase, vignette: 0.42, dissolve, displace, split, juliaMix, lens, fade, exposure, pixelate, posterize,
      view: this.view, sky: pixelate > 0 || posterize > 0 ? 0 : 1, skyHue: cam.zoom * 0.04, scrim: sec === 'descent' ? 0.45 : 1
    });

    // ---- overlays & text
    this.overlay.begin(w, h);
    this._drawOverlays(sec, cam, intro);
    this._drawText(sec, cam, intro, iterations, labels, P);
    this.overlay.render(r.gl);
    this.text.render(r.gl, w, h, this.time);

    // ---- audio: the drone never changes pitch; depth only opens the filter a little
    this.audio.update(dt, clamp01(cam.zoom / 32));
  }

  _moved(cam) { return this._movedFrom(cam, this.prevCam); }
  _movedFrom(cam, p) {
    if (!p) return true;
    if (Math.abs(cam.zoom - p.zoom) > 1e-7 || Math.abs(cam.rotation - p.rotation) > 1e-7) return true;
    const [dx, dy] = cam.deltaFrom(p.anchorRe, p.anchorIm);
    const s = cam.scale;
    return Math.abs(dx - p.offX) > 1e-4 * s || Math.abs(dy - p.offY) > 1e-4 * s;
  }

  _refEntry(key, cam) {
    if (!key || cam.zoom < 3.5) return null;
    const e = this.refs.get(key.id);
    if (!e) return null;
    const [dx, dy] = cam.deltaFrom(e.anchorRe, e.anchorIm);
    if (Math.hypot(dx, dy) / cam.scale > 1e5) return null; // too far for float deltas
    return { texture: this.refs.texture(e), length: e.length, anchorRe: e.anchorRe, anchorIm: e.anchorIm, periodic: key.periodic || false, period: key.periodic ? key.period : 0 };
  }

  _exploreRef(cam, iterations) {
    if (cam.zoom < 3.5) return null;
    // a nearby landmark reference is best (exact nuclei / Misiurewicz points)
    let best = null, bestD = Infinity;
    for (const key of this.path.keys) {
      const e = this.refs.get(key.id); if (!e) continue;
      const [dx, dy] = cam.deltaFrom(e.anchorRe, e.anchorIm);
      const d = Math.hypot(dx, dy) / cam.scale;
      if (d < 4 && d < bestD && (key.periodic || e.length >= iterations * 0.5 || e.escaped)) { best = key; bestD = d; }
    }
    if (best) return best;
    // otherwise: a reference at the current centre, computed in the worker
    const ex = this.refs.get('explore');
    let need = !ex;
    if (ex) { const [dx, dy] = cam.deltaFrom(ex.anchorRe, ex.anchorIm); need = Math.hypot(dx, dy) / cam.scale > 1.5 || ex.maxIter < iterations * 0.7 || ex.bits < bitsForZoom(cam.zoom); }
    if (need && !this._explorePending) {
      const [re, im] = cam.centerBig();
      this._explorePending = true;
      this.refs.cache.delete('explore');
      this.refs.request('explore', re, im, bitsForZoom(cam.zoom + 2) + 128, Math.min(iterations * 2, 400000)).then(() => { this._explorePending = false; });
    }
    if (!ex) return null;
    return { id: 'explore', periodic: false };
  }

  // -------------------------------------------------------------- overlays
  _drawOverlays(sec, cam, intro) {
    const o = this.overlay, w = this.w, h = this.h;
    if (!intro.done) {
      const t = intro.t;
      if (t < 2.4) { const a = smooth(range(t, [0.2, 0.9])) * (1 - smooth(range(t, [1.9, 2.4]))); o.cross(w / 2, h / 2, 3 + 2 * Math.sin(t * 3), ...COLD, a); o.circle(w / 2, h / 2, 1.5, ...COLD, a); }
      return;
    }
    if (sec === 'story') this.story.drawOverlays();
    this._drawCursor(o);
  }

  /** A WebGL cursor: a ring that trails the pointer and opens on interactive text. */
  _drawCursor(o) {
    const cur = this.controls.cursor;
    if (this.reduced || cur.touch || !cur.inside || !this.intro.done) { this.ring = null; return; }
    const dt = Math.min(0.05, this._dt || 0.016);
    const r = this.ring || (this.ring = { x: cur.x, y: cur.y, rad: 9, open: 0 });
    const k = 1 - Math.exp(-dt * 16);
    r.x += (cur.x - r.x) * k; r.y += (cur.y - r.y) * k;
    const want = this.hover ? 1 : 0;
    r.open += (want - r.open) * (1 - Math.exp(-dt * 10));
    const press = this.controls.dragging ? 0.75 : 1;
    const rad = (9 + 9 * r.open) * press;
    const col = this.hover ? COLD : DIM;
    o.circle(r.x, r.y, rad, ...col, 0.55 + 0.35 * r.open, 36);
    o.circle(cur.x, cur.y, 1.4, ...INK, 0.9, 10);
    if (r.open > 0.5) { const g = rad + 4; o.seg(r.x - g, r.y, r.x - g + 3, r.y, ...COLD, 0.7); o.seg(r.x + g, r.y, r.x + g - 3, r.y, ...COLD, 0.7); }
  }

  // ------------------------------------------------------------------ text
  _drawText(sec, cam, intro, iterations, labels, P) {
    const T = this.text, w = this.w, h = this.h, t = this.time;
    const m = Math.max(20, Math.min(40, w * 0.03));
    const small = Math.max(10.5, Math.min(12.5, w / 110));
    const introT = intro.t, done = intro.done;
    const uiA = done ? 1 : smooth(range(introT, [5.8, 7]));
    const glitch = (id) => (this.hover?.id === id ? 0.9 : 0);

    // ---- intro
    const eqA = done ? 0 : smooth(range(introT, [0.9, 1.5])) * (1 - smooth(range(introT, [4.6, 5.4])));
    T.set('intro-eq', { text: SITE.equation, x: w / 2, y: h / 2 - 16, size: Math.min(44, w / 14), align: 'center', color: INK, alpha: eqA, scramble: 1 - smooth(range(introT, [1.0, 2.3])), glitch: 0.25 * (1 - smooth(range(introT, [2.2, 3]))) });
    const titleA = done ? 0 : smooth(range(introT, [4.9, 5.6])) * (1 - smooth(range(introT, [6.4, 7.1])));
    T.set('intro-title', { text: SITE.name, x: w / 2, y: h / 2 - 30, size: Math.min(72, w / 9), align: 'center', color: INK, alpha: titleA, tracking: 6, scramble: 1 - smooth(range(introT, [5.0, 5.9])) });
    T.set('intro-tag', { text: SITE.tagline, x: w / 2, y: h / 2 + 44, size: small + 2, align: 'center', color: DIM, alpha: titleA, tracking: 1.5 });
    T.set('ui-skip', { text: 'skip', x: w - m, y: h - m - 14, size: small, align: 'right', color: DIM, alpha: done ? 0 : smooth(range(introT, [1, 1.6])), hit: !done, glitch: glitch('ui-skip') });

    // ---- persistent chrome
    T.set('ui-logo', { text: SITE.name.toUpperCase(), x: m, y: m, size: small, color: INK, alpha: uiA, tracking: 3 });
    const kicker = sec === 'story' ? this.story.kicker() : SITE.sections[sec].kicker;
    T.set('ui-kicker', { text: kicker, x: m, y: m + small * 1.9, size: small, color: DIM, alpha: uiA * 0.9, tracking: 1.5, scramble: this._kickerScramble(kicker) });
    const muted = this.audio?.muted ?? true;
    T.set('ui-sound', { text: muted ? 'sound · off' : 'sound · on', x: w - m, y: m, size: small, align: 'right', color: muted ? DIM : COLD, alpha: uiA, hit: true, glitch: glitch('ui-sound'), tracking: 1 });

    // ---- HUD (bottom left)
    const [re, im] = cam.centerDecimal(Math.min(40, Math.max(6, Math.ceil(cam.zoom) + 4)));
    const hudA = uiA * (sec === 'story' ? 0.75 * (1 - (this.story.hudDim || 0)) : 1);
    const hudY = h - m - small * 1.45 * 4;
    T.set('hud-re', { text: `re ${re}`, x: m, y: hudY, size: small, color: DIM, alpha: hudA });
    T.set('hud-im', { text: `im ${im}`, x: m, y: hudY + small * 1.45, size: small, color: DIM, alpha: hudA });
    T.set('hud-zoom', { text: `zoom 10^${cam.zoom.toFixed(2)}   iter ${Math.round(iterations)}`, x: m, y: hudY + small * 1.45 * 2, size: small, color: DIM, alpha: hudA });
    const modeName = this.renderer.mode === MODE.FLOAT ? 'float32' : this.renderer.mode === MODE.DD ? 'double-float' : 'perturbation';
    T.set('hud-mode', { text: `${modeName}   ${Math.round(this.fps)} fps   ${(this.quality.resScale * 100) | 0}% res`, x: m, y: hudY + small * 1.45 * 3, size: small, color: DIM, alpha: hudA });

    // ---- story chapters (text, live numbers, timeline)
    this.story.drawText(sec, uiA);
    const scrollA = done && sec === 'story' && P < 0.01 ? 1 : 0;
    T.set('scroll-hint', { text: SITE.hints.scroll + ' ↓', x: w / 2, y: h - m - small, size: small, align: 'center', color: DIM, alpha: scrollA * (0.5 + 0.5 * Math.sin(t * 2)) });

    // ---- landmark labels
    let stack = 0;
    this.labelBorn = this.labelBorn || {};
    for (const key of this.path.keys) {
      const p = labels[key.id] || 0;
      const id = 'lm-' + key.id;
      if (p <= 0.01 || sec !== 'descent') { T.set(id, { alpha: 0 }); T.set(id + '-b', { alpha: 0 }); delete this.labelBorn[id]; continue; }
      if (this.labelBorn[id] == null) this.labelBorn[id] = this.time;
      const age = this.time - this.labelBorn[id];
      const a = smooth(p);
      const [dx, dy] = key.cam.deltaFrom(cam.anchorRe, cam.anchorIm);
      const [nx, ny] = cam.projectDelta(dx - cam.offX, dy - cam.offY);
      const [sx, sy] = this.view.toScreen(nx, ny);
      const ax = w / 2 + sx * h / 2, ay = h / 2 - sy * h / 2;
      const onScreen = Math.abs(sx) < 0.75 * (w / h) && Math.abs(sy) < 0.7;
      const lx = onScreen ? Math.min(w - 300, Math.max(m, ax + 28)) : w - m - Math.min(360, w * 0.45);
      const ly = (onScreen ? Math.min(h - 160, Math.max(m + 60, ay - 10)) : h * 0.5 - 40) + stack * 120;
      const digits = Math.min(22, Math.max(4, Math.ceil(key.zoom) + 3));
      const [kre, kim] = key.cam.centerDecimal(digits);
      const lines = `${key.name}\nc = ${kre} ${kim.startsWith('-') ? '−' : '+'} ${kim.replace('-', '')}i\nzoom 10^${key.zoom.toFixed(2)}   iterations ${Math.round(key.iterations)}`;
      T.set(id, { text: lines, x: lx, y: ly, size: small, color: INK, alpha: a, lineHeight: 1.5, scramble: 1 - smooth(age / 0.7) });
      T.set(id + '-b', { text: key.blurb || '', x: lx, y: ly + small * 1.5 * 3 + 6, size: small, color: DIM, alpha: a * 0.9, maxWidth: Math.min(340, w * 0.4), lineHeight: 1.5 });
      if (onScreen) { this.overlay.circle(ax, ay, 5, ...WARM, a * 0.9); this.overlay.seg(ax + 6, ay, lx - 8, ly + small * 0.7, ...COLD, a * 0.6); }
      stack++;
    }

    // ---- explore: footer links as WebGL UI
    const eA = sec === 'explore' ? smooth(range(P, [SECTIONS.explore[0], SECTIONS.explore[0] + 0.03])) : 0;
    T.set('explore-title', { text: SITE.sections.explore.title, x: w - m, y: m + small * 4, size: Math.min(26, w / 28), align: 'right', color: INK, alpha: eA });
    T.set('explore-body', { text: SITE.explore, x: w - m, y: m + small * 4 + Math.min(26, w / 28) * 1.6, size: small, align: 'right', color: DIM, alpha: eA * 0.9, maxWidth: Math.min(380, w * 0.4), lineHeight: 1.5 });
    T.set('explore-hint', { text: SITE.hints.explore, x: w / 2, y: h - m - small * 3.6, size: small, align: 'center', color: DIM, alpha: eA * 0.9 });
    const gap = Math.min(64, w / 9);
    const total = SITE.footer.reduce((s, f) => s + this.font.measure(f.label.toUpperCase(), small, 2), 0) + gap * (SITE.footer.length - 1);
    let fx = w / 2 - total / 2;
    for (const f of SITE.footer) {
      const id = 'footer-' + f.id;
      const label = f.label.toUpperCase();
      const hov = this.hover?.id === id;
      T.set(id, { text: label, x: fx, y: h - m - small, size: small, color: hov ? COLD : INK, alpha: eA, tracking: 2, hit: eA > 0.5, glitch: hov ? 0.8 : 0, landmark: f.landmark });
      fx += this.font.measure(label, small, 2) + gap;
    }
    if (this.flash && t - this.flash.t < 2.2) {
      T.set('flash', { text: this.flash.text, x: w / 2, y: h - m - small * 5.4, size: small, align: 'center', color: WARM, alpha: 1 - smooth(range(t - this.flash.t, [1.4, 2.2])) });
    } else T.set('flash', { alpha: 0 });
  }

  _kickerScramble(kicker) {
    if (kicker !== this._lastKicker) { this._lastKicker = kicker; this._kickerT = this.time; }
    return this.reduced ? 0 : 1 - smooth(range(this.time - this._kickerT, [0, 0.7]));
  }
}

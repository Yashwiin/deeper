// Meditative ambience, generated with the Web Audio API: a deep steady drone
// (fundamental, octave, fifth, soft detuned pairs) through a warm low-pass and a
// long convolution reverb. Movement is only slow gain swells of 20-40 s, nothing
// rhythmic. Pitch never changes. Zoom depth opens the filter a little and adds
// a faint shimmer. A singing-bowl strike marks a new chapter.
//
// To use an original recording instead, pass { file: '/ambience.ogg' }: the file
// loops through the same filter / reverb / master chain and the oscillators are
// not created. Starts only after a user gesture (AudioContext policy).
export class Drone {
  constructor({ file = null, level = 0.22, fundamental = 55 } = {}) {
    this.file = file; this.targetLevel = level; this.f0 = fundamental;
    this.ctx = null; this.started = false; this.muted = false;
    this.voices = []; this.depth = 0;
  }

  async start() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const t = ctx.currentTime;
    // master: fade in over 4 s
    this.master = ctx.createGain(); this.master.gain.setValueAtTime(0, t);
    this.master.connect(ctx.destination);
    // warm low-pass (depth opens it slightly), then dry + long reverb
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 760; this.lp.Q.value = 0.3;
    this.dry = ctx.createGain(); this.dry.gain.value = 0.55;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.75;
    this.reverb = ctx.createConvolver(); this.reverb.buffer = this._impulse(ctx, 7.0, 2.2);
    this.lp.connect(this.dry); this.dry.connect(this.master);
    this.lp.connect(this.reverb); this.reverb.connect(this.wet); this.wet.connect(this.master);
    // bowl strikes get their own gentle bus into the same reverb
    this.bowlBus = ctx.createGain(); this.bowlBus.gain.value = 0.5;
    this.bowlBus.connect(this.reverb); this.bowlBus.connect(this.dry);

    if (this.file) await this._startFile(ctx);
    else this._startOscillators(ctx);

    this.started = true;
    this.setMuted(this.muted, 4.0);
  }

  _startOscillators(ctx) {
    const f0 = this.f0;
    // [ratio, level, type, swell period (s), detune cents]
    const spec = [
      [0.5, 0.14, 'sine', 47, 0],                                        // sub-octave, felt more than heard
      [1, 0.50, 'sine', 31, 0], [1, 0.22, 'triangle', 37, 3, 'left'], [1, 0.22, 'triangle', 29, -3, 'right'],
      [2, 0.26, 'sine', 24, 0], [2, 0.12, 'sine', 41, 5],
      [3, 0.20, 'sine', 35, 0], [3, 0.08, 'sine', 27, -4],      // the fifth above the octave
      [4, 0.10, 'sine', 33, 2], [6, 0.05, 'sine', 39, 0],
      [8, 0.035, 'sine', 26, 0, 'shimmer'], [12, 0.02, 'sine', 30, 7, 'shimmer']
    ];
    const t = ctx.currentTime;
    for (const [ratio, level, type, period, cents, tag] of spec) {
      const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = f0 * ratio; osc.detune.value = cents;
      const g = ctx.createGain(); g.gain.value = level;
      // slow swell: an LFO on the gain, random phase so the swells never line up
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 1 / period;
      const lfoG = ctx.createGain(); lfoG.gain.value = level * 0.35;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      osc.connect(g);
      if ((tag === 'left' || tag === 'right') && ctx.createStereoPanner) {
        // the detuned pair drifts slowly across the stereo field, one voice against the other
        const pan = ctx.createStereoPanner(); const panLfo = ctx.createOscillator(); const panG = ctx.createGain();
        panLfo.frequency.value = 1 / (tag === 'left' ? 61 : 73); panG.gain.value = tag === 'left' ? 0.5 : -0.5;
        panLfo.connect(panG); panG.connect(pan.pan); panLfo.start(t);
        g.connect(pan); pan.connect(this.lp);
      } else g.connect(this.lp);
      osc.start(t + Math.random() * 0.01); lfo.start(t + Math.random() * period);
      this.voices.push({ osc, g, lfo, level, tag });
    }
    // a distant hum: dark noise, very quiet, swelling over a minute
    const nb = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate); const nd = nb.getChannelData(0);
    let b0 = 0, b1 = 0; for (let i = 0; i < nd.length; i++) { const wn = Math.random() * 2 - 1; b0 = 0.995 * b0 + wn * 0.02; b1 = 0.96 * b1 + wn * 0.1; nd[i] = (b0 + b1) * 0.5; }
    const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;
    const nlp = ctx.createBiquadFilter(); nlp.type = 'lowpass'; nlp.frequency.value = 240;
    const ng = ctx.createGain(); ng.gain.value = 0.035;
    const nlfo = ctx.createOscillator(); nlfo.frequency.value = 1 / 64; const nlg = ctx.createGain(); nlg.gain.value = 0.018; nlfo.connect(nlg); nlg.connect(ng.gain); nlfo.start(t);
    noise.connect(nlp); nlp.connect(ng); ng.connect(this.lp); noise.start(t);
    // very slow drift of the filter itself (a 50 s breath)
    this.breath = ctx.createOscillator(); this.breath.frequency.value = 1 / 50;
    this.breathG = ctx.createGain(); this.breathG.gain.value = 90;
    this.breath.connect(this.breathG); this.breathG.connect(this.lp.frequency); this.breath.start();
  }

  async _startFile(ctx) {
    const res = await fetch(this.file); const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(this.lp); src.start();
    this.source = src;
  }

  /** Exponentially decaying noise, low-passed by a one-pole, as a reverb impulse. */
  _impulse(ctx, seconds, decay) {
    const rate = ctx.sampleRate, n = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, n, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) {
        const env = Math.pow(1 - i / n, decay);
        lp += (Math.random() * 2 - 1 - lp) * 0.08;            // dark tail
        d[i] = lp * env * (i < 200 ? i / 200 : 1);
      }
    }
    return buf;
  }

  setMuted(m, fade = 0.6) {
    this.muted = m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(m ? 0 : this.targetLevel, t + fade);
    if (!m && this.ctx.state === 'suspended') this.ctx.resume();
  }
  toggle() { this.setMuted(!this.muted); return this.muted; }

  /** depth in [0, 1]: opens the filter slightly and lets the shimmer in. Nothing else moves. */
  update(dt, depth = 0) {
    if (!this.started) return;
    this.depth += (depth - this.depth) * Math.min(1, dt * 0.5);
    const t = this.ctx.currentTime;
    this.lp.frequency.setTargetAtTime(760 + 420 * this.depth, t, 2.0);
    for (const v of this.voices) if (v.tag === 'shimmer') v.g.gain.setTargetAtTime(v.level * (0.15 + 0.85 * this.depth), t, 3.0);
  }

  /** One soft singing-bowl strike: a few inharmonic partials with a long decay. */
  bowl(pitch = 1, strength = 1) {
    if (!this.started || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime, base = 261.6 * pitch;
    const partials = [[1, 1.0, 6.5], [2.71, 0.45, 4.5], [5.41, 0.18, 3.0], [8.93, 0.06, 2.0]];
    for (const [ratio, amp, dur] of partials) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = base * ratio;
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = base * ratio * 1.003;   // slow beating
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.11 * amp * strength, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * strength);
      o.connect(g); o2.connect(g); g.connect(this.bowlBus);
      o.start(t); o2.start(t); o.stop(t + dur * strength + 0.1); o2.stop(t + dur * strength + 0.1);
    }
  }
  /** Landmark arrival: a smaller, shorter bowl. */
  tick(pitch = 1) { this.bowl(pitch * 1.5, 0.45); }
  /** Hover: nearly silent tap. */
  click() { this.bowl(2.4, 0.12); }
}

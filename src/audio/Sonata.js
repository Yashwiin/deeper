// An original slow, dark organ piece in the spirit of a space-film score: a sustained
// pedal note, low church-organ chords that change every twenty seconds over a 160-second
// cycle, a slow four-note figure that ticks only while a chord settles, and a sparse
// singing line in the tenor register. All of it
// is generated with the Web Audio API from periodic waves (no samples, no files) and
// scheduled from a lookahead clock, so it loops seamlessly for as long as the page is open.
// The composition is written for this site; nothing is quoted from any existing work.
//
// It shares the Drone's chain (warm low-pass, long convolution reverb, 4 s fade-in,
// mute, singing-bowl strikes for chapters). Pitch never follows scroll speed: zoom depth
// only opens the filter a little and lets the ostinato come forward.
import { Drone } from './Drone.js';

const A1 = 55;
const semi = (n) => A1 * Math.pow(2, n / 12);                  // n semitones above A1
// pitch names as semitones above A1
const N = { A1: 0, D2: 5, F2: 8, E2: 7, A2: 12, B2: 14, C3: 15, D3: 17, E3: 19, F3: 20, G3: 22, A3: 24, B3: 26, C4: 27, D4: 29, E4: 31, F4: 32, G4: 34, A4: 36, B4: 38, C5: 39, D5: 41, E5: 43, F5: 44, G5: 46, A5: 48, B5: 50, C6: 51, D6: 53, E6: 55 };

// eight chords of four bars each (bar = 5 s at 48 bpm), low on the keyboard, all over the A pedal
const CHORDS = [
  { pad: ['A2', 'E3', 'A3', 'C4'], arp: ['A3', 'E4', 'A4', 'E4'] },     // Am, open fifths
  { pad: ['F2', 'C3', 'A3', 'E4'], arp: ['A3', 'C4', 'F4', 'C4'] },     // Fmaj7
  { pad: ['E2', 'B2', 'G3', 'D4'], arp: ['G3', 'B3', 'E4', 'B3'] },     // Em7
  { pad: ['D2', 'A2', 'F3', 'C4'], arp: ['A3', 'D4', 'F4', 'D4'] },     // Dm7
  { pad: ['A2', 'E3', 'B3', 'C4'], arp: ['E4', 'B3', 'A3', 'E4'] },     // Am add9, closer
  { pad: ['F2', 'C3', 'E3', 'A3'], arp: ['C4', 'F4', 'E4', 'C4'] },     // Fmaj7, inverted
  { pad: ['C3', 'G3', 'B3', 'E4'], arp: ['G3', 'C4', 'E4', 'B3'] },     // Cmaj7
  { pad: ['A2', 'E3', 'G3', 'B3'], arp: ['E4', 'A3', 'G3', 'E4'] }      // Am7 add9, unresolved, back to the start
];
// the singing line: one long low note per chord, descending, silent every third chord
const LINE = ['E4', 'D4', null, 'C4', 'B3', null, 'A3', 'G3'];
const BAR = 5, CHORD_BARS = 4, CYCLE = CHORDS.length * CHORD_BARS * BAR;   // 160 s

export class Sonata extends Drone {
  constructor(opts = {}) { super({ level: 0.21, ...opts }); this.scheduled = -1; }

  _startOscillators(ctx) {
    const t = ctx.currentTime;
    // the filter is brighter than the drone's: the organ needs its upper partials
    this.lp.frequency.value = 900; this.lp.Q.value = 0.2;
    this.dry.gain.value = 0.42; this.wet.gain.value = 0.95;
    // timbres
    const mk = (amps) => ctx.createPeriodicWave(new Float32Array(amps.length).fill(0), new Float32Array(amps), { disableNormalization: false });
    this.wave = {
      organ: mk([0, 1, 0.42, 0.2, 0.14, 0.04, 0.05]),
      pad: mk([0, 1, 0.3, 0.08, 0.05, 0.01]),
      flute: mk([0, 1, 0.18, 0.03])
    };
    // the pedal: the drone's bones, always on
    this.pedal = [];
    for (const [n, type, level] of [[-12, 'sine', 0.2], [0, 'sine', 0.24], [0, 'triangle', 0.04], [7, 'sine', 0.05], [12, 'sine', 0.04]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = semi(n);
      const g = ctx.createGain(); g.gain.value = level;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 1 / (29 + Math.random() * 12); const lg = ctx.createGain(); lg.gain.value = level * 0.3;
      lfo.connect(lg); lg.connect(g.gain); lfo.start(t);
      o.connect(g); g.connect(this.lp); o.start(t);
      this.pedal.push(g);
    }
    // buses: pads centre, ostinato slightly right, line slightly left
    this.bus = {};
    for (const [name, gain, pan] of [['pad', 1.0, 0], ['arp', 0.4, 0.2], ['line', 0.7, -0.2]]) {
      const g = ctx.createGain(); g.gain.value = gain;
      if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.lp); }
      else g.connect(this.lp);
      this.bus[name] = g;
    }
    this.t0 = t + 0.5;
    this._tick = () => this._schedule();
    this._timer = setInterval(this._tick, 200);
    this._schedule();
  }

  /** One organ note: two slightly detuned oscillators on a periodic wave, with an envelope. */
  _note(semis, at, dur, { wave, gain, attack, release, bus, detune = 4 }) {
    const ctx = this.ctx, f = semi(semis);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + attack);
    g.gain.setValueAtTime(gain, at + Math.max(attack, dur - release * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur + release);
    for (const cents of [-detune, detune]) {
      const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = f; o.detune.value = cents;
      o.connect(g); o.start(at); o.stop(at + dur + release + 0.05);
    }
    g.connect(bus);
  }

  /** Lookahead scheduler: every event is a pure function of musical time, so the piece loops exactly. */
  _schedule() {
    const ctx = this.ctx; if (!ctx) return;
    const horizon = ctx.currentTime + 1.6;
    // schedule in beat steps (quarter notes, 1.25 s at 48 bpm)
    const step = 1.25;
    let k = this.scheduled + 1;
    for (; this.t0 + k * step < horizon; k++) {
      const at = this.t0 + k * step, pos = (k * step) % CYCLE;
      const chordIdx = Math.floor(pos / (CHORD_BARS * BAR)), chord = CHORDS[chordIdx];
      const inChord = pos - chordIdx * CHORD_BARS * BAR;
      const beat = Math.round(pos / step);
      if (inChord === 0) {
        // the pad: four low notes, a very slow breath, held four bars with a long overlap into the next chord
        chord.pad.forEach((p, i) => this._note(N[p], at + i * 0.06, CHORD_BARS * BAR, { wave: this.wave.pad, gain: 0.05, attack: 4.0, release: 5.0, bus: this.bus.pad, detune: 3 }));
        // the line: one long note, late in the chord, silent every third chord
        const l = LINE[chordIdx];
        if (l) this._note(N[l], at + 4.0, 10.0, { wave: this.wave.flute, gain: 0.045, attack: 3.0, release: 4.0, bus: this.bus.line, detune: 2 });
      }
      // the figure: a slow four-note tick in quarters, only in the first two bars of each chord,
      // and only on three beats of each bar, so most of the time the chord simply holds
      const bar = Math.floor(inChord / BAR), inBar = beat % 4;
      if (bar < 2 && inBar < 3) {
        const p = chord.arp[(bar * 3 + inBar) % 4];
        const accent = inBar === 0 ? 1 : 0.75;
        this._note(N[p], at, 0.9, { wave: this.wave.organ, gain: 0.028 * accent * this._arpLevel(), attack: 0.08, release: 1.8, bus: this.bus.arp, detune: 4 });
      }
    }
    this.scheduled = k - 1;
  }
  _arpLevel() { return 0.6 + 0.5 * this.depth; }

  /** depth in [0, 1]: opens the filter and brings the ostinato forward. Pitch never changes. */
  update(dt, depth = 0) {
    if (!this.started || !this.lp) return;
    this.depth += (depth - this.depth) * Math.min(1, dt * 0.5);
    const t = this.ctx.currentTime;
    this.lp.frequency.setTargetAtTime(900 + 500 * this.depth, t, 2.0);
  }

  stop() { if (this._timer) clearInterval(this._timer); }
}

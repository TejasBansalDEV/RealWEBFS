/** All sound is made on the fly: engines, wind, motors, tyres, warnings. No audio files. */
import { clamp, lerp, smooth } from '../geo';
import type { Aircraft } from '../sim/flight';

export class Sound {
  private c: AudioContext | null = null; private out!: GainNode; private noise!: AudioBuffer; muted = false; talk = true;
  private roar!: Loop; private hiss!: Loop; private wind!: Loop; private roll!: Loop; private rain!: Loop; private whine: OscillatorNode[] = []; private whineG!: GainNode; private prop: OscillatorNode[] = []; private propG!: GainNode; private propF!: BiquadFilterNode; private motor!: OscillatorNode; private motorG!: GainNode; private horn!: GainNode;
  private lg = -1; private lf = -1; private said = 0; private beep = 0;
  /** Browsers only allow sound after a click, so call this from one */
  start() {
    if (this.c) { void this.c.resume(); return; }
    try { this.c = new AudioContext(); } catch { return; } const c = this.c;
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.55; const lim = c.createDynamicsCompressor(); this.out.connect(lim).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.97 + w * 0.03; d[i] = w * 0.5 + b * 3; }
    this.roar = this.loop('lowpass', 300, 0.6); this.hiss = this.loop('bandpass', 1800, 0.5); this.wind = this.loop('bandpass', 700, 0.4); this.roll = this.loop('lowpass', 90, 1.2); this.rain = this.loop('highpass', 2600, 0.3);
    const osc = (t: OscillatorType, to: AudioNode, k = 1) => { const o = c.createOscillator(), g = c.createGain(); o.type = t; g.gain.value = k; o.connect(g).connect(to); o.start(); return o; }, gain = (to: AudioNode = this.out) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; };
    this.whineG = gain(); this.whine = [osc('triangle', this.whineG, 0.5), osc('sine', this.whineG, 0.4), osc('sawtooth', this.whineG, 0.08)];
    this.propF = c.createBiquadFilter(); this.propF.type = 'lowpass'; this.propG = gain(); this.propF.connect(this.propG); this.prop = [osc('sawtooth', this.propF, 0.6), osc('square', this.propF, 0.35), osc('sawtooth', this.propF, 0.35)];
    this.motorG = gain(); this.motor = osc('sawtooth', this.motorG, 0.5); this.horn = gain(); osc('square', this.horn, 0.5).frequency.value = 415; osc('square', this.horn, 0.3).frequency.value = 622;
  }
  private loop(type: BiquadFilterType, f: number, q: number): Loop { const c = this.c!, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(this.out); s.start(0, Math.random() * 2); return { b, g }; }
  private set(p: AudioParam, v: number, k = 0.08) { p.setTargetAtTime(v, this.c!.currentTime, k); }
  mute(m: boolean) { this.muted = m; if (this.c) this.set(this.out.gain, m ? 0 : 0.55); if (m) try { speechSynthesis.cancel(); } catch { /* no speech here */ } }
  quiet() { if (!this.c) return; for (const l of [this.roar, this.hiss, this.wind, this.roll, this.rain]) this.set(l.g.gain, 0, 0.2); for (const g of [this.whineG, this.propG, this.motorG, this.horn]) this.set(g.gain, 0, 0.1); this.lg = this.lf = -1; }
  update(ac: Aircraft, inside: boolean, dt: number, rain: number, far = 1) {
    if (!this.c || this.muted) return; const s = ac.spec, n = ac.n[0], x = clamp((n - 0.2) / 0.8, 0, 1), V = ac.ias, on = ac.crashed ? 0 : 1, k = (inside ? 0.5 : 1) * far;
    if (s.prop) {
      const f = s.id === 'dash8' ? 62 + x * 52 : s.id === 'spitfire' ? 38 + x * 78 : 34 + x * 56; this.prop.forEach((o, i) => this.set(o.frequency, f * [1, 0.5, 2.01][i])); this.set(this.propF.frequency, (260 + x * 900) * (inside ? 0.6 : 1)); this.set(this.propG.gain, on * k * (0.07 + x * 0.17)); this.set(this.whineG.gain, on * k * (s.id === 'dash8' ? 0.03 : 0)); this.whine.forEach((o, i) => this.set(o.frequency, (1500 + n * 900) * [1, 1.5, 0.5][i])); this.set(this.roar.g.gain, on * k * x * 0.1);
    } else {
      this.set(this.propG.gain, 0); const f = s.kind === 'fighter' ? 900 + n * 2600 : 420 + n * 2100; this.whine.forEach((o, i) => this.set(o.frequency, f * [1, 1.498, 0.25][i])); this.set(this.whineG.gain, on * k * (0.018 + n * 0.028) * (1 - x * 0.35));
      this.set(this.roar.b.frequency, 130 + x * 520 + ac.burner * 260); this.set(this.roar.g.gain, on * k * (0.05 + x * 0.42 + ac.burner * 0.5 + ac.reverser * x * 0.4)); this.set(this.hiss.g.gain, on * k * (0.015 + x * 0.07 + ac.burner * 0.12)); this.set(this.hiss.b.frequency, 1100 + x * 1700);
    }
    const drag = 1 + ac.gear * (s.retract ? 0.7 : 0) + ac.flap * 0.6 + ac.spoiler * 0.9; this.set(this.wind.g.gain, smooth(12, s.vmo, V) * 0.2 * drag * (inside ? 1.25 : 0.8)); this.set(this.wind.b.frequency, 420 + V * 4.2);
    this.set(this.roll.g.gain, ac.anyWheel ? smooth(1, 60, ac.speed) * 0.7 : 0); this.set(this.roll.b.frequency, 60 + ac.speed * 1.4); this.set(this.rain.g.gain, rain * (inside ? 0.12 : 0.05));
    const mg = s.retract && this.lg >= 0 && Math.abs(ac.gear - this.lg) > 1e-5, mf = this.lf >= 0 && Math.abs(ac.flap - this.lf) > 1e-5; if (this.lg >= 0 && s.retract && !mg && this.moving) this.thud(0.5, 90); this.moving = mg; this.lg = ac.gear; this.lf = ac.flap;
    this.set(this.motorG.gain, (mg ? 0.035 : mf ? 0.022 : 0) * (inside ? 1.5 : 0.8), 0.04); this.set(this.motor.frequency, mg ? 118 : 262); const stall = ac.saving || ac.stalled && !ac.onGround && !ac.crashed; this.set(this.horn.gain, stall && (ac.time * 5 | 0) % 2 ? 0.035 : 0, 0.01);
    // height call-outs on the way down
    const ft = ac.agl * 3.28; if (!ac.anyWheel && ac.vs < -0.6 && s.kind !== 'light') for (const h of [500, 100, 50, 40, 30, 20, 10]) if (ft < h && this.said > h) this.say(String(h)); this.said = ft;
    this.beep -= dt; if (this.beep < 0 && ac.overspeed && !ac.crashed) { this.beep = 0.35; this.tone(1250, 0.08, 0.05); }
  }
  private moving = false;
  say(t: string, rate = 1.15) { if (this.muted || !this.talk || !this.c) return; try { const u = new SpeechSynthesisUtterance(t); u.rate = rate; u.pitch = 0.75; u.volume = 0.7; speechSynthesis.speak(u); } catch { /* no speech here */ } }
  private burst(type: BiquadFilterType, f: number, q: number, v: number, len: number, to = f) { const c = this.c; if (!c || this.muted) return; const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = this.noise; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(b).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + len); }
  tone(f: number, len: number, v: number, type: OscillatorType = 'sine') { const c = this.c; if (!c || this.muted) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(this.out); o.start(t); o.stop(t + len); }
  thud(v: number, f = 70) { this.burst('lowpass', f * 3, 1, v, 0.28, f); this.tone(f, 0.22, v * 0.6); }
  tyres(hard: number) { this.burst('bandpass', 2100, 5, lerp(0.35, 0.9, hard), 0.34, 1300); this.thud(lerp(0.35, 1.2, hard)); }
  /** near: 1 for our own crash, less for one further off */
  boom(near = 1) { if (near < 0.02) return; this.burst('lowpass', 900, 0.7, 2.2 * near, 2.4, 60); this.thud(1.6 * near, 45); }
  click() { this.tone(900, 0.04, 0.05, 'triangle'); } chime() { this.tone(660, 0.5, 0.09); setTimeout(() => this.tone(523, 0.7, 0.09), 260); }
}
interface Loop { b: BiquadFilterNode; g: GainNode }

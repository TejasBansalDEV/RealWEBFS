/** Keyboard, mouse, gamepad and on-screen controls, blended into one yoke. */
import { clamp } from '../geo';

export const KEYS: [string, string][] = [
  ['↓ ↑', 'Pull the nose up, push it down'], ['← →', 'Bank left and right'], ['W S', 'More and less power'], ['A D', 'Rudder, and steering on the ground'], ['G', 'Landing gear up or down'], ['F V', 'Flaps down a step, up a step'],
  ['B', 'Wheel brakes (hold)'], ['X', 'Air brakes'], ['R', 'Reverse thrust after landing'], ['P', 'Autopilot on or off'], ['T', 'Speed up time'], ['C', 'Change camera'], ['L', 'Landing gates on or off'], ['M', 'World map'], ['K', 'Fly with the mouse'], ['U', 'Sound on or off'], ['H', 'Show these keys'], ['Esc', 'Pause'],
];
const GAME = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']);
export class Input {
  pitch = 0; roll = 0; yaw = 0; brake = 0; lift = 0; // lift: throttle movement asked for, per second
  mouse = false; invert = false; touch: { roll: number; pitch: number } | null = null; pad = false;
  private down = new Set<string>(); private mx = 0; private my = 0; private pb = 0; private kp = 0; private kr = 0; private ky = 0;
  onKey: (k: string) => void = () => {}; active = false;
  constructor() {
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; const el = e.target as HTMLElement; if (e.code !== 'Escape' && el.matches?.('input[type=search],input[type=text]')) return;
      if (this.active && GAME.has(e.code)) e.preventDefault(); if (e.repeat) return; this.down.add(e.code); this.onKey(e.code);
    });
    addEventListener('keyup', e => this.down.delete(e.code)); addEventListener('blur', () => this.down.clear());
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { const s = Math.min(innerWidth, innerHeight) * 0.42; this.mx = clamp((e.clientX - innerWidth / 2) / s, -1, 1); this.my = clamp((e.clientY - innerHeight * 0.46) / s, -1, 1); } });
  }
  clear() { this.down.clear(); this.touch = null; this.kp = this.kr = this.ky = 0; }
  /** True when the pilot is moving the yoke, which takes over from the autopilot */
  get hands() { return Math.abs(this.kp) > 0.3 || Math.abs(this.kr) > 0.3 || !!this.touch && Math.hypot(this.touch.roll, this.touch.pitch) > 0.15 || this.pad; }
  update(dt: number) {
    const d = this.down, k = (a: string) => d.has(a) ? 1 : 0, go = (v: number, t: number) => { const r = t === 0 || t * v < 0 ? 5.5 : 2.6; return v + clamp(t - v, -r * dt, r * dt); };
    this.kp = go(this.kp, (k('ArrowDown') - k('ArrowUp')) * (this.invert ? -1 : 1)); this.kr = go(this.kr, k('ArrowRight') - k('ArrowLeft')); this.ky = go(this.ky, k('KeyD') - k('KeyA'));
    let p = this.kp, r = this.kr, y = this.ky, lift = k('KeyW') - k('KeyS'), brake = k('KeyB') || k('Space');
    if (this.mouse) { const e = (v: number) => Math.abs(v) < 0.06 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.06) / 0.94) ** 1.5; r += e(this.mx); p += e(this.my); }
    if (this.touch) { r += this.touch.roll; p += this.touch.pitch; }
    this.pad = false; const g = navigator.getGamepads?.().find(q => q && q.connected && q.axes.length >= 2);
    if (g) {
      const e = (v = 0) => Math.abs(v) < 0.12 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.12) / 0.88) ** 1.6, a = e(g.axes[0]), b = e(g.axes[1]); this.pad = Math.hypot(a, b) > 0.35; r += a; p += b * (this.invert ? -1 : 1);
      if (g.mapping === 'standard') { y += e(g.axes[2]); lift += (g.buttons[7]?.value ?? 0) - (g.buttons[6]?.value ?? 0); if (g.buttons[1]?.pressed) brake = 1;
        const map: Record<number, string> = { 0: 'KeyG', 2: 'KeyX', 3: 'KeyC', 4: 'KeyV', 5: 'KeyF', 9: 'Escape', 8: 'KeyM', 12: 'KeyP', 15: 'KeyT', 13: 'KeyR' }; let bits = 0; for (const i in map) if (g.buttons[i]?.pressed) bits |= 1 << +i; for (const i in map) if (bits & ~this.pb & (1 << +i)) this.onKey(map[i]); this.pb = bits; }
    }
    this.pitch = clamp(p, -1, 1); this.roll = clamp(r, -1, 1); this.yaw = clamp(y, -1, 1); this.lift = clamp(lift, -1, 1); this.brake = brake;
  }
}

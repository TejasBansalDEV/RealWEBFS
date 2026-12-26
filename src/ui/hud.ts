/** Instruments drawn over the flight view, and levers that can be dragged. */
import { clamp, offset, latOf, lonOf, local, smooth, wrap, type Frame } from '../geo';
import type { Aircraft } from '../sim/flight';
import type { WorldData, Airport } from '../world/data';
import type { Approach } from '../sim/autopilot';
import { LOOK } from '../world/terrain';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const KT = 0.5144, MONO = '"B612 Mono", ui-monospace, monospace';
/** Phones, either way up, get the compact layout */
export const narrow = () => innerWidth <= 860 || innerHeight <= 500;
class Pad { // a small canvas that stays sharp
  g: CanvasRenderingContext2D; w = 0; h = 0; constructor(public el: HTMLCanvasElement) { this.g = el.getContext('2d')!; }
  begin(w: number, h: number) { const r = Math.min(2, devicePixelRatio || 1), W = Math.round(w * r), H = Math.round(h * r); if (this.el.width !== W || this.el.height !== H) { this.el.width = W; this.el.height = H; } this.w = w; this.h = h; this.g.setTransform(r, 0, 0, r, 0, 0); this.g.clearRect(0, 0, w, h); return this.g; }
}
export class Hud {
  private spd = new Pad($<HTMLCanvasElement>('spd')); private alt = new Pad($<HTMLCanvasElement>('alt')); private hdg = new Pad($<HTMLCanvasElement>('hdg')); private mini = new Pad($<HTMLCanvasElement>('mini'));
  private relief = document.createElement('canvas'); private rAt: Frame['u'] = [9, 9, 9]; private rRange = 0; private slow = 0; private kind = ''; private yk = [0, 0]; private toastT = 0;
  constructor(private d: WorldData) { this.relief.width = this.relief.height = 58; }

  /** Lets levers and the yoke be dragged */
  bind(act: { throttle(v: number): void; flap(i: number): void; gear(): void; yoke(v: { roll: number; pitch: number } | null): void; key(k: string, down: boolean): void }, steps: () => number, levers: () => { throttle: number }) {
    const drag = (id: string, move: (f: number, e: PointerEvent) => void, tap?: () => void) => { const el = $(id); let on = false, y0 = 0, moved = false; const f = (e: PointerEvent) => { const b = el.querySelector('.slot')!.getBoundingClientRect(); return clamp((e.clientY - b.top) / b.height, 0, 1); }; el.addEventListener('pointerdown', e => { on = true; moved = false; y0 = e.clientY; el.setPointerCapture(e.pointerId); e.preventDefault(); if (!tap) move(f(e), e); }); el.addEventListener('pointermove', e => { if (!on) return; if (Math.abs(e.clientY - y0) > 6) moved = true; if (moved || !tap) move(f(e), e); }); const end = () => { if (on && tap && !moved) tap(); on = false; }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', () => on = false); };
    drag('thr', f => act.throttle(1 - f)); drag('flp', f => act.flap(Math.round(f * (steps() - 1)))); let g = false; drag('ger', (f) => { const want = f > 0.5; if (want !== g) { g = want; act.gear(); } }, () => act.gear()); $('ger').addEventListener('pointerdown', () => { g = $('ger').getAttribute('aria-checked') === 'true'; });
    $('thr').addEventListener('wheel', e => { act.throttle(clamp(levers().throttle - Math.sign(e.deltaY) * 0.05, 0, 1)); }, { passive: true });
    const y = $('yoke'); let on = false; const send = (e: PointerEvent) => { const b = y.getBoundingClientRect(); act.yoke({ roll: clamp((e.clientX - b.left - b.width / 2) / (b.width * 0.42), -1, 1), pitch: clamp((e.clientY - b.top - b.height / 2) / (b.height * 0.42), -1, 1) }); };
    y.addEventListener('pointerdown', e => { on = true; y.setPointerCapture(e.pointerId); send(e); e.preventDefault(); }); y.addEventListener('pointermove', e => { if (on) send(e); }); const up = () => { on = false; act.yoke(null); }; y.addEventListener('pointerup', up); y.addEventListener('pointercancel', up);
    for (const b of document.querySelectorAll<HTMLButtonElement>('#hud [data-k]')) { b.addEventListener('pointerdown', () => act.key(b.dataset.k!, true)); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(n, () => act.key(b.dataset.k!, false)); b.addEventListener('keydown', e => { if (e.key === 'Enter') { act.key(b.dataset.k!, true); act.key(b.dataset.k!, false); } }); }
  }
  toast(big: string, small = '', secs = 3.6) { const t = $('toast'); t.textContent = ''; const b = document.createElement('b'); b.textContent = big; t.append(b, small); t.classList.add('on'); clearTimeout(this.toastT); this.toastT = window.setTimeout(() => t.classList.remove('on'), secs * 1000); }
  /** Text with [K] shown as a key cap */
  coach(text: string) { const c = $('coach'); if (c.dataset.t === text) return; c.dataset.t = text; c.textContent = ''; for (const p of text.split(/(\[[^\]]+\])/)) if (p.startsWith('[')) { const k = document.createElement('kbd'); k.textContent = p.slice(1, -1); c.append(k); } else c.append(p); }
  warn(text: string, soft = false) { const w = $('warn'); if (w.textContent !== text) w.textContent = text; w.classList.toggle('soft', soft); }

  update(ac: Aircraft, dt: number, o: { seat: boolean; target: Approach | null; from: Airport; left: number; total: number; secs: number; ap: boolean; warp: number; cam: string; braking: boolean; night: number; dots: { u: Frame['u']; colour: string }[]; ring: Frame['u'][] }) {
    const small = narrow(); this.tapes(ac, small, o); this.yoke(ac, dt);
    this.slow -= dt; if (this.slow > 0) return; this.slow = 0.1; const s = ac.spec, c = ac.c; $('yoke').style.opacity = o.seat && !small ? '0' : '1';
    const set = (id: string, f: number) => { ($(id).querySelector('.knob') as HTMLElement).style.top = `calc(26px + (100% - 64px) * ${f.toFixed(3)})`; };
    set('thr', 1 - c.throttle); $('thr').classList.toggle('rev', c.reverse && s.reverse); $('thr').querySelector('output')!.textContent = c.reverse && ac.reverser > 0.3 ? 'REV' : ac.burner > 0.3 ? 'BURN' : Math.round(c.throttle * 100) + '%'; $('thr').setAttribute('aria-valuenow', String(Math.round(c.throttle * 100)));
    set('flp', c.flap / (s.flaps.length - 1)); $('flp').querySelector('output')!.textContent = s.flaps[c.flap].name.split(' ')[0]; $('flp').style.visibility = s.flaps.length > 1 ? '' : 'hidden';
    set('ger', c.gear || !s.retract ? 1 : 0); $('ger').setAttribute('aria-checked', String(c.gear)); const g = ac.gearBroken || ac.collapsed ? '' : ac.gearDown || !s.retract ? 'g' : ac.gear > 0.03 ? 'a' : ''; for (const l of $('ger').querySelectorAll('s')) l.className = g; $('ger').style.opacity = s.retract ? '1' : '0.55';
    const on = (k: string, v: boolean) => document.querySelector(`#sw [data-k=${k}]`)!.classList.toggle('on', v); on('KeyB', o.braking || c.parking && ac.anyWheel); on('KeyX', c.spoiler); on('KeyR', c.reverse); ($('sw').children[1] as HTMLElement).hidden = !s.spoilers; ($('sw').children[2] as HTMLElement).hidden = !s.reverse;
    $('apBtn').classList.toggle('on', o.ap); $('warpBtn').textContent = `Time ${o.warp}×`; $('warpBtn').classList.toggle('on', o.warp > 1); $('camBtn').textContent = o.cam;
    if (o.target) { const km = o.left * 15 / 1000; $('tripR').textContent = `${o.from.code} → ${o.target.airport.code}`; $('tripD').textContent = km < 1 ? 'Overhead' : `${Math.round(km).toLocaleString('en')} km to go${o.secs < 5400 && ac.speed > 25 ? ', ' + (o.secs < 60 ? 'under a minute' : Math.round(o.secs / 60) + ' min') : ''}`; $('tripP').style.width = clamp(1 - o.left / Math.max(o.total, 1), 0, 1) * 100 + '%'; }
    if (!small) this.map(ac, o);
  }

  private box(g: CanvasRenderingContext2D, w: number, h: number) { g.fillStyle = 'rgba(16,34,46,.5)'; g.beginPath(); g.roundRect(0, 0, w, h, 12); g.fill(); }
  private tapes(ac: Aircraft, small: boolean, o: { target: Approach | null }) {
    const s = ac.spec, kt = ac.ias / KT, ft = ac.alt * 3.2808; const H = innerHeight <= 500 ? 160 : small ? 222 : innerHeight <= 600 ? 220 : 270;
    { // speed
      const w = small ? 76 : 92, g = this.spd.begin(w, H), P = 2.1, y = (v: number) => H / 2 - (v - kt) * P; this.box(g, w, H); g.save(); g.beginPath(); g.roundRect(0, 0, w, H, 12); g.clip();
      const max = Math.min(s.vmo, s.flaps[ac.c.flap].max, ac.gear > 0.1 && s.retract ? s.gearMax : 999) / KT, min = s.vapp / KT * (ac.c.flap ? 0.86 : 1.12); g.fillStyle = '#e8392c'; g.fillRect(w - 6, 0, 6, Math.max(0, y(max))); if (!ac.anyWheel) { g.fillStyle = '#f5b62e'; g.fillRect(w - 6, y(min), 6, H); }
      if (ac.anyWheel && !ac.tail) { g.fillStyle = '#38d27f'; g.fillRect(w - 22, y(s.vr / KT) - 2, 22, 4); }
      g.strokeStyle = '#ffffffb8'; g.fillStyle = '#fff'; g.lineWidth = 1.5; g.font = `14px ${MONO}`; g.textAlign = 'right'; g.textBaseline = 'middle'; for (let v = Math.max(0, Math.floor((kt - 70) / 10) * 10); v < kt + 70; v += 10) { const Y = y(v); g.beginPath(); g.moveTo(w - 8, Y); g.lineTo(w - (v % 20 ? 14 : 20), Y); g.stroke(); if (v % 20 === 0 && Math.abs(Y - H / 2) > 24) g.fillText(String(v), w - 26, Y); }
      g.restore(); this.readout(g, 0, H / 2, w - 2, String(Math.round(kt)), 'KT', small);
    }
    { // height
      const w = small ? 92 : 112, g = this.alt.begin(w, H), P = 0.18, y = (v: number) => H / 2 - (v - ft) * P; this.box(g, w, H); g.save(); g.beginPath(); g.roundRect(0, 0, w, H, 12); g.clip(); const gy = y((ac.ground + ac.standing()) * 3.2808); if (gy < H) { g.fillStyle = 'rgba(176,122,66,.75)'; g.fillRect(0, gy, w, H); }
      g.strokeStyle = '#ffffffb8'; g.fillStyle = '#fff'; g.lineWidth = 1.5; g.font = `14px ${MONO}`; g.textAlign = 'left'; g.textBaseline = 'middle'; for (let v = Math.floor((ft - 800) / 100) * 100; v < ft + 800; v += 100) { const Y = y(v); g.beginPath(); g.moveTo(8, Y); g.lineTo(v % 500 ? 14 : 20, Y); g.stroke(); if (v % 500 === 0 && Math.abs(Y - H / 2) > 24 && Y > 28 && Y < H - 28) g.fillText(String(v), 25, Y); }
      const vs = clamp(ac.vs * 197 / 2500, -1, 1) * H * 0.42; g.fillStyle = '#ff6a3d'; g.fillRect(w - 6, Math.min(H / 2, H / 2 - vs), 6, Math.abs(vs)); g.restore(); this.readout(g, 2, H / 2, w - 2, String(Math.round(ft)), 'FT', small);
      const fpm = Math.round(ac.vs * 197 / 50) * 50; g.font = `13px ${MONO}`; g.textAlign = 'right'; g.fillStyle = '#fff'; g.fillText(`${fpm > 0 ? '+' : ''}${fpm} fpm`, w - 12, H - 14); if (ac.agl < 760) { g.font = `700 14px ${MONO}`; g.fillText(`${Math.max(0, Math.round(ac.agl * 3.28))} agl`, w - 12, 16); }
    }
    if (!small) { // compass strip
      const w = innerWidth <= 1240 ? 300 : 380, h = 50, g = this.hdg.begin(w, h), hd = ac.trueHeading * 57.2958, P = 4; this.box(g, w, h); g.save(); g.beginPath(); g.roundRect(0, 0, w, h, 12); g.clip(); g.strokeStyle = '#ffffffb8'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 1.5;
      for (let v = Math.floor((hd - 52) / 5) * 5; v < hd + 52; v += 5) { const x = w / 2 + (v - hd) * P, n = ((v % 360) + 360) % 360; g.beginPath(); g.moveTo(x, h); g.lineTo(x, h - (v % 10 ? 6 : 10)); g.stroke(); if (n % 30 === 0 && Math.abs(x - w / 2) > 32) { g.font = n % 90 ? `14px ${MONO}` : `700 16px ${MONO}`; g.fillText(n % 90 ? String(n / 10).padStart(2, '0') : 'NESW'[n / 90], x, 22); } }
      if (o.target) { const l = local(ac.frame, o.target.airport.site.u), b = Math.atan2(l[0], l[1]) + ac.frame.twist, x = clamp(w / 2 + wrap(b - ac.trueHeading) * 57.2958 * P, 9, w - 9); g.fillStyle = '#ff6a3d'; g.beginPath(); g.moveTo(x - 9, h); g.lineTo(x, h - 15); g.lineTo(x + 9, h); g.fill(); }
      g.restore(); g.fillStyle = '#fffdf8'; g.beginPath(); g.roundRect(w / 2 - 27, 7, 54, 27, 6); g.fill(); g.fillStyle = '#14303f'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 18px ${MONO}`; g.fillText(String(Math.round(hd) % 360).padStart(3, '0'), w / 2, 21);
    }
  }
  private readout(g: CanvasRenderingContext2D, x: number, y: number, w: number, t: string, unit: string, small: boolean) { g.fillStyle = '#fffdf8'; g.beginPath(); g.roundRect(x, y - 19, w, 38, 8); g.fill(); g.fillStyle = '#14303f'; g.textBaseline = 'middle'; g.textAlign = 'right'; g.font = `700 ${small ? 19 : 23}px ${MONO}`; const u = small ? 20 : 25; g.fillText(t, x + w - u, y + 1); g.font = `12px ${MONO}`; g.fillText(unit, x + w - 5, y + 4); }

  private yoke(ac: Aircraft, dt: number) {
    const kind = ac.spec.control; if (kind !== this.kind) { this.kind = kind; $('yokeG').innerHTML = kind === 'yoke'
      ? '<path d="M-9 -6h18l5 74h-28z" fill="#22313b"/><path d="M-74 -46c-8 0-13 6-12 14l7 42c2 13 12 21 27 21h104c15 0 25-8 27-21l7-42c1-8-4-14-12-14s-12 5-13 12l-5 29c-1 7-5 10-12 10h-88c-7 0-11-3-12-10l-5-29c-1-7-5-12-13-12z" fill="#2c3d48" stroke="#fffdf8" stroke-width="2.500"/><circle cx="-73" cy="-37" r="5" fill="#ff6a3d"/><circle cx="73" cy="-37" r="5" fill="#ff6a3d"/><rect x="-23" y="-3" width="46" height="28" rx="7" fill="#fffdf8"/><path d="M0 2l1.500 5 8 5v2l-8-2-.5 4 2 1.500v1.500l-3-1-3 1v-1.500l2-1.500-.5-4-8 2v-2l8-5z" fill="#14303f"/>'
      : '<ellipse cy="60" rx="38" ry="13" fill="#0a1820aa"/><path d="M-7 58l3-60h8l3 60z" fill="#22313b"/><path d="M-17 -48c-3 0-5 3-4 7l7 44c1 6 5 9 14 9s13-3 14-9l7-44c1-4-1-7-4-7z" fill="#2c3d48" stroke="#fffdf8" stroke-width="2.500"/><circle cy="-36" r="6" fill="#ff6a3d"/>'; }
    const g = ac.guide, p = g ? clamp(ac.surf.pitch * 0.8, -1, 1) : ac.c.pitch, r = g ? clamp(ac.surf.roll * 1.5, -1, 1) : ac.c.roll, k = 1 - Math.exp(-dt * 14); this.yk[0] += (p - this.yk[0]) * k; this.yk[1] += (r - this.yk[1]) * k; const [a, b] = this.yk;
    $('yokeG').setAttribute('transform', kind === 'yoke' ? `translate(0 ${(a * 26).toFixed(1)}) scale(${(1 + a * 0.13).toFixed(3)}) rotate(${(b * 58).toFixed(1)})` : `translate(0 58) rotate(${(b * 26).toFixed(1)}) scale(1 ${(1 - a * 0.16).toFixed(3)}) translate(0 -58)`);
  }

  // ------------------------------------------------------------ mini-map
  private map(ac: Aircraft, o: { target: Approach | null; dots: { u: Frame['u']; colour: string }[]; ring: Frame['u'][] }) {
    const S = 172, C = S / 2, range = ac.agl < 500 ? 7500 : ac.agl < 1500 ? 17000 : 34000, g = this.mini.begin(S, S), f = ac.frame, n = this.relief.width, tw = f.twist;
    const moved = local(f, this.rAt); if (this.rRange !== range || Math.hypot(moved[0], moved[1]) > range * 0.09) this.shade(ac, range);
    const k = C / range, o2 = local(f, this.rAt), at = (x: number, y: number): [number, number] => { const c = Math.cos(tw), s = Math.sin(tw); return [C + (x * c + y * s) * k, C - (-x * s + y * c) * k]; };
    g.save(); g.beginPath(); g.arc(C, C, C - 2, 0, 7); g.clip(); g.imageSmoothingEnabled = false; const cell = this.span * 2 / n, q = at(o2[0], o2[1]); g.drawImage(this.relief, q[0] - this.span * k, q[1] - this.span * k, n * cell * k, n * cell * k);
    g.lineCap = 'round'; if (o.target) { const l = local(f, o.target.airport.site.u), e = at(l[0], l[1]); g.strokeStyle = '#ff6a3d'; g.lineWidth = 2.5; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(C, C); g.lineTo(e[0], e[1]); g.stroke(); g.setLineDash([]); }
    g.fillStyle = '#fff'; for (const c of this.d.citiesNear(f.u, range)) { const l = local(f, c.site.u), e = at(l[0], l[1]); g.fillStyle = '#fff8'; g.beginPath(); g.arc(e[0], e[1], Math.max(2, c.r * k * 0.8), 0, 7); g.fill(); }
    for (const a of this.d.airportsNear(f.u, range * 1.05)) { const l = local(f, a.site.u); g.strokeStyle = a === o.target?.airport ? '#ff6a3d' : '#14303f'; g.lineWidth = 3; for (const r of a.rw) { const p1 = at(l[0] + r.x1, l[1] + r.y1), p2 = at(l[0] + r.x2, l[1] + r.y2); const m = Math.max(1, 9 / Math.hypot(p2[0] - p1[0], p2[1] - p1[1])), cx = (p1[0] + p2[0]) / 2, cy = (p1[1] + p2[1]) / 2; g.beginPath(); g.moveTo(cx + (p1[0] - cx) * m, cy + (p1[1] - cy) * m); g.lineTo(cx + (p2[0] - cx) * m, cy + (p2[1] - cy) * m); g.stroke(); } }
    // a room's edge, and friends; those further away sit on the rim
    if (o.ring.length) { g.strokeStyle = '#ffe08a'; g.lineWidth = 3; g.beginPath(); let on = false; for (let i = 0; i <= o.ring.length; i++) { const l = local(f, o.ring[i % o.ring.length]); if (Math.hypot(l[0], l[1]) > range * 1.6) { on = false; continue; } const e = at(l[0], l[1]); if (on) g.lineTo(e[0], e[1]); else g.moveTo(e[0], e[1]); on = true; } g.stroke(); }
    for (const d of o.dots) { const l = local(f, d.u), e = at(l[0], l[1]), dx = e[0] - C, dy = e[1] - C, h = Math.hypot(dx, dy), out = h > C - 9, s = out ? (C - 9) / h : 1; g.fillStyle = d.colour; g.strokeStyle = '#14303f'; g.lineWidth = 2; g.beginPath(); g.arc(C + dx * s, C + dy * s, out ? 4 : 5.5, 0, 7); g.fill(); g.stroke(); }
    g.restore(); g.strokeStyle = '#fffdf8'; g.lineWidth = 3; g.beginPath(); g.arc(C, C, C - 2, 0, 7); g.stroke(); g.fillStyle = '#fffdf8'; g.font = `700 13px ${MONO}`; g.textAlign = 'center'; g.fillText('N', C, 17);
    g.translate(C, C); g.rotate(ac.trueHeading); g.fillStyle = '#fffdf8'; g.strokeStyle = '#14303f'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -11); g.lineTo(2.5, -3); g.lineTo(11, 3); g.lineTo(11, 6); g.lineTo(2.5, 4); g.lineTo(2, 9); g.lineTo(5, 12); g.lineTo(-5, 12); g.lineTo(-2, 9); g.lineTo(-2.5, 4); g.lineTo(-11, 6); g.lineTo(-11, 3); g.lineTo(-2.5, -3); g.closePath(); g.stroke(); g.fill(); g.setTransform(1, 0, 0, 1, 0, 0);
  }
  private span = 1;
  private shade(ac: Aircraft, range: number) {
    const n = this.relief.width, g = this.relief.getContext('2d')!, im = g.createImageData(n, n), look = LOOK(this.d.palette), f = ac.frame, tw = f.twist, c = Math.cos(tw), s = Math.sin(tw), R = range * 1.12; this.rAt = [...f.u]; this.rRange = range; this.span = R; let prev = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const E = ((x + 0.5) / n * 2 - 1) * R, N = (1 - (y + 0.5) / n * 2) * R, u = offset(f, E * c - N * s, E * s + N * c), q = this.d.sample(u), h = q.h, wet = q.coast < 0, rgb = wet ? [62, 134, 184] : look[this.d.color(latOf(u), lonOf(u))].rgb, l = wet ? 1 : 1.08 + clamp((h - prev) / 500, -0.22, 0.22) + smooth(0, 4000, h) * 0.08, i = (y * n + x) * 4; prev = x === n - 1 ? 0 : h; im.data[i] = rgb[0] * l; im.data[i + 1] = rgb[1] * l; im.data[i + 2] = rgb[2] * l; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  }
  reset() { this.rRange = 0; this.slow = 0; this.warn(''); this.coach(''); }
}

/** The view from the pilot's seat: windows, panel, live screens, and a yoke that really moves. */
import { CanvasTexture, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace } from 'three';
import { Shape, type P3 } from './geo';
import type { PlaneSpec } from './specs';
import type { Aircraft } from '../sim/flight';
import type { Light } from '../world/light';
import { clamp } from '../geo';

const INK = 0x1c2127;
export class Cockpit {
  scene = new Scene(); cam = new PerspectiveCamera(62, 1, 0.05, 12); private body = new Group(); private sun = new DirectionalLight(0xffffff, 2); private hemi = new HemisphereLight(0xffffff, 0x777777, 1);
  private yoke = new Group(); private column = new Group(); private levers: Group[] = []; private gear = new Group(); private flap = new Group(); private mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private canvas = document.createElement('canvas'); private g: CanvasRenderingContext2D; private tex: CanvasTexture; private glass: MeshBasicMaterial; private t = 0; private dials: boolean; private stickKind: string;
  constructor(public spec: PlaneSpec) {
    this.canvas.width = 512; this.canvas.height = 256; this.g = this.canvas.getContext('2d')!; this.tex = new CanvasTexture(this.canvas); this.tex.colorSpace = SRGBColorSpace; this.glass = new MeshBasicMaterial({ map: this.tex });
    this.dials = spec.kind === 'light' || spec.id === 'spitfire' || spec.id === 'concorde'; this.stickKind = spec.control; this.scene.add(this.body, this.sun, this.sun.target, this.hemi);
    if (spec.kind === 'fighter') this.fighter(); else this.deck(); this.mesh(this.levShape(), this.body);
  }
  private mesh(s: Shape, p: Group) { if (s.empty) return; p.add(new Mesh(s.build(), this.mat)); }
  private levShape() { return new Shape(); }
  private screen(x: number, y: number, z: number, w: number, h: number, part: number, tilt = -0.3) {
    const g = new PlaneGeometry(w, h), uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + part * 0.5); const m = new Mesh(g, this.glass); m.position.set(x, y, z); m.rotation.x = tilt; this.body.add(m);
  }
  private wheel(size: number, c: number) { // a yoke: hub, two horns and grips
    const s = new Shape().box(0, 0, 0, 0.15 * size, 0.11 * size, 0.07 * size, c); for (const k of [1, -1]) s.rod([k * 0.06 * size, -0.01, 0], [k * 0.19 * size, -0.05 * size, 0.01], 0.021 * size, 0.021 * size, 6, c).rod([k * 0.19 * size, -0.05 * size, 0.01], [k * 0.215 * size, 0.1 * size, 0.02], 0.024 * size, 0.027 * size, 6, c).box(k * 0.215 * size, 0.115 * size, 0.02, 0.03 * size, 0.012 * size, 0.03 * size, 0xd8432b); return s.box(0, 0.012, 0.037 * size, 0.07 * size, 0.05 * size, 0.01, 0xe9e4d8);
  }
  private stick(x: number, y: number, z: number, h: number) { this.column.position.set(x, y, z); this.yoke.position.set(0, 0, 0); this.mesh(new Shape().rod([0, 0, 0], [0, h, 0], 0.016, 0.018, 6, INK).rod([0, h, 0], [0, h + 0.11, -0.012], 0.027, 0.023, 7, 0x2c3138).box(0, h + 0.115, -0.014, 0.03, 0.02, 0.03, 0xd8432b), this.yoke); this.column.add(this.yoke); this.body.add(this.column); }
  private deck() {
    const s = this.spec, light = s.kind === 'light', X = -s.eye[0], W = light ? 0.72 : s.b > 60 ? 1.55 : 1.3, wall = light ? 0x8f8877 : s.id === 'concorde' ? 0x8b9a8f : s.control === 'sidestick' ? 0x71869a : 0x8d8578, dark = 0x33393f, y0 = light ? -0.24 : -0.3, zf = light ? -0.72 : -0.98, top = light ? 0.4 : 0.4, b = new Shape();
    // panel, glareshield and floor
    b.quad([X - W, -0.95, zf + 0.24], [X + W, -0.95, zf + 0.24], [X + W, y0 - 0.02, zf], [X - W, y0 - 0.02, zf], light ? 0x3b4046 : wall).box(X, y0, zf - 0.02, W * 2, 0.035, 0.34, 0x343a41, 0x3d444c);
    b.quad([X - W, y0, zf - 0.17], [X + W, y0, zf - 0.17], [X + W * 0.8, y0 - 0.06, zf - 0.7], [X - W * 0.8, y0 - 0.06, zf - 0.7], 0x3a4148);
    // roof and window posts
    const post = (a: P3, c: P3, r: number) => b.rod(a, c, r, r * 0.9, 5, wall, false), F = zf - 0.16, B = light ? 0.1 : -0.36, side = (k: number) => X + k * W;
    b.quad([side(-1), top, B + 1.1], [side(1), top, B + 1.1], [side(1) - 0.12, top, F + 0.42], [side(-1) + 0.12, top, F + 0.42], wall).quad([side(-1) + 0.12, top, F + 0.42], [side(1) - 0.12, top, F + 0.42], [side(1) - 0.12, top + 0.14, F + 0.36], [side(-1) + 0.12, top + 0.14, F + 0.36], dark);
    for (const k of [1, -1]) { post([side(k) - k * 0.02, y0, F + 0.1], [side(k) - k * 0.14, top + 0.02, F + 0.44], 0.032); post([side(k) + k * 0.03, y0 - 0.02, F + 0.62], [side(k) - k * 0.02, top + 0.02, F + 0.84], 0.03); b.box(side(k) + k * 0.05, y0 - 0.36, 0, 0.06, 0.68, 2.2, wall).box(side(k) + k * 0.02, y0 - 0.02, 0, 0.12, 0.04, 2.2, dark); }
    if (!light) { post([X, y0, F], [X, top + 0.02, F + 0.4], 0.028); b.box(X, top - 0.02, F + 0.86, 0.62, 0.05, 0.5, 0x50565d); for (let i = 0; i < 12; i++) b.box(X - 0.24 + (i % 6) * 0.095, top - 0.05, F + 0.72 + Math.floor(i / 6) * 0.14, 0.022, 0.02, 0.04, i % 4 ? 0xd9dcdc : 0xf2832b); }
    // centre pedestal
    const px = light ? X : X, pz = zf + (light ? 0.22 : 0.5); b.box(px, y0 - 0.42, pz, light ? 0.18 : 0.42, light ? 0.3 : 0.34, light ? 0.2 : 0.62, 0x4a5057, 0x3a3f45);
    this.mesh(b, this.body); const n = s.engines.length, ly = y0 - 0.25;
    for (let i = 0; i < n; i++) { const g = new Group(), x = px + (i - (n - 1) / 2) * 0.055; g.position.set(x, ly, pz); this.mesh(new Shape().rod([0, 0, 0], [0, 0.13, 0], 0.008, 0.008, 5, 0xc9cdd0).box(0, 0.14, 0, 0.04, 0.035, 0.045, light ? 0x1a1a1a : 0xeceae2), g); this.levers.push(g); this.body.add(g); }
    this.flap.position.set(px + (light ? 0.13 : 0.17), ly, pz); this.mesh(new Shape().rod([0, 0, 0], [0, 0.1, 0], 0.007, 0.007, 5, 0xc9cdd0).box(0, 0.105, 0, 0.045, 0.02, 0.03, 0xe9e4d8), this.flap); this.body.add(this.flap);
    this.gear.position.set(X + (light ? 9 : 0.16), y0 - 0.16, zf + 0.09); this.mesh(new Shape().rod([0, 0, 0], [0, 0, 0.1], 0.008, 0.008, 5, 0xc9cdd0).rod([-0.014, 0, 0.11], [0.014, 0, 0.11], 0.03, 0.03, 9, 0xf4f4f1), this.gear); this.body.add(this.gear);
    const sz = light ? 0.24 : 0.27, sy = y0 - 0.17, szp = zf + 0.075; this.screen(0.0, sy, szp, sz, sz, 0); this.screen(sz + 0.03, sy, szp, sz, sz, 1); if (!light) { this.screen(X * 2, sy, szp, sz, sz, 0); this.screen(X * 2 - sz - 0.03, sy, szp, sz, sz, 1); }
    if (s.control === 'sidestick') { this.stick(-0.42, -0.62, -0.42, 0.1); this.mesh(new Shape().box(-0.42, -0.66, -0.4, 0.16, 0.08, 0.26, dark), this.body); }
    else { const k = light ? 0.85 : 1; this.column.position.set(0, y0 - (light ? 0.15 : 0.18), zf + (light ? 0.24 : 0.36)); this.mesh(this.wheel(k * 1.02, 0x2b3036), this.yoke); this.mesh(light ? new Shape().rod([0, 0, 0], [0, 0, -0.34], 0.013, 0.013, 6, 0xb9bec2) : new Shape().rod([0, -0.02, -0.02], [0, -0.62, 0.05], 0.03, 0.036, 6, 0x2b3036), this.column); this.column.add(this.yoke); this.body.add(this.column); }
  }
  private fighter() {
    const spit = this.spec.id === 'spitfire', wall = spit ? 0x6f8468 : 0x565d64, W = 0.42, y0 = spit ? -0.2 : -0.3, zf = -0.68, b = new Shape();
    b.quad([-W, -0.8, zf + 0.16], [W, -0.8, zf + 0.16], [W * 0.92, y0, zf], [-W * 0.92, y0, zf], spit ? 0x22262a : 0x30353b); b.box(0, y0 + 0.01, zf - 0.06, W * 1.7, 0.05, 0.2, 0x24282d); for (const k of [1, -1]) b.box(k * (W + 0.03), y0 - 0.28, -0.1, 0.07, 0.5, 1.4, wall).box(k * (W + 0.02), y0 - 0.02, -0.1, 0.1, 0.03, 1.4, 0x2a2f34);
    // canopy bow
    const n = 9, z = spit ? -0.5 : -0.62, H = spit ? 0.36 : 0.52, at = (i: number, dz: number): P3 => { const a = i / (n - 1) * Math.PI; return [Math.cos(a) * W * 1.06, y0 + Math.sin(a) * (H - y0), z + dz - Math.sin(a) * -0.12]; };
    for (let i = 0; i + 1 < n; i++) { b.rod(at(i, 0), at(i + 1, 0), 0.016, 0.016, 4, wall, false); if (spit) b.rod(at(i, 0.75), at(i + 1, 0.75), 0.014, 0.014, 4, wall, false); }
    if (spit) { for (const k of [1, -1]) b.rod([k * 0.2, y0, zf - 0.18], [k * 0.2, 0.24, z + 0.1], 0.014, 0.014, 4, wall, false); b.rod([-0.2, 0.24, z + 0.1], [0.2, 0.24, z + 0.1], 0.013, 0.013, 4, wall, false); b.rod([0, y0 + 0.03, zf], [0, y0 + 0.09, zf], 0.035, 0.03, 8, INK); b.rod([0, y0 - 0.02, zf - 0.6], [0, y0 - 0.16, zf - 2.4], 0.42, 0.34, 9, 0x5c6b3f); }
    else for (const k of [1, -1]) b.rod([k * 0.085, y0 + 0.03, zf + 0.02], [k * 0.085, y0 + 0.2, zf + 0.05], 0.007, 0.007, 4, 0x2a2f34);
    this.mesh(b, this.body); this.screen(-0.14, y0 - 0.17, zf + 0.055, 0.25, 0.25, 0, -0.32); this.screen(0.14, y0 - 0.17, zf + 0.055, 0.25, 0.25, 1, -0.32);
    const g = new Group(); g.position.set(-W + 0.05, y0 - 0.16, -0.3); this.mesh(new Shape().rod([0, 0, 0], [0, 0.1, 0], 0.012, 0.012, 5, 0xc9cdd0).box(0.01, 0.12, 0, 0.05, 0.05, 0.09, INK), g); this.levers.push(g); this.body.add(g);
    this.gear.position.set(-0.31, y0 - 0.1, zf + 0.05); this.mesh(new Shape().rod([0, 0, 0], [0, 0, 0.07], 0.006, 0.006, 5, 0xc9cdd0).rod([-0.01, 0, 0.08], [0.01, 0, 0.08], 0.022, 0.022, 8, 0xf4f4f1), this.gear); this.body.add(this.gear);
    if (spit) this.stick(0, -0.78, -0.36, 0.32); else this.stick(W - 0.05, -0.5, -0.3, 0.09);
  }
  /** Draws the instruments and moves the levers */
  update(ac: Aircraft, dt: number, light: Light, look: { yaw: number; pitch: number }, aspect: number, shake: number, target: { bearing: number; km: number } | null) {
    const c = ac.c, sf = ac.assist || ac.guide ? { p: ac.guide ? ac.surf.pitch * 0.8 : c.pitch, r: ac.guide ? ac.surf.roll * 1.4 : c.roll } : { p: c.pitch, r: c.roll }, k = 1 - Math.exp(-dt * 12); this.pp += (clamp(sf.p, -1, 1) - this.pp) * k; this.rr += (clamp(sf.r, -1, 1) - this.rr) * k;
    if (this.stickKind === 'yoke') { this.yoke.rotation.z = -this.rr * 1.05; this.yoke.position.z = this.pp * 0.09; this.column.rotation.x = this.spec.kind === 'light' ? 0 : this.pp * 0.1; } else { this.column.rotation.set(this.pp * 0.3, 0, -this.rr * 0.32); }
    this.levers.forEach(l => { l.rotation.x = 0.5 - (c.reverse ? -0.15 : c.throttle) * 1.05; }); this.flap.rotation.x = -0.45 + ac.c.flap / (this.spec.flaps.length - 1) * 0.95; this.gear.rotation.x = c.gear ? 0.35 : -0.45;
    this.body.quaternion.copy(ac.q); this.cam.quaternion.copy(ac.q); this.cam.rotateY(look.yaw); this.cam.rotateX(look.pitch); this.cam.position.set(Math.sin(ac.time * 41) * shake * 0.006, Math.sin(ac.time * 53) * shake * 0.01, 0); if (Math.abs(this.cam.aspect - aspect) > 1e-3) { this.cam.aspect = aspect; } this.cam.fov = aspect < 0.8 ? 80 : 66; this.cam.updateProjectionMatrix();
    this.sun.position.copy(light.dir).multiplyScalar(5); this.sun.color.copy(light.sun.color); this.sun.intensity = light.sun.intensity * 0.7; this.hemi.color.copy(light.hemi.color); this.hemi.groundColor.copy(light.hemi.groundColor); this.hemi.intensity = light.hemi.intensity * 1.35 + light.night * 0.35;
    this.t -= dt; if (this.t < 0) { this.t = 0.07; this.draw(ac, target); this.tex.needsUpdate = true; } this.glass.color.setScalar(0.92 - light.night * 0.25);
  }
  private pp = 0; private rr = 0;
  private draw(ac: Aircraft, target: { bearing: number; km: number } | null) {
    const g = this.g, H = 256, kt = Math.round(ac.ias / 0.5144), ft = Math.round(ac.alt * 3.28), hd = Math.round(ac.trueHeading * 57.3) % 360, F = (px: number, w = 'bold') => `${w} ${px}px "B612 Mono", monospace`; g.fillStyle = '#0b0f13'; g.fillRect(0, 0, 512, H); g.textAlign = 'center'; g.textBaseline = 'middle';
    // attitude
    g.save(); g.beginPath(); if (this.dials) g.arc(128, 104, 76, 0, 7); else g.rect(52, 26, 152, 168); g.clip(); g.translate(128, this.dials ? 104 : 110); g.rotate(-ac.bank); const p = clamp(ac.pitch * 57.3 * 3.6, -150, 150); g.fillStyle = '#3f8fd6'; g.fillRect(-200, -300 + p, 400, 300); g.fillStyle = '#9a6a3a'; g.fillRect(-200, p, 400, 300); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-200, p); g.lineTo(200, p); for (const d of [-20, -10, 10, 20]) { g.moveTo(-24, p - d * 3.6); g.lineTo(24, p - d * 3.6); } g.stroke(); g.restore();
    const cy = this.dials ? 104 : 110; g.strokeStyle = '#ff7a3d'; g.lineWidth = 5; g.beginPath(); g.moveTo(82, cy); g.lineTo(110, cy); g.lineTo(110, cy + 8); g.moveTo(174, cy); g.lineTo(146, cy); g.lineTo(146, cy + 8); g.stroke(); g.fillStyle = '#ff7a3d'; g.fillRect(125, cy - 3, 6, 6);
    if (this.dials) { g.strokeStyle = '#e9e4d8'; g.lineWidth = 3; g.beginPath(); g.arc(128, 104, 77, 0, 7); g.stroke(); }
    g.fillStyle = '#10161c'; g.fillRect(2, 92, 54, 36); g.fillRect(200, 92, 54, 36); g.fillStyle = '#fff'; g.font = F(22); g.fillText(String(kt), 29, 111); g.font = F(ft > 9999 ? 16 : 19); g.fillText(String(ft), 227, 111); g.font = F(12, 'normal'); g.fillStyle = '#9fb0bc'; g.fillText('KT', 29, 80); g.fillText('FT', 227, 80);
    g.fillStyle = '#10161c'; g.fillRect(92, 206, 72, 34); g.fillStyle = '#7de0a0'; g.font = F(22); g.fillText(String(hd).padStart(3, '0'), 128, 224); g.fillStyle = '#9fb0bc'; g.font = F(12, 'normal'); const vs = Math.round(ac.vs * 197 / 50) * 50; g.fillText((vs > 0 ? '+' : '') + vs, 226, 224); g.fillText('FPM', 226, 240); g.fillText(ac.agl < 760 ? Math.max(0, Math.round(ac.agl * 3.28)) + ' AGL' : '', 36, 224);
    // engines, flaps, gear, course
    g.save(); g.translate(256, 0); const n = ac.n.length, r = n > 2 ? 26 : 36; for (let i = 0; i < n; i++) { const x = 128 + (i - (n - 1) / 2) * (r * 2 + 8), v = clamp(ac.n[i] + ac.burner * 0.08, 0, 1.08); g.strokeStyle = '#46525c'; g.lineWidth = 6; g.beginPath(); g.arc(x, 56, r - 4, 2.4, 6.9); g.stroke(); g.strokeStyle = v > 1.01 ? '#ff7a3d' : '#7de0a0'; g.beginPath(); g.arc(x, 56, r - 4, 2.4, 2.4 + 4.5 * v / 1.08); g.stroke(); g.fillStyle = '#fff'; g.font = F(n > 2 ? 14 : 18); g.fillText(String(Math.round(v * 100)), x, 58); }
    g.fillStyle = '#9fb0bc'; g.font = F(12, 'normal'); g.fillText(this.spec.prop ? 'RPM %' : 'N1 %', 128, 96); g.textAlign = 'left'; g.fillText('FLAPS', 18, 122); g.fillStyle = '#fff'; g.font = F(17); g.fillText(this.spec.flaps[ac.c.flap].name, 74, 122);
    g.font = F(12, 'normal'); g.fillStyle = '#9fb0bc'; g.fillText('GEAR', 160, 122); for (const i of [0, 1, 2]) { g.fillStyle = ac.gearDown ? '#38d27f' : ac.gear < 0.03 ? '#2b343b' : '#ffb22e'; g.beginPath(); g.arc(206 + i * 15, 122, 5, 0, 7); g.fill(); }
    g.save(); g.beginPath(); g.rect(0, 138, 256, 118); g.clip(); g.translate(128, 250); g.strokeStyle = '#5c6a75'; g.lineWidth = 2; for (const q of [48, 96]) { g.beginPath(); g.arc(0, 0, q, Math.PI, 0); g.stroke(); } g.save(); g.rotate(-ac.trueHeading); g.fillStyle = '#e9eef2'; g.font = F(13); g.textAlign = 'center'; for (let i = 0; i < 12; i++) { g.save(); g.rotate(i * Math.PI / 6); g.fillText(['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'][i], 0, -86); g.restore(); } if (target) { g.rotate(target.bearing); g.strokeStyle = '#ff7a3d'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -8); g.lineTo(0, -72); g.moveTo(-6, -62); g.lineTo(0, -72); g.lineTo(6, -62); g.stroke(); } g.restore(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -12); g.lineTo(7, 4); g.lineTo(-7, 4); g.fill(); g.restore();
    if (target) { g.fillStyle = '#ff9a6a'; g.font = F(13); g.textAlign = 'right'; g.fillText(Math.round(target.km) + ' KM', 250, 148); } g.restore();
  }
  dispose() { this.scene.traverse(o => { const m = o as Mesh; if (m.isMesh) m.geometry.dispose(); }); this.tex.dispose(); this.glass.dispose(); this.mat.dispose(); }
}

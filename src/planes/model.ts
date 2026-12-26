/** Builds each aircraft from parts and animates them from the simulation. */
import { AdditiveBlending, CanvasTexture, Color, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Sprite, SpriteMaterial, Vector3, type Texture } from 'three';
import { Shape, hull, mirrorSurface, sideAt, wing, type P3, type Ring, type Station, type Surface } from './geo';
import type { PlaneSpec } from './specs';
import type { Aircraft } from '../sim/flight';
import { atmos } from '../world/light';
import { clamp, lerp, smooth } from '../geo';

/** The moving parts of an aircraft: our own, or another player's */
export type Moves = Pick<Aircraft, 'gear' | 'flap' | 'spoiler' | 'surf' | 'collapsed' | 'squash' | 'steer' | 'spin' | 'n' | 'reverser' | 'droop' | 'burner' | 'load' | 'anyWheel' | 'crashed' | 'agl'>;
export interface Livery { name: string; body: number; belly: number; tail: number; accent: number; wing: number }
export const LIVERIES: Livery[] = [
  { name: 'Skipper', body: 0xf6f3ea, belly: 0xe7e2d4, tail: 0xf6f3ea, accent: 0xd8432b, wing: 0xf6f3ea },
  { name: 'Saffron', body: 0xf9f7f2, belly: 0xd8dade, tail: 0xf2832b, accent: 0xf2832b, wing: 0xc9ced4 },
  { name: 'Monsoon', body: 0xf7f8fa, belly: 0x243b7a, tail: 0x243b7a, accent: 0x3fa7d6, wing: 0xc9ced4 },
  { name: 'Peacock', body: 0xf8f7f3, belly: 0xc9cdd2, tail: 0x0f7173, accent: 0xe8b23a, wing: 0xc6cbd1 },
  { name: 'Marigold', body: 0xfbf6ea, belly: 0xd9d5cb, tail: 0xb3202c, accent: 0xf0a81e, wing: 0xc9ced4 },
  { name: 'Orchard', body: 0xf6f7f1, belly: 0xd9ddd4, tail: 0x2f8f5b, accent: 0x2f8f5b, wing: 0xd3d8da },
  { name: 'Midnight', body: 0xf4f2ee, belly: 0x1c2433, tail: 0x1c2433, accent: 0xc8a15a, wing: 0xcfd3d8 },
  { name: 'Slate', body: 0x8d99a5, belly: 0xa9b3bc, tail: 0x7c8894, accent: 0x5d6873, wing: 0x8794a0 },
  { name: 'Hedgerow', body: 0x5c6b3f, belly: 0x9fb1ba, tail: 0x5c6b3f, accent: 0x7b5c3b, wing: 0x5c6b3f },
  { name: 'Porcelain', body: 0xfafaf7, belly: 0xfafaf7, tail: 0xfafaf7, accent: 0x1f4fa3, wing: 0xf2f3f2 },
];
const DARK = 0x23272d, TYRE = 0x1b1c1f, STEEL = 0xaeb6bd, GLASS = 0x16222e;

interface Leg { pivot: Group; slide: Group; wheels: Group[]; axis: Vector3; angle: number; wheel: number; steer: boolean; len: number }
interface Moving { obj: Group; base: Matrix4; kind: string; side: number }
interface Fan { obj: Group; blur?: Mesh; blades?: Mesh; prop: boolean; i: number }

let glowTex: Texture | null = null;
export function glow(): Texture {
  if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.75)'); g.addColorStop(0.45, 'rgba(255,255,255,.18)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return glowTex = new CanvasTexture(c);
}
const m4 = new Matrix4(), q4 = new Quaternion(), v3 = new Vector3();

export class PlaneModel {
  root = new Group(); body = new Group(); private moving: Moving[] = []; private legs: Leg[] = []; private fans: Fan[] = []; private sleeves: { obj: Group; z: number }[] = []; private flames: Mesh[] = []; private nose: Group | null = null;
  private lights: { s: Sprite; kind: string; size: number }[] = []; private wingFlex: Group[] = []; private flameMat: MeshBasicMaterial;
  paint: MeshStandardMaterial; glass: MeshStandardMaterial; private geos: { dispose(): void }[] = [];
  constructor(public spec: PlaneSpec, public livery: Livery = LIVERIES[spec.livery]) {
    this.paint = atmos(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: spec.id === 'f16' || spec.id === 'spitfire' ? 0.62 : 0.34, metalness: 0.08, envMapIntensity: 0.75 }), { key: 'plane' });
    this.glass = atmos(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.08, metalness: 0.55, envMapIntensity: 1.5 }), { key: 'plane' });
    this.flameMat = new MeshBasicMaterial({ color: 0xffa050, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
    this.root.add(this.body);
    const f = (this as unknown as Record<string, () => void>)[`make_${spec.id}`]; f.call(this);
    this.root.traverse(o => { if ((o as Mesh).isMesh && !(o as Mesh & { noShadow?: boolean }).userData.noShadow) { o.castShadow = true; o.receiveShadow = true; } });
  }
  // ---------------------------------------------------------- small helpers
  private mesh(s: Shape, parent: Group = this.body, mat = this.paint): Mesh { const g = s.build(); this.geos.push(g); const m = new Mesh(g, mat); parent.add(m); return m; }
  private surface(p: Surface, parent: Group = this.body) { const g = new Group(); g.matrixAutoUpdate = false; g.matrix.copy(p.hinge); this.mesh(p.shape, g); parent.add(g); this.moving.push({ obj: g, base: p.hinge.clone(), kind: p.kind, side: p.side }); }
  private wings(st: Station[], cuts: { kind: string; a: number; b: number; hinge?: number }[], paint: number | ((x: number, y: number, z: number) => number), flex = true) {
    const { fixed, parts } = wing(st, cuts, paint);
    for (const side of [1, -1]) { const g = new Group(); g.position.set(side * st[0].x, st[0].y, 0); const inner = new Group(); inner.position.set(-side * st[0].x, -st[0].y, 0); g.add(inner); this.body.add(g); if (flex) this.wingFlex.push(g); g.userData.side = side; this.mesh(side > 0 ? fixed : fixed.mirror(), inner); for (const p of parts) this.surface(side > 0 ? p : mirrorSurface(p), inner); }
  }
  private tailplane(st: Station[], paint: number, a = 0.08, b = 0.95) { this.wings(st, [{ kind: 'elev', a, b, hinge: 0.7 }], paint, false); }
  private fin(st: Station[], paint: number | ((x: number, y: number, z: number) => number), a = 0.08, b = 0.92, x = 0) {
    const { fixed, parts } = wing(st, b > a ? [{ kind: 'rud', a, b, hinge: 0.7 }] : [], paint); const g = new Group(); g.position.x = x; this.body.add(g); this.mesh(fixed, g); for (const p of parts) this.surface(p, g);
  }
  private light(p: P3, color: number, kind: string, size: number, parent: Group = this.body) {
    const s = new Sprite(new SpriteMaterial({ map: glow(), color, transparent: true, depthWrite: false, blending: AdditiveBlending })); s.position.set(...p); s.scale.setScalar(size); parent.add(s); this.lights.push({ s, kind, size });
  }
  /** Landing gear leg. foot is where the tyre meets the ground in body axes; it folds about axis by angle. */
  private leg(i: number, topY: number, r: number, w: number, layout: P2[], axis: P3, angle: number, strut: number, door = true, fixed = false) {
    const W = this.spec.wheels[i], [x, y, z] = W.p, pivot = new Group(), slide = new Group(); pivot.position.set(x, topY, z); this.body.add(pivot); pivot.add(slide);
    const len = topY - y - r; const s = new Shape(); s.rod([0, 0.05, 0], [0, -len * 0.62, 0], strut * 1.25, strut * 1.15, 6, 0xd9dde0); if (door && !fixed) s.box(Math.sign(x || 1) * (strut * 1.8), -len * 0.36, 0, 0.05, len * 0.6, r * 1.5, this.livery.belly); this.mesh(s, pivot);
    const l = new Shape(); l.rod([0, -len * 0.55, 0], [0, -len, 0], strut * 0.8, strut * 0.8, 6, 0xf1f3f4); const zs = [...new Set(layout.map(p => p[1]))], xs = layout.map(p => p[0]);
    if (zs.length > 1) l.box(0, -len, 0, strut * 1.2, strut * 1.2, Math.max(...zs) - Math.min(...zs), STEEL);
    for (const q of zs) l.rod([Math.min(...xs) - w * 0.2, -len, q], [Math.max(...xs) + w * 0.2, -len, q], strut * 0.5, strut * 0.5, 5, STEEL); this.mesh(l, slide);
    const wheels = layout.map(p => { const g = new Group(); g.position.set(p[0], -len, p[1]); const t = new Shape(); t.rod([-w / 2, 0, 0], [w / 2, 0, 0], r, r, 12, TYRE); t.rod([-w / 2 - 0.02, 0, 0], [w / 2 + 0.02, 0, 0], r * 0.52, r * 0.52, 7, 0xc9ced2); this.mesh(t, g); slide.add(g); return g; });
    this.legs.push({ pivot, slide, wheels, axis: new Vector3(...axis), angle: fixed ? 0 : angle, wheel: i, steer: !!W.steer, len: r });
  }
  /** Turbofan pod: r is the cowl radius */
  private pod(i: number, r: number, L: number, cowl: number, pylon?: [number, number, number, number]) {
    const [x, y, z] = this.spec.engines[i].p, g = new Group(); g.position.set(x, y, z); this.body.add(g); const n = 14, z0 = -L * 0.5;
    const s = new Shape(); s.skin(hull([[z0, r * 0.9, r * 0.9, 0], [z0 + L * 0.05, r, r, 0], [z0 + L * 0.3, r * 1.05, r * 1.05, 0], [z0 + L * 0.5, r * 1.02, r * 1.02, 0]], n), cowl);
    s.skin([...hull([[z0 + L * 0.2, r * 0.8, r * 0.8, 0], [z0, r * 0.9, r * 0.9, 0]], n)], 0xcfd5da);
    s.skin(hull([[z0 + L * 0.45, r * 0.62, r * 0.62, 0], [L * 0.38, r * 0.52, r * 0.52, 0], [L * 0.52, r * 0.36, r * 0.36, 0]], n), 0x4b5157); s.skin(hull([[L * 0.4, r * 0.3, r * 0.3, 0], [L * 0.66, 0.02, 0.02, 0]], n), 0x35393e);
    s.fan(hull([[z0 + L * 0.2, r * 0.82, r * 0.82, 0]], n)[0], 0x0d0f12, false);
    if (pylon) { const [py, pz, pl, pw] = pylon; s.skin([[[-pw, r * 0.7, z0 + L * 0.25], [pw, r * 0.7, z0 + L * 0.25], [pw, r * 0.7, L * 0.45], [-pw, r * 0.7, L * 0.45]].reverse() as P3[], [[-pw, py, pz], [pw, py, pz], [pw, py, pz + pl], [-pw, py, pz + pl]].reverse() as P3[]], this.livery.wing); }
    this.mesh(s, g);
    const sl = new Group(); g.add(sl); this.mesh(new Shape().skin(hull([[z0 + L * 0.5, r * 1.02, r * 1.02, 0], [z0 + L * 0.68, r * 0.95, r * 0.95, 0], [z0 + L * 0.86, r * 0.78, r * 0.78, 0]], n), cowl).skin(hull([[z0 + L * 0.86, r * 0.76, r * 0.76, 0], [z0 + L * 0.5, r * 0.92, r * 0.92, 0]], n), 0x2b2f34), sl); this.sleeves.push({ obj: sl, z: L * 0.13 });
    const f = new Group(); f.position.z = z0 + L * 0.14; g.add(f); const b = new Shape(), k = 16;
    for (let a = 0; a < k; a++) { const w0 = a / k * 6.283, w1 = (a + 0.72) / k * 6.283; b.tri([0, 0, 0], [Math.cos(w1) * r * 0.86, Math.sin(w1) * r * 0.86, 0.08 * r], [Math.cos(w0) * r * 0.86, Math.sin(w0) * r * 0.86, -0.08 * r], a % 2 ? 0x59616a : 0x737c86); }
    b.skin(hull([[-r * 0.42, 0.02, 0.02, 0], [0, r * 0.26, r * 0.26, 0]], 8), (px, _y, pz) => pz > -r * 0.22 && px > 0 ? 0xf3f3f3 : 0x2c3036); this.mesh(b, f); this.fans.push({ obj: f, prop: false, i });
  }
  private prop(i: number, r: number, blades: number, spin: number, zOff: number, tip = 0xf2c230, hub = 0.2) {
    const [x, y, z] = this.spec.engines[i].p, g = new Group(); g.position.set(x, y, z + zOff); this.body.add(g); const s = new Shape();
    for (let b = 0; b < blades; b++) { const a = b / blades * 6.283, C = Math.cos(a), S = Math.sin(a), p = (u: number, w: number, d: number): P3 => [C * u - S * w, S * u + C * w, d], cw = r * 0.075;
      s.quad(p(hub, -cw * 0.7, 0.04), p(r * 0.6, -cw, 0.06), p(r * 0.6, cw, -0.06), p(hub, cw * 0.7, -0.04), 0x2c3035); s.quad(p(hub, cw * 0.7, -0.04), p(r * 0.6, cw, -0.06), p(r * 0.6, -cw, 0.06), p(hub, -cw * 0.7, 0.04), 0x24272b);
      s.quad(p(r * 0.6, -cw, 0.06), p(r, -cw * 0.55, 0.03), p(r, cw * 0.55, -0.03), p(r * 0.6, cw, -0.06), (px, py) => Math.hypot(px, py) > r * 0.86 ? tip : 0x2c3035); s.quad(p(r * 0.6, cw, -0.06), p(r, cw * 0.55, -0.03), p(r, -cw * 0.55, 0.03), p(r * 0.6, -cw, 0.06), 0x24272b); }
    const bl = this.mesh(s, g); const sp = new Shape().skin(hull([[-hub * 2.4, 0.01, 0.01, 0], [-hub * 1.3, hub * 0.75, hub * 0.75, 0], [0.12, hub * 1.12, hub * 1.12, 0]], 8), spin); this.mesh(sp, g);
    const d = new Shape(); for (let a = 0; a < 28; a++) { const w = (k: number, rr: number): P3 => [Math.cos(k / 28 * 6.283) * rr, Math.sin(k / 28 * 6.283) * rr, 0]; d.quad(w(a, hub), w(a, r * 0.86), w(a + 1, r * 0.86), w(a + 1, hub), 0x3a3f45); d.quad(w(a, r * 0.86), w(a, r), w(a + 1, r), w(a + 1, r * 0.86), tip); }
    const blur = new Mesh(d.build(), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.16, side: DoubleSide, depthWrite: false })); blur.userData.noShadow = true; g.add(blur); this.fans.push({ obj: g, blur, blades: bl, prop: true, i });
  }
  private flame(p: P3, r: number, L: number) { const s = new Shape(); s.skin(hull([[0, r, r, 0], [L * 0.25, r * 0.85, r * 0.85, 0], [L, 0.02, 0.02, 0]], 9), 0xff9a4a).skin(hull([[0, r * 0.6, r * 0.6, 0], [L * 0.6, 0.02, 0.02, 0]], 8), 0xbfd4ff); const m = new Mesh(s.build(), this.flameMat); m.position.set(...p); m.userData.noShadow = true; m.visible = false; this.body.add(m); this.flames.push(m); }
  /** Row of cabin windows on both sides */
  private windows(R: Ring[], z0: number, z1: number, y: number, step: number, w: number, h: number) {
    const s = new Shape(); for (let z = z0; z < z1; z += step) for (const k of [1, -1]) { const a = (sideAt(R, z, y - h / 2) + 0.012) * k, b = (sideAt(R, z, y + h / 2) + 0.012) * k, q: P3[] = [[a, y - h / 2, z - w / 2], [a, y - h / 2, z + w / 2], [b, y + h / 2, z + w / 2], [b, y + h / 2, z - w / 2]]; k > 0 ? s.quad(q[1], q[0], q[3], q[2], GLASS) : s.quad(q[0], q[1], q[2], q[3], GLASS); }
    this.mesh(s, this.body, this.glass);
  }
  private navLights(tip: P3, tail: P3, beacon: P3[], size = 1) { this.light([tip[0], tip[1], tip[2]], 0x35ff6a, 'nav', 1.5 * size); this.light([-tip[0], tip[1], tip[2]], 0xff3020, 'nav', 1.5 * size); this.light(tail, 0xffffff, 'nav', 1.2 * size); for (const k of [1, -1]) this.light([k * tip[0], tip[1], tip[2] + 0.4], 0xffffff, 'strobe', 4 * size); for (const b of beacon) this.light(b, 0xff2a1a, 'beacon', 3 * size); }

  // ---------------------------------------------------------- airliners
  private airliner(o: { R: Ring[]; n?: number; cock: [z0: number, z1: number, y0: number, y1: number]; win: [number, number, number, number, number, number][]; wing: Station[]; tail: Station[]; fin: Station[]; ail: [number, number]; flapA: [number, number]; flapB?: [number, number]; stripe?: (y: number, z: number) => boolean; winglet?: Station[] }) {
    const L = this.livery, n = o.n ?? 16, R = o.R, tz = o.fin[0].z;
    const s = new Shape(); s.skin(hull(R, n), (x, y, z) => {
      if (z > o.cock[0] && z < o.cock[1] && y > o.cock[2] && y < o.cock[3] && Math.abs(x) > 0.02) return GLASS;
      if (z > tz - (y + 2) * 1.4) return L.tail; return y < R[Math.floor(R.length / 2)][3] - R[Math.floor(R.length / 2)][2] * 0.42 ? L.belly : o.stripe?.(y, z) ? L.accent : L.body; }, true, true); this.mesh(s);
    for (const w of o.win) this.windows(R, ...w);
    const cuts = [{ kind: 'flap', a: o.flapA[0], b: o.flapA[1] }, ...(o.flapB ? [{ kind: 'flap', a: o.flapB[0], b: o.flapB[1] }] : []), { kind: 'ail', a: o.ail[0], b: o.ail[1] }];
    this.wings(o.wing, cuts, (_x, y, _z) => (void y, L.wing));
    if (o.winglet) for (const k of [1, -1]) { const { fixed } = wing(o.winglet, [], L.accent); this.mesh(k > 0 ? fixed : fixed.mirror(), this.wingFlex[k > 0 ? 0 : 1].children[0] as Group); }
    // spoilers: thin panels lying on the wing
    const at = (f: number, u: number, up: number): P3 => { const a = o.wing[0], b = o.wing[1], T = o.wing[2] ?? b, W = o.wing[o.wing.length - 1].x - a.x, x = f * W, i = x < b.x - a.x ? 0 : 1, p = i ? b : a, q = i ? T : b, t = (x - (p.x - a.x)) / (q.x - p.x || 1); return [lerp(p.x, q.x, t), lerp(p.y, q.y, t) + lerp(p.t, q.t, t) * 0.5 + up, lerp(p.z, q.z, t) + u * lerp(p.c, q.c, t)]; };
    for (const k of [1, -1]) { const A = at(o.flapA[0] + 0.1, 0.56, 0), B = at((o.flapB ?? o.flapA)[1] - 0.05, 0.56, 0), C = at((o.flapB ?? o.flapA)[1] - 0.05, 0.72, 0), D = at(o.flapA[0] + 0.1, 0.72, 0); const sh = new Shape().quad(D, C, B, A, 0xb3bac1).quad(A, B, C, D, 0x8a9299), X = new Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]).normalize(), Z = X.clone().cross(new Vector3(0, 1, 0)).normalize(), m = new Matrix4().makeBasis(X, Z.clone().cross(X), Z).setPosition(...A); const p: Surface = { shape: sh.into(m), hinge: m, kind: 'spoil', side: 1 }; this.surface(k > 0 ? p : mirrorSurface(p), this.wingFlex[k > 0 ? 0 : 1].children[0] as Group); }
    this.tailplane(o.tail, L.wing); this.fin(o.fin, L.tail);
  }
  make_b737() {
    const L = this.livery, R: Ring[] = [[-18.9, 0.12, 0.12, -0.75], [-18.4, 0.72, 0.68, -0.68], [-17.3, 1.25, 1.2, -0.45], [-16.2, 1.6, 1.62, -0.2], [-14.6, 1.86, 1.95, -0.02], [-12, 1.88, 2.0, 0], [8, 1.88, 2.0, 0], [11, 1.7, 1.75, 0.22], [14.5, 1.15, 1.15, 0.65], [17.6, 0.5, 0.55, 1.05], [19.2, 0.2, 0.25, 1.2]];
    this.airliner({ R, cock: [-17.6, -16.1, 0.2, 1.3], win: [[-12.8, 10.6, 0.62, 0.52, 0.28, 0.42]], wing: [{ x: 1.4, y: -1.35, z: -4.4, c: 8.4, t: 1.15 }, { x: 5.9, y: -0.95, z: -1.3, c: 5, t: 0.62 }, { x: 16.4, y: 0.05, z: 4.9, c: 1.7, t: 0.22 }], tail: [{ x: 0.6, y: 0.95, z: 13, c: 4, t: 0.4 }, { x: 7.1, y: 1.55, z: 16.9, c: 1.5, t: 0.16 }], fin: [{ x: 0, y: 1.4, z: 10.6, c: 6.4, t: 0.5 }, { x: 0, y: 8.6, z: 16.4, c: 2.1, t: 0.2 }], flapA: [0.03, 0.28], flapB: [0.32, 0.68], ail: [0.72, 0.96], winglet: [{ x: 16.4, y: 0.05, z: 4.9, c: 1.7, t: 0.2 }, { x: 17.1, y: 2.5, z: 6.5, c: 0.75, t: 0.1 }] });
    this.mesh(new Shape().skin([[[0, 1.7, 5], [0, 1.7, 5]], [[0, 1.7, 5], [0, 1.7, 5]]] as P3[][], L.tail));
    for (const i of [0, 1]) this.pod(i, 1.02, 4.4, L.accent, [1.1, 0.6, 3.6, 0.13]);
    this.leg(0, -1.6, 0.36, 0.22, [[-0.22, 0], [0.22, 0]], [1, 0, 0], -1.65, 0.09); for (const i of [1, 2]) this.leg(i, -1.15, 0.56, 0.34, [[-0.42, 0], [0.42, 0]], [0, 0, 1], i === 1 ? 1.5 : -1.5, 0.13);
    this.navLights([17, 1.2, 5.6], [0, 1.2, 19.3], [[0, 2.1, -1], [0, -2.1, 1]]); this.light([0, -2.9, -14.7], 0xfff4dc, 'land', 7); for (const k of [1, -1]) this.light([k * 1.9, -1.2, -4.6], 0xfff4dc, 'land', 8);
  }
  make_a320() {
    const L = this.livery, R: Ring[] = [[-16.9, 0.16, 0.16, -0.55], [-16.4, 0.85, 0.82, -0.5], [-15.3, 1.45, 1.4, -0.32], [-14, 1.8, 1.82, -0.1], [-12.4, 1.96, 2.04, 0], [9, 1.96, 2.04, 0], [12, 1.75, 1.8, 0.25], [15.5, 1.15, 1.2, 0.7], [18.6, 0.5, 0.58, 1.1], [20.4, 0.22, 0.28, 1.25]];
    this.airliner({ R, cock: [-15.9, -14.2, 0.2, 1.3], win: [[-11.2, 11.6, 0.62, 0.53, 0.29, 0.42]], stripe: (y, z) => z > 7 - y * 2, wing: [{ x: 1.5, y: -1.4, z: -3.9, c: 7.6, t: 1.1 }, { x: 6.4, y: -0.9, z: -0.8, c: 4.6, t: 0.6 }, { x: 16.7, y: 0.15, z: 4.9, c: 1.6, t: 0.2 }], tail: [{ x: 0.7, y: 0.95, z: 14, c: 3.8, t: 0.38 }, { x: 6.2, y: 1.45, z: 17.4, c: 1.5, t: 0.16 }], fin: [{ x: 0, y: 1.5, z: 12, c: 5.8, t: 0.5 }, { x: 0, y: 7.9, z: 16.9, c: 2.2, t: 0.2 }], flapA: [0.03, 0.32], flapB: [0.34, 0.76], ail: [0.79, 0.97], winglet: [{ x: 16.7, y: 0.15, z: 4.9, c: 1.6, t: 0.18 }, { x: 17.3, y: 2.6, z: 6.6, c: 0.7, t: 0.1 }] });
    for (const i of [0, 1]) this.pod(i, 1.12, 4.6, L.body, [1.2, 0.6, 3.2, 0.13]);
    this.leg(0, -1.65, 0.38, 0.23, [[-0.25, 0], [0.25, 0]], [1, 0, 0], -1.65, 0.1); for (const i of [1, 2]) this.leg(i, -1.15, 0.58, 0.4, [[-0.46, 0], [0.46, 0]], [0, 0, 1], i === 1 ? 1.5 : -1.5, 0.14);
    this.navLights([17.3, 1.4, 5.8], [0, 1.25, 20.5], [[0, 2.15, 0], [0, -2.15, 1]]); this.light([0, -3, -12.1], 0xfff4dc, 'land', 7); for (const k of [1, -1]) this.light([k * 2, -1.4, -4], 0xfff4dc, 'land', 8);
  }
  make_b747() {
    const L = this.livery, R: Ring[] = [[-32, 0.2, 0.2, -0.9], [-31.2, 1.3, 1.3, -0.8], [-29.4, 2.3, 2.5, -0.2], [-27, 2.95, 3.55, 0.55], [-24.5, 3.2, 3.95, 0.75], [-20, 3.25, 4.05, 0.8], [-9, 3.25, 4.0, 0.75], [-4, 3.25, 3.35, 0.1], [12, 3.25, 3.3, 0.05], [18, 2.95, 3.0, 0.4], [25, 1.9, 2.1, 1.3], [31, 0.8, 1.0, 2.2], [35.5, 0.25, 0.35, 2.6]];
    this.airliner({ R, cock: [-28.8, -26.8, 2.9, 4.2], win: [[-26.5, 21, 0.6, 0.95, 0.42, 0.55], [-24.5, -8, 3.35, 0.95, 0.42, 0.5]], stripe: (y, z) => y < 0.2 && z < 40, wing: [{ x: 2.6, y: -2.2, z: -9.5, c: 16.5, t: 2 }, { x: 11.5, y: -1.2, z: -1.8, c: 9.6, t: 1.1 }, { x: 31, y: 1.4, z: 13.4, c: 3.4, t: 0.4 }], tail: [{ x: 1, y: 2.1, z: 24, c: 8.4, t: 0.8 }, { x: 11, y: 3.2, z: 31, c: 2.6, t: 0.25 }], fin: [{ x: 0, y: 2.8, z: 19.5, c: 12, t: 0.9 }, { x: 0, y: 13.6, z: 30, c: 4, t: 0.35 }], flapA: [0.03, 0.3], flapB: [0.36, 0.66], ail: [0.72, 0.95], winglet: [{ x: 31, y: 1.4, z: 13.4, c: 3.4, t: 0.35 }, { x: 32, y: 3.5, z: 16.2, c: 1.2, t: 0.15 }] });
    for (const i of [0, 1, 2, 3]) this.pod(i, 1.42, 6.6, L.body, [i === 1 || i === 2 ? 2 : 2.2, 0, 5.5, 0.2]);
    this.leg(0, -2.7, 0.62, 0.42, [[-0.45, 0], [0.45, 0]], [1, 0, 0], 1.6, 0.17); for (const i of [1, 2, 3, 4]) this.leg(i, i < 3 ? -2 : -2.8, 0.62, 0.46, [[-0.55, -0.74], [0.55, -0.74], [-0.55, 0.74], [0.55, 0.74]], i < 3 ? [0, 0, 1] : [1, 0, 0], i === 1 ? 1.5 : i === 2 ? -1.5 : -1.5, 0.2);
    this.navLights([31.8, 2.4, 14.6], [0, 2.6, 35.6], [[0, 4, -6], [0, -3.4, 2]], 1.5); this.light([0, -4.3, -24.2], 0xfff4dc, 'land', 10); for (const k of [1, -1]) this.light([k * 3.6, -2, -9.6], 0xfff4dc, 'land', 12);
  }
  make_a380() {
    const L = this.livery, R: Ring[] = [[-33.4, 0.25, 0.25, -1.2], [-32.6, 1.5, 1.6, -1], [-30.8, 2.6, 2.9, -0.4], [-28.3, 3.3, 3.8, 0.1], [-25.5, 3.55, 4.15, 0.2], [14, 3.55, 4.15, 0.2], [20, 3.2, 3.75, 0.7], [28, 2, 2.4, 1.9], [34, 0.8, 1.1, 2.9], [38.8, 0.25, 0.35, 3.3]];
    this.airliner({ R, cock: [-31.4, -29.6, -0.1, 1.5], win: [[-27.5, 22, -0.7, 0.95, 0.4, 0.52], [-25.5, 21, 1.95, 0.95, 0.4, 0.5]], stripe: (y, z) => z > 12 - y * 2.2, wing: [{ x: 2.8, y: -2.6, z: -11.5, c: 19.5, t: 2.6 }, { x: 14, y: -1.2, z: -2.6, c: 11.6, t: 1.35 }, { x: 38.8, y: 2.4, z: 15.6, c: 3.6, t: 0.4 }], tail: [{ x: 1.2, y: 2.4, z: 26, c: 10.5, t: 1 }, { x: 15, y: 4, z: 34.8, c: 3.4, t: 0.3 }], fin: [{ x: 0, y: 3.6, z: 21, c: 14, t: 1.1 }, { x: 0, y: 17.4, z: 32.5, c: 5.2, t: 0.4 }], flapA: [0.03, 0.3], flapB: [0.33, 0.64], ail: [0.68, 0.95], winglet: [{ x: 38.8, y: 2.4, z: 15.6, c: 3.6, t: 0.3 }, { x: 39.4, y: 4, z: 17.6, c: 1.4, t: 0.15 }] });
    for (const i of [0, 1, 2, 3]) this.pod(i, 1.72, 7, L.tail, [2.5, 0.2, 5.8, 0.22]);
    this.leg(0, -3.1, 0.66, 0.45, [[-0.5, 0], [0.5, 0]], [1, 0, 0], 1.6, 0.19); for (const i of [1, 2]) this.leg(i, -2.3, 0.7, 0.5, [[-0.62, -0.86], [0.62, -0.86], [-0.62, 0.86], [0.62, 0.86]], [0, 0, 1], i === 1 ? 1.5 : -1.5, 0.23);
    for (const i of [3, 4]) this.leg(i, -3.3, 0.7, 0.5, [[-0.62, -1.6], [0.62, -1.6], [-0.62, 0], [0.62, 0], [-0.62, 1.6], [0.62, 1.6]], [1, 0, 0], -1.5, 0.23);
    this.navLights([39.2, 3.2, 16.6], [0, 3.3, 39], [[0, 4.4, -4], [0, -4.1, 2]], 1.6); this.light([0, -4.9, -27.2], 0xfff4dc, 'land', 10); for (const k of [1, -1]) this.light([k * 3.9, -2.4, -11.6], 0xfff4dc, 'land', 12);
  }
  make_bizjet() {
    const L = this.livery, R: Ring[] = [[-7.6, 0.06, 0.06, -0.32], [-7.2, 0.3, 0.28, -0.28], [-6.2, 0.56, 0.56, -0.14], [-5.2, 0.7, 0.76, 0], [-4.2, 0.76, 0.86, 0.05], [2.4, 0.76, 0.86, 0.05], [4.4, 0.62, 0.66, 0.22], [6.6, 0.32, 0.36, 0.5], [7.9, 0.12, 0.16, 0.62]];
    this.airliner({ R, n: 14, cock: [-6.1, -4.7, 0.1, 0.72], win: [[-3.6, 1.6, 0.3, 0.72, 0.36, 0.34]], stripe: (y, z) => y < -0.05 && y > -0.35 && z > -5, wing: [{ x: 0.6, y: -0.66, z: -1.2, c: 2.7, t: 0.36 }, { x: 2.6, y: -0.55, z: -0.62, c: 1.95, t: 0.26 }, { x: 8, y: -0.2, z: 0.5, c: 0.85, t: 0.1 }], tail: [{ x: 0.05, y: 3.05, z: 6.6, c: 1.4, t: 0.14 }, { x: 2.7, y: 3.05, z: 7.3, c: 0.8, t: 0.08 }], fin: [{ x: 0, y: 0.6, z: 3.9, c: 3, t: 0.26 }, { x: 0, y: 3.05, z: 6.4, c: 1.7, t: 0.16 }], flapA: [0.04, 0.32], flapB: [0.34, 0.6], ail: [0.64, 0.96] });
    for (const i of [0, 1]) { this.pod(i, 0.42, 2.3, L.body); this.mesh(new Shape().box(Math.sign(this.spec.engines[i].p[0]) * 0.98, 0.5, 3.1, 0.6, 0.12, 1.2, L.body)); }
    this.leg(0, -0.6, 0.2, 0.14, [[0, 0]], [1, 0, 0], 1.6, 0.05); for (const i of [1, 2]) this.leg(i, -0.6, 0.27, 0.17, [[0, 0]], [0, 0, 1], i === 1 ? -1.5 : 1.5, 0.06);
    this.navLights([8.1, -0.18, 0.9], [0, 0.62, 8], [[0, 0.95, -1]], 0.55); for (const k of [1, -1]) this.light([k * 1.2, -0.6, -1.1], 0xfff4dc, 'land', 4);
  }
  make_dash8() {
    const L = this.livery, R: Ring[] = [[-15.8, 0.1, 0.1, -0.5], [-15.3, 0.6, 0.55, -0.42], [-14.3, 1.0, 1.0, -0.25], [-13.1, 1.25, 1.3, -0.05], [-11.5, 1.35, 1.4, 0], [8, 1.35, 1.4, 0], [11.5, 1.05, 1.1, 0.35], [14.5, 0.55, 0.62, 0.75], [16.6, 0.18, 0.22, 0.95]];
    this.airliner({ R, n: 14, cock: [-14.6, -12.8, 0.15, 1.05], win: [[-11, 7.4, 0.45, 0.8, 0.3, 0.4]], stripe: (y, z) => y < 0 && y > -0.7 && z > -13, wing: [{ x: 0.2, y: 1.6, z: -1.6, c: 3.1, t: 0.5 }, { x: 5.2, y: 1.68, z: -1.5, c: 2.9, t: 0.44 }, { x: 14.2, y: 2.05, z: -0.7, c: 1.4, t: 0.16 }], tail: [{ x: 0.1, y: 6.7, z: 13.3, c: 2.2, t: 0.24 }, { x: 4.6, y: 6.7, z: 13.9, c: 1.4, t: 0.14 }], fin: [{ x: 0, y: 1, z: 9.2, c: 5.2, t: 0.45 }, { x: 0, y: 6.7, z: 13, c: 2.6, t: 0.28 }], flapA: [0.04, 0.26], flapB: [0.36, 0.7], ail: [0.74, 0.97] });
    this.mesh(new Shape().box(0, 1.45, 0, 1.9, 0.5, 3.6, L.body));
    for (const i of [0, 1]) { const [x, y, z] = this.spec.engines[i].p; const n: Ring[] = [[z - 0.1, 0.32, 0.36, y - 0.05], [z + 0.6, 0.55, 0.62, y - 0.02], [z + 3, 0.62, 0.85, y - 0.05], [z + 6.4, 0.6, 0.85, y - 0.1], [z + 8.6, 0.22, 0.3, y + 0.4]]; this.mesh(new Shape().skin(hull(n, 10), (_x, py) => py < y - 0.4 ? L.belly : L.body, true, true), (() => { const g = new Group(); g.position.x = x; this.body.add(g); return g; })()); this.prop(i, 2.05, 6, L.accent, -0.15, 0xeeeeee, 0.3); }
    this.leg(0, -1.1, 0.3, 0.18, [[-0.2, 0], [0.2, 0]], [1, 0, 0], 1.6, 0.08); for (const i of [1, 2]) this.leg(i, 0.1, 0.48, 0.28, [[-0.3, 0], [0.3, 0]], [1, 0, 0], -1.6, 0.11);
    this.navLights([14.3, 2.05, -0.1], [0, 0.95, 16.7], [[0, 7.1, 14], [0, -1.45, 0]], 0.9); this.light([0, -2.4, -13.4], 0xfff4dc, 'land', 5); for (const k of [1, -1]) this.light([k * 4.4, 0.1, -3.6], 0xfff4dc, 'land', 6);
  }
  make_concorde() {
    const L = this.livery, R: Ring[] = [[-24.5, 1.15, 1.2, -0.1], [-22.5, 1.38, 1.55, 0], [-19, 1.42, 1.65, 0], [14, 1.42, 1.65, 0], [20, 1.15, 1.3, 0.3], [26, 0.55, 0.62, 0.75], [31, 0.08, 0.1, 1.05]];
    const s = new Shape(); s.skin(hull(R, 14), (x, y, z) => z < -22.6 && z > -24.4 && y > 0.45 ? GLASS : Math.abs(y + 0.15) < 0.32 && Math.abs(x) > 0.7 ? L.accent : L.body, true, true); this.mesh(s); this.windows(R, -19.5, 13, 0.55, 0.62, 0.2, 0.26);
    const nose = new Group(); nose.position.set(0, -0.1, -24.5); this.body.add(nose); this.nose = nose; this.mesh(new Shape().skin(hull([[-7.6, 0.04, 0.04, -0.55], [-6, 0.28, 0.28, -0.45], [-3.4, 0.7, 0.7, -0.25], [0, 1.14, 1.2, 0]], 14), L.body, true), nose);
    // ogival delta
    this.wings([{ x: 1.1, y: -1.05, z: -16.5, c: 32.5, t: 1 }, { x: 3.2, y: -1.05, z: -5.5, c: 21.8, t: 0.85 }, { x: 6.8, y: -1, z: 2.6, c: 14, t: 0.6 }, { x: 11, y: -0.95, z: 9.8, c: 6.6, t: 0.3 }, { x: 12.8, y: -0.95, z: 14, c: 1.8, t: 0.12 }], [{ kind: 'elevon', a: 0.06, b: 0.36, hinge: 0.88 }, { kind: 'elevon', a: 0.62, b: 0.95, hinge: 0.8 }], L.wing);
    this.fin([{ x: 0, y: 1.2, z: 13.5, c: 12, t: 0.6 }, { x: 0, y: 3.8, z: 18.6, c: 7.6, t: 0.45 }, { x: 0, y: 8.9, z: 23.6, c: 3.4, t: 0.2 }], L.tail);
    for (const k of [1, -1]) { this.mesh(new Shape().box(k * 5.3, -1.95, 9.8, 3.9, 1.5, 10.5, 0xe9e9e5).box(k * 4.35, -1.95, 4.4, 1.6, 1.15, 0.4, 0x14171a).box(k * 6.25, -1.95, 4.4, 1.6, 1.15, 0.4, 0x14171a)); for (const e of [4.3, 6.3]) { this.mesh(new Shape().rod([k * e, -1.95, 14.6], [k * e, -1.95, 16.4], 0.72, 0.62, 10, 0x4b5157)); this.flame([k * e, -1.95, 16.3], 0.5, 5); } }
    this.leg(0, -1.3, 0.4, 0.26, [[-0.32, 0], [0.32, 0]], [1, 0, 0], 1.6, 0.12); for (const i of [1, 2]) this.leg(i, -1.2, 0.6, 0.38, [[-0.38, -0.8], [0.38, -0.8], [-0.38, 0.8], [0.38, 0.8]], [0, 0, 1], i === 1 ? -1.5 : 1.5, 0.15);
    this.navLights([12.7, -0.9, 14.6], [0, 1.05, 31.2], [[0, 1.7, -2], [0, -1.7, 2]], 1.1); this.light([0, -3, -17], 0xfff4dc, 'land', 7); for (const k of [1, -1]) this.light([k * 2.2, -1.2, -8], 0xfff4dc, 'land', 8);
  }
  // ---------------------------------------------------------- the small ones
  make_c172() {
    const L = this.livery, R: Ring[] = [[-2.2, 0.36, 0.34, 0.08, 1.3], [-1.9, 0.46, 0.44, 0.05, 1.3], [-0.95, 0.54, 0.52, 0.02, 1.4], [-0.35, 0.56, 0.78, 0.25, 1.5], [0.15, 0.56, 0.86, 0.32, 1.5], [1.15, 0.54, 0.84, 0.3, 1.5], [2.1, 0.4, 0.5, 0.24, 1.3], [5.3, 0.12, 0.18, 0.3], [5.7, 0.05, 0.1, 0.32]];
    const s = new Shape(); s.skin(hull(R, 12), (_x, y, z) => y < -0.18 ? L.belly : Math.abs(y + 0.02) < 0.16 && z > -2 ? L.accent : L.body, true, true); this.mesh(s);
    const g = new Shape(); // cabin glass
    g.quad([-0.5, 0.42, -0.86], [0.5, 0.42, -0.86], [0.46, 1.04, -0.12], [-0.46, 1.04, -0.12], GLASS);
    for (const k of [1, -1]) { const q: P3[][] = [[[k * 0.575, 0.42, -0.62], [k * 0.575, 0.42, 0.42], [k * 0.55, 0.98, 0.42], [k * 0.52, 0.98, -0.18]], [[k * 0.575, 0.42, 0.5], [k * 0.565, 0.42, 1.25], [k * 0.54, 0.96, 1.15], [k * 0.55, 0.98, 0.5]]]; for (const p of q) k > 0 ? g.quad(p[1], p[0], p[3], p[2], GLASS) : g.quad(p[0], p[1], p[2], p[3], GLASS); }
    g.quad([0.36, 0.62, 2.05], [-0.36, 0.62, 2.05], [-0.42, 1.06, 1.28], [0.42, 1.06, 1.28], GLASS); this.mesh(g, this.body, this.glass);
    const wp = (x: number, _y: number, _z: number) => Math.abs(x) > 4.8 ? L.accent : L.wing;
    this.wings([{ x: 0, y: 1.16, z: -0.62, c: 1.65, t: 0.24 }, { x: 2.6, y: 1.22, z: -0.62, c: 1.65, t: 0.24 }, { x: 5.5, y: 1.3, z: -0.42, c: 1.15, t: 0.15 }], [{ kind: 'flap', a: 0.1, b: 0.5 }, { kind: 'ail', a: 0.53, b: 0.96 }], wp);
    for (const k of [1, -1]) this.mesh(new Shape().rod([k * 0.5, -0.32, -0.05], [k * 2.5, 1.14, -0.05], 0.045, 0.045, 5, L.body));
    this.tailplane([{ x: 0.05, y: 0.3, z: 4.5, c: 1.25, t: 0.12 }, { x: 1.72, y: 0.3, z: 4.75, c: 0.85, t: 0.08 }], L.wing); this.fin([{ x: 0, y: 0.35, z: 4, c: 1.7, t: 0.12 }, { x: 0, y: 1.9, z: 5, c: 0.85, t: 0.08 }], (_x, y) => y > 1.1 ? L.accent : L.tail);
    this.mesh(new Shape().box(0, -0.3, -2, 0.3, 0.16, 0.5, DARK).box(0.27, 0.12, -2.24, 0.22, 0.14, 0.05, DARK).box(-0.27, 0.12, -2.24, 0.22, 0.14, 0.05, DARK)); this.prop(0, 0.95, 2, L.body, -0.02, 0xf2c230, 0.14);
    this.leg(0, -0.3, 0.19, 0.13, [[0, 0]], [1, 0, 0], 0, 0.035, false, true); for (const i of [1, 2]) { this.leg(i, -0.9, 0.21, 0.16, [[0, 0]], [0, 0, 1], 0, 0.03, false, true); const k = i === 1 ? -1 : 1; this.mesh(new Shape().rod([k * 0.42, -0.38, 0.4], [k * 1.24, -1.06, 0.42], 0.055, 0.04, 5, L.body)); }
    this.navLights([5.5, 1.3, 0.1], [0, 0.3, 5.75], [[0, 1.98, 5.5]], 0.4); this.light([-3.4, 1.18, -0.62], 0xfff4dc, 'land', 2.4);
  }
  make_spitfire() {
    const L = this.livery, camo = (x: number, y: number, z: number) => y < -0.2 ? L.belly : Math.sin(x * 1.3 + z * 0.9 + Math.sin(z * 1.7) * 1.2) > 0.15 ? L.accent : L.body;
    const R: Ring[] = [[-3.05, 0.34, 0.34, 0.02], [-2.5, 0.42, 0.5, 0], [-1.2, 0.46, 0.58, 0], [0.2, 0.48, 0.66, 0.05], [1.4, 0.46, 0.64, 0.08], [2.6, 0.36, 0.5, 0.1], [4.6, 0.17, 0.26, 0.14], [5.7, 0.06, 0.1, 0.18]];
    this.mesh(new Shape().skin(hull(R, 12), (x, y, z) => z > 3.3 && z < 3.7 ? 0xbfc9c4 : z < -2.9 ? DARK : camo(x, y, z), true, true)); this.mesh(new Shape().skin(hull([[0.05, 0.02, 0.02, 0.72], [0.4, 0.29, 0.34, 0.7], [1.15, 0.3, 0.4, 0.7], [1.75, 0.25, 0.3, 0.62], [2.6, 0.03, 0.04, 0.55]], 8), GLASS), this.body, this.glass);
    const st: Station[] = []; for (let i = 0; i <= 7; i++) { const f = i / 7, x = 0.35 + f * 5.2, e = Math.sqrt(Math.max(0.012, 1 - f * f * 0.985)); st.push({ x, y: -0.42 + f * 0.5, z: -0.95 + (1 - e) * 0.75, c: 2.55 * e, t: 0.36 * e + 0.02 }); }
    this.wings(st, [{ kind: 'flap', a: 0.08, b: 0.5 }, { kind: 'ail', a: 0.54, b: 0.9 }], (x, y, z) => { const top = camo(x, 1, z); return y < -0.45 + Math.abs(x) * 0.096 ? L.belly : Math.hypot(Math.abs(x) - 4, z + 0.05) < 0.42 ? 0x8c2b2b : Math.hypot(Math.abs(x) - 4, z + 0.05) < 0.75 ? 0x23365e : top; });
    this.tailplane([{ x: 0.08, y: 0.32, z: 4.2, c: 1.25, t: 0.12 }, { x: 1.1, y: 0.33, z: 4.35, c: 0.95, t: 0.09 }, { x: 1.6, y: 0.34, z: 4.65, c: 0.5, t: 0.05 }], L.body, 0.02, 0.98); this.fin([{ x: 0, y: 0.25, z: 4.2, c: 1.5, t: 0.12 }, { x: 0, y: 1.1, z: 4.55, c: 1.1, t: 0.09 }, { x: 0, y: 1.5, z: 4.85, c: 0.55, t: 0.05 }], L.tail, 0.02, 0.98);
    for (const k of [1, -1]) { for (let i = 0; i < 6; i++) this.mesh(new Shape().rod([k * 0.42, 0.22, -2.45 + i * 0.26], [k * 0.52, 0.2, -2.3 + i * 0.26], 0.05, 0.05, 5, 0x5a4a3e)); for (const x of [2.2, 3]) this.mesh(new Shape().rod([k * x, -0.24, -0.85], [k * x, -0.24, -1.5], 0.04, 0.035, 5, DARK)); this.mesh(new Shape().box(k * 1.5, -0.5, 0.5, 0.5, 0.22, 0.9, L.belly)); }
    this.prop(0, 1.6, 4, 0x1f2226, -0.08, 0xf2c230, 0.3); this.leg(0, -0.12, 0.13, 0.09, [[0, 0]], [1, 0, 0], 1.4, 0.03); for (const i of [1, 2]) this.leg(i, -0.4, 0.3, 0.17, [[0, 0]], [0, 0, 1], i === 1 ? -1.45 : 1.45, 0.05);
    this.navLights([5.5, 0.1, 0.1], [0, 0.2, 5.8], [], 0.4); this.light([2, -0.5, -0.8], 0xfff4dc, 'land', 2);
  }
  make_f16() {
    const L = this.livery, R: Ring[] = [[-9.2, 0.02, 0.02, -0.05], [-8.2, 0.24, 0.22, -0.02], [-6.6, 0.44, 0.42, 0.05], [-5, 0.55, 0.56, 0.1], [-3.4, 0.6, 0.66, 0.1], [-1.4, 0.75, 0.7, 0.05], [1, 0.95, 0.72, 0], [4, 0.85, 0.7, 0], [5.6, 0.62, 0.62, 0]];
    this.mesh(new Shape().skin(hull(R, 12), (_x, y, z) => z < -7.4 ? 0x59636d : y < -0.25 ? L.belly : L.body)); this.mesh(new Shape().skin(hull([[-6.2, 0.03, 0.03, 0.42], [-5.4, 0.33, 0.36, 0.52], [-4.2, 0.42, 0.62, 0.55], [-3.1, 0.4, 0.58, 0.55], [-1.6, 0.18, 0.2, 0.62]], 10), 0x2b2a22), this.body, this.glass);
    this.mesh(new Shape().skin(hull([[-1.2, 0.2, 0.2, 0.62], [0.5, 0.26, 0.3, 0.6], [3.6, 0.16, 0.2, 0.7]], 8), L.body, true, true)); this.mesh(new Shape().skin(hull([[-3.7, 0.55, 0.34, -0.85], [-2, 0.62, 0.42, -0.8], [1.5, 0.6, 0.4, -0.6], [3, 0.2, 0.2, -0.4]], 10), L.belly, false, true).fan(hull([[-3.62, 0.5, 0.29, -0.85]], 10)[0], 0x0c0e10, false));
    // blended strakes, then the wing
    for (const k of [1, -1]) { const s = new Shape(), q: P3[] = [[0.5, 0.05, -4.6], [0.75, 0.05, -4.2], [1.35, 0.04, -1.2], [0.7, 0.05, -1.2]]; s.quad(q[3], q[2], q[1], q[0], L.wing).quad(q[0], q[1], q[2], q[3], L.belly); this.mesh(k > 0 ? s : s.mirror()); }
    this.wings([{ x: 0.7, y: 0.03, z: -1.6, c: 5.1, t: 0.24 }, { x: 4.85, y: 0.03, z: 1.6, c: 1.2, t: 0.07 }], [{ kind: 'flaperon', a: 0.04, b: 0.72, hinge: 0.79 }], L.wing, false); for (const k of [1, -1]) this.mesh(new Shape().rod([k * 4.92, 0.03, 0.3], [k * 4.92, 0.03, 3.1], 0.07, 0.07, 6, 0xe5e8ea).rod([k * 4.92, 0.03, 0], [k * 4.92, 0.03, 0.3], 0.01, 0.07, 6, 0x59636d));
    const { fixed } = wing([{ x: 0, y: 0, z: 0, c: 2.6, t: 0.12 }, { x: 2.1, y: -0.12, z: 1.6, c: 1, t: 0.05 }], [], L.wing); const hinge = new Matrix4().setPosition(0.75, -0.02, 5.2), mv = new Shape().add(fixed, new Matrix4().makeTranslation(0, 0, -1.1)), p: Surface = { shape: mv, hinge, kind: 'stab', side: 1 }; this.surface(p); this.surface(mirrorSurface(p));
    this.fin([{ x: 0, y: 0.7, z: 1.9, c: 3.9, t: 0.2 }, { x: 0, y: 3.4, z: 4.6, c: 1.5, t: 0.08 }], (_x, y) => y > 2.8 ? L.accent : L.tail); for (const k of [1, -1]) this.mesh(new Shape().tri([k * 0.45, -0.6, 3.4], [k * 0.75, -1.25, 4.4], [k * 0.45, -0.6, 4.6], L.belly).tri([k * 0.45, -0.6, 4.6], [k * 0.75, -1.25, 4.4], [k * 0.45, -0.6, 3.4], L.belly));
    this.mesh(new Shape().skin(hull([[5.6, 0.62, 0.62, 0], [6.6, 0.46, 0.46, 0]], 12), 0x4b5157).skin(hull([[6.6, 0.44, 0.44, 0], [5.4, 0.55, 0.55, 0]], 12), 0x22262a).fan(hull([[5.5, 0.55, 0.55, 0]], 12)[0], 0x15110f, true)); this.flame([0, 0, 6.4], 0.42, 5.5);
    this.leg(0, -0.95, 0.24, 0.17, [[0, 0]], [1, 0, 0], -1.55, 0.06); for (const i of [1, 2]) this.leg(i, -0.75, 0.33, 0.22, [[0, 0]], [1, 0, 0], 1.45, 0.07);
    this.navLights([4.95, 0.05, 2.8], [0, 0.72, 6.6], [[0, 3.5, 5.6]], 0.5); this.light([0, -1.2, -3.4], 0xfff4dc, 'land', 3);
  }

  // ---------------------------------------------------------- animation
  private t = 0;
  /** ac may be null for a parked display model */
  pose(ac: Moves | null, dt: number, night: number, opt: { gear?: number; flap?: number; n?: number } = {}) {
    this.t += dt; const s = this.spec, gear = ac ? ac.gear : opt.gear ?? 1, flap = ac ? ac.flap : opt.flap ?? 0, sp = ac?.spoiler ?? 0, sf = ac?.surf ?? { pitch: 0, roll: 0, yaw: 0 };
    const fk = Math.min(s.flaps.length - 1, flap * (s.flaps.length - 1)), i0 = Math.floor(fk), deg = lerp(s.flaps[i0].deg, s.flaps[Math.min(i0 + 1, s.flaps.length - 1)].deg, fk - i0) / 57.3;
    for (const m of this.moving) {
      let a = 0, back = 0, down = 0; const k = m.side;
      if (m.kind === 'flap') { a = deg; back = flap * 0.4 * (s.kind === 'airliner' ? s.c / 4 : 0.25); down = flap * 0.12 * (s.kind === 'airliner' ? s.c / 4 : 0.3); }
      else if (m.kind === 'ail') a = -sf.roll * k * -0.35 * -1; else if (m.kind === 'flaperon') a = deg - sf.roll * k * 0.35; else if (m.kind === 'elev') a = -sf.pitch * 0.42; else if (m.kind === 'stab') a = -sf.pitch * 0.35 + -sf.roll * k * 0.12;
      else if (m.kind === 'elevon') a = -sf.pitch * 0.3 - sf.roll * k * 0.25; else if (m.kind === 'rud') a = -sf.yaw * 0.42; else if (m.kind === 'spoil') a = -Math.max(sp, clamp(sf.roll * k - 0.35, 0, 1) * 0.35) * 0.95;
      m.obj.matrix.copy(m.base).multiply(m4.makeTranslation(0, -down, back)).multiply(m4.makeRotationX(a)); m.obj.matrixWorldNeedsUpdate = true;
    }
    for (const l of this.legs) {
      const g = smooth(0, 1, gear), out = ac?.collapsed ? 0 : g; l.pivot.quaternion.setFromAxisAngle(l.axis, (1 - out) * l.angle); l.pivot.visible = !(s.retract && out < 0.02);
      const sq = ac ? ac.squash[l.wheel] : 0.1; l.slide.position.y = sq; if (l.steer) l.slide.rotation.y = ac ? -ac.steer * (s.wheels[l.wheel].p[2] > 0 ? -1 : 1) : 0;
      if (ac) for (const w of l.wheels) w.rotation.x = -ac.spin / l.len;
    }
    for (const f of this.fans) {
      const n = ac ? ac.n[f.i] : opt.n ?? 0, w = f.prop ? n * 62 : n * 48; f.obj.rotation.z -= Math.min(w * dt, 1.9);
      if (f.blur) { const k = smooth(0.12, 0.3, n); f.blur.visible = k > 0.02; (f.blur.material as MeshBasicMaterial).opacity = k * 0.2; f.blades!.visible = k < 0.75; }
    }
    for (const r of this.sleeves) r.obj.position.z = r.z * 1.4 * (ac?.reverser ?? 0);
    if (this.nose) this.nose.rotation.x = -(ac?.droop ?? (opt.gear ? 0.4 : 0)) * 0.21;
    const b = ac?.burner ?? 0; for (const f of this.flames) { f.visible = b > 0.03; f.scale.set(1, 1, b * (0.85 + 0.2 * Math.sin(this.t * 61) + 0.1 * Math.sin(this.t * 97))); }
    const lift = ac ? clamp(ac.load, -1, 4) * (ac.anyWheel ? 0.15 : 1) : 0; for (const w of this.wingFlex) w.rotation.z = (w.userData.side as number) * (lift - 0.4) * (s.b > 25 ? 0.026 : 0.008);
    const on = ac ? (ac.crashed ? 0 : 1) : 0.6, low = !ac || (gear > 0.9 && ac.agl < 900) ? 1 : 0;
    for (const l of this.lights) {
      let k = 0; if (l.kind === 'nav') k = 0.35 + night * 0.65; else if (l.kind === 'strobe') { const p = this.t % 1.15; k = p < 0.05 || (p > 0.13 && p < 0.18) ? 0.6 + night * 0.7 : 0; } else if (l.kind === 'beacon') k = Math.max(0, Math.sin(this.t * 5.2)) ** 6 * (0.5 + night * 0.6); else k = low * (0.35 + night * 0.65) * (ac ? 1 : 0);
      l.s.visible = k * on > 0.01; (l.s.material as SpriteMaterial).opacity = Math.min(1, k * on); l.s.scale.setScalar(l.size * (0.6 + 0.5 * k));
    }
  }
  /** World-space spots where the landing gear touches, for tyre smoke */
  wheelSpots(): Vector3[] { return this.legs.filter(l => !l.steer).map(l => l.wheels[0].getWorldPosition(new Vector3()).add(v3.set(0, -l.len, 0))); }
  dispose() { this.root.traverse(o => { const m = o as Mesh; if (m.isMesh) m.geometry.dispose(); }); this.paint.dispose(); this.glass.dispose(); }
}
type P2 = [number, number];
export { Color, q4 };

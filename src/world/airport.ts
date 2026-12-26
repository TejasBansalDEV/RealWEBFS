/** Draws an airport: runways, markings, taxiways, terminal, tower, parked aircraft and lights. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, Points, ShaderMaterial, Matrix4 } from 'three';
import { Shape, hull, wing, type P3 } from '../planes/geo';
import { hash, rng } from '../geo';
import type { Airport, Runway } from './data';
import { U, atmos } from './light';

// 3x5 block digits, one string of rows each
const GLYPH: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'], '1': ['.#.', '##.', '.#.', '.#.', '###'], '2': ['###', '..#', '###', '#..', '###'], '3': ['###', '..#', '.##', '..#', '###'], '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'], '6': ['###', '#..', '###', '#.#', '###'], '7': ['###', '..#', '..#', '.#.', '.#.'], '8': ['###', '#.#', '###', '#.#', '###'], '9': ['###', '#.#', '###', '..#', '###'],
  L: ['#..', '#..', '#..', '#..', '###'], R: ['##.', '#.#', '##.', '#.#', '#.#'], C: ['###', '#..', '#..', '#..', '###'],
};
export interface Box { x: number; y: number; w: number; d: number; h: number; c: number; s: number }
export interface Layout { rw: Runway; side: number; mid: number; taxi: number; apron: number; depth: number; half: number; size: number }

/** Finds room beside the main runway for the terminal */
export function layout(a: Airport): Layout {
  let best: Layout | null = null, bs = -1e9;
  const order = [...a.rw].sort((p, q) => q.len - p.len), size = order[0].len > 2700 ? 2 : order[0].len > 1900 ? 1 : 0;
  const taxi = 135, apron = taxi + 28, depth = [110, 170, 250][size], half = [130, 240, 400][size];
  for (const rw of order) for (const side of [1, -1]) for (const f of [0.5, 0.36, 0.64, 0.25, 0.75]) {
    const mid = rw.len * f; if (mid - half < 60 || mid + half > rw.len - 60) continue;
    let room = 1e9;
    for (const s of [-half, 0, half]) for (const t of [apron, apron + depth, apron + depth + 130]) {
      const x = rw.x1 + rw.ux * (mid + s) - rw.uy * t * side, y = rw.y1 + rw.uy * (mid + s) + rw.ux * t * side;
      for (const o of a.rw) if (o !== rw) { const q = (x - o.x1) * o.ux + (y - o.y1) * o.uy, k = Math.abs(-(x - o.x1) * o.uy + (y - o.y1) * o.ux), e = Math.max(0, -q, q - o.len); room = Math.min(room, Math.hypot(e, k)); }
    }
    const score = Math.min(room, 260) * 4 + rw.len * 0.05 - Math.abs(f - 0.5) * 120; if (score > bs) { bs = score; best = { rw, side, mid, taxi, apron, depth, half, size }; }
  }
  return best ?? { rw: order[0], side: 1, mid: order[0].len / 2, taxi, apron, depth: 110, half: Math.min(130, order[0].len * 0.3), size: 0 };
}

let parked: Shape[] | null = null;
function parkedPlane(k: number): Shape {
  parked ??= [0xd8432b, 0x243b7a, 0x0f7173, 0xf2832b, 0x2f8f5b, 0x6a3d7c].map(c => {
    const s = new Shape(); s.skin(hull([[-18, 0.3, 0.3, 3.1], [-16, 1.6, 1.6, 3.5], [-13, 1.95, 2, 3.7], [9, 1.95, 2, 3.7], [18.5, 0.3, 0.4, 4.8]], 8), (_x, y, z) => z < -14 && z > -16.4 && y > 4 ? 0x1b2733 : z > 9 && y > 4 ? c : 0xf4f4f1, true, true);
    const w = wing([{ x: 1.4, y: 2.6, z: -4, c: 7.6, t: 1 }, { x: 16.5, y: 3.8, z: 5, c: 1.7, t: 0.2 }], [], 0xc7ccd1).fixed, t = wing([{ x: 0.5, y: 4.6, z: 13, c: 3.8, t: 0.35 }, { x: 6.4, y: 5, z: 17, c: 1.5, t: 0.15 }], [], 0xc7ccd1).fixed;
    s.add(w).add(w.mirror()).add(t).add(t.mirror()).add(wing([{ x: 0, y: 5, z: 11, c: 6, t: 0.5 }, { x: 0, y: 12, z: 16.4, c: 2.2, t: 0.2 }], [], c).fixed);
    for (const q of [1, -1]) s.rod([q * 5.6, 2, -5], [q * 5.6, 2.1, -1], 1.05, 0.7, 8, c).box(q * 3, 0.7, 1, 0.5, 1.4, 0.9, 0x1b1c1f); s.box(0, 0.7, -12, 0.4, 1.4, 0.7, 0x1b1c1f); return s;
  });
  return parked[k % parked.length];
}

/** Lights drawn as points that keep a minimum size, so runways sparkle from far away */
class Lamps {
  p: number[] = []; c: number[] = []; k: number[] = [];
  /** kind: 0 dim by day, 1 always bright, 2+ is a glidepath light set to (kind-2)/100 slope */
  add(x: number, y: number, h: number, r: number, g: number, b: number, size: number, kind = 0) { this.p.push(x, h, -y); this.c.push(r, g, b); this.k.push(size, kind); }
  build() {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('tint', new BufferAttribute(new Float32Array(this.c), 3)); g.setAttribute('info', new BufferAttribute(new Float32Array(this.k), 2));
    lampMat ??= new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...U, uPx: LAMP_PX },
      vertexShader: `attribute vec3 tint; attribute vec2 info; uniform float uPx, uNight; varying vec3 vT; varying float vA;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vec4 mv = viewMatrix * w; gl_Position = projectionMatrix * mv; float d = length(mv.xyz);
          float day = info.y > 1.5 ? 0.9 : info.y > 0.5 ? 0.42 : 0.06; vA = mix(day, 1.0, uNight) * smoothstep(16000.0, 7000.0, d); vT = tint;
          if (info.y > 1.5) { vec3 e = cameraPosition - w.xyz; float s = e.y / max(length(e.xz), 1.0); vT = s > (info.y - 2.0) / 100.0 ? vec3(1.0, 0.95, 0.85) : vec3(1.0, 0.08, 0.04); vA *= 1.4; }
          float px = info.x * uPx / max(d, 1.0); gl_PointSize = clamp(px, 1.6, 40.0) * mix(1.4, 2.3, uNight); vA *= clamp(px / 1.6 + 0.35, 0.35, 1.0); gl_Position.z -= 0.0002 * gl_Position.w; }`,
      fragmentShader: `varying vec3 vT; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, r); gl_FragColor = vec4(vT * (0.6 + a), vA * a * a);
        #include <colorspace_fragment>
      }`,
    });
    const m = new Points(g, lampMat); m.frustumCulled = false; m.renderOrder = 5; return m;
  }
}
let lampMat: ShaderMaterial | null = null; export const LAMP_PX = { value: 800 };
let flat: MeshLambertMaterial | null = null, solid: MeshLambertMaterial | null = null, glassy: MeshLambertMaterial | null = null;
export const materials = () => {
  flat ??= atmos(new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -12, depthWrite: false }), { key: 'flat' });
  solid ??= atmos(new MeshLambertMaterial({ vertexColors: true, flatShading: true }), { key: 'solid' });
  glassy ??= atmos(new MeshLambertMaterial({ vertexColors: true, flatShading: true }), { key: 'glassy', fragment: [['#include <tonemapping_fragment>', 'gl_FragColor.rgb += vec3(1.0, 0.72, 0.4) * uNight * 0.75 + skyColor(reflect(-normalize(vEye), normalize(cross(dFdx(vEye), dFdy(vEye))))) * 0.0; gl_FragColor.rgb = mix(gl_FragColor.rgb, uHor, 0.18 * (1.0 - uNight));\n#include <tonemapping_fragment>']] });
  return { flat, solid, glassy };
};

export function buildAirport(a: Airport, windDir = 0): { group: Group; boxes: Box[] } {
  const g = new Group(), F = new Shape(), S = new Shape(), W = new Shape(), Lp = new Lamps(), boxes: Box[] = [], r = rng(a.i * 977 + 5), L = layout(a), mat = materials();
  const H = 0.05;
  // helpers in runway coordinates: s along, t to the left
  const at = (w: Runway, s: number, t: number, h = H): P3 => [w.x1 + w.ux * s - w.uy * t, h, -(w.y1 + w.uy * s + w.ux * t)];
  const rect = (w: Runway, s0: number, s1: number, t0: number, t1: number, c: number) => { F.quad(at(w, s0, t1), at(w, s0, t0), at(w, s1, t0), at(w, s1, t1), c); };
  const jit = (c: number, k: number) => { const f = 1 + (r() - 0.5) * k; const q = (n: number) => Math.min(255, Math.max(0, Math.round(((c >> n) & 255) * f))); return (q(16) << 16) | (q(8) << 8) | q(0); };
  const strip = (w: Runway, s0: number, s1: number, t0: number, t1: number, c: number, step: number, k = 0.07) => { const n = Math.max(1, Math.round((s1 - s0) / step)); for (let i = 0; i < n; i++) rect(w, s0 + (s1 - s0) * i / n, s0 + (s1 - s0) * (i + 1) / n, t0, t1, jit(c, k)); };

  // ---------------------------------------------- taxiways and apron first, runways over them
  const { rw, side } = L, n0 = 30, n1 = rw.len - 30, T = (t: number) => t * side, band = (s0: number, s1: number, t0: number, t1: number, c: number, step = 60) => strip(rw, s0, s1, Math.min(T(t0), T(t1)), Math.max(T(t0), T(t1)), c, step);
  band(n0 - 11, n1 + 11, L.taxi - 11.5, L.taxi + 11.5, 0x777c7e);
  const links = [n0, rw.len * 0.3, L.mid - 60, L.mid + 60, rw.len * 0.7, n1];
  for (const s of links) band(s - 11, s + 11, 0, L.taxi, 0x777c7e, 40);
  band(L.mid - L.half, L.mid + L.half, L.taxi, L.apron + L.depth, 0xb4b6b0, 50);
  for (let s = L.mid - L.half + 50; s < L.mid + L.half - 10; s += 50) rect(rw, s - 0.4, s + 0.4, Math.min(T(L.apron), T(L.apron + L.depth)), Math.max(T(L.apron), T(L.apron + L.depth)), 0x7f817e);
  const Y = 0xe3b22c; rect(rw, n0, n1, T(L.taxi) - 0.5, T(L.taxi) + 0.5, Y); for (const s of links) rect(rw, s - 0.5, s + 0.5, Math.min(0, T(L.taxi)), Math.max(0, T(L.taxi)), Y);

  for (const w of a.rw) {
    const h = w.w / 2, WH = 0xf1f0ea; strip(w, -60, w.len + 60, -h - 7, h + 7, 0x868a8b, 90, 0.05); strip(w, 0, w.len, -h, h, 0x5d6266, 45, 0.08);
    for (const e of [0, 1]) { // tyre marks where people land
      const q = (s: number) => e ? w.len - s : s, bar = (s0: number, s1: number, t0: number, t1: number, c = WH) => rect(w, Math.min(q(s0), q(s1)), Math.max(q(s0), q(s1)), t0, t1, c);
      for (const t of [-6, 6]) for (let k = 0; k < 6; k++) bar(260 + k * 75, 335 + k * 75, t - 2.6 + (k % 2) * 0.6, t + 2.6 - (k % 3) * 0.5, jit(0x44484c, 0.12));
      const m = Math.max(3, Math.round(h / 3.4)); for (let k = 0; k < m; k++) for (const sg of [1, -1]) { const t = sg * (1.8 + k * (h - 3) / m); bar(8, 40, Math.min(t, t + sg * 1.9), Math.max(t, t + sg * 1.9)); }
      for (const sg of [1, -1]) { bar(310, 360, sg * h * 0.42 - h * 0.14, sg * h * 0.42 + h * 0.14); if (w.len > 1700) for (const [s, n] of [[160, 3], [460, 2], [610, 1]]) for (let k = 0; k < n; k++) { const t = sg * (h * 0.3 + k * 3); bar(s, s + 23, Math.min(t, t + sg * 1.8), Math.max(t, t + sg * 1.8)); } }
      // runway number, readable on approach
      const id = (e ? w.b : w.a).toUpperCase(), num = id.replace(/[^0-9]/g, '').padStart(2, '0'), let1 = id.replace(/[^LRC]/g, ''), px = Math.min(3.1, h / 7.5);
      const text = (str: string, s0: number) => [...str].forEach((ch, i) => { const G = GLYPH[ch]; if (!G) return; const tw = str.length * 4 - 1; G.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '#') return; const across = ((i * 4 + x) - tw / 2) * px, up = s0 + (4 - y) * px * 1.5; const t0 = e ? across : -across - px; bar(up, up + px * 1.5, t0, t0 + px); })); });
      if (let1) { text(let1, 50); text(num, 50 + px * 9); } else text(num, 52);
    }
    for (let s = 150; s < w.len - 150; s += 50) rect(w, s, s + 30, -0.45, 0.45, WH); for (const sg of [1, -1]) rect(w, 0, w.len, sg * (h - 1.6) - 0.45, sg * (h - 1.6) + 0.45, WH);
    // lights
    const lamp = (s: number, t: number, c: [number, number, number], z: number, k = 0, hh = 0.5) => { const p = at(w, s, t, hh); Lp.add(p[0], -p[2], hh, ...c, z, k); };
    for (let s = 0; s <= w.len; s += 60) for (const sg of [1, -1]) lamp(s, sg * (h + 2), s > w.len - 600 || s < 600 ? [1, 0.86, 0.6] : [1, 0.95, 0.85], 1.5);
    for (let s = 30; s < w.len; s += 30) lamp(s, 0, [0.8, 0.85, 0.9], 0.8);
    for (const e of [0, 1]) { const q = (s: number) => e ? w.len - s : s, sg0 = e ? -1 : 1;
      for (let k = -h; k <= h + 0.1; k += h / 7) { lamp(q(-3), k, [0.2, 1, 0.45], 1.8, 1); lamp(q(1), k, [1, 0.15, 0.1], 1.1); }
      for (let d = 30; d <= 720; d += 30) for (const k of d % 150 === 0 ? [-12, -8, -4, 0, 4, 8, 12] : [-1.5, 0, 1.5]) lamp(q(-d), k, [1, 0.97, 0.9], 2, 1, 1);
      [2.6, 3.0, 3.35, 3.8].forEach((deg, i) => lamp(q(320), sg0 * (h + 16 + (3 - i) * 9), [1, 1, 1], 4.2, 2 + Math.tan(deg / 57.3) * 100, 1));
      for (let i = 0; i < 4; i++) { const p = at(w, q(320), sg0 * (h + 16 + i * 9), 0.4); S.box(p[0], 0.4, p[2], 1.6, 0.8, 1.6, 0xe06b2a); }
    }
  }
  for (let s = n0; s < n1; s += 60) for (const e of [1, -1]) { const p = at(rw, s, T(L.taxi) + e * 12, 0.4); Lp.add(p[0], -p[2], 0.4, 0.15, 0.35, 1, 1); }

  // ---------------------------------------------- buildings, in a frame facing the runway
  const ang = Math.atan2(rw.uy, rw.ux), O = at(rw, L.mid, T(L.apron + L.depth), 0), M = new Matrix4().makeRotationY(ang).setPosition(O[0], 0, O[2]); // local x along the runway
  const out = -side; // local z: positive is north side flipped, so "away from runway" = z * out
  const B = new Shape(), G2 = new Shape();
  const box = (x: number, z: number, w: number, d: number, h: number, c: number, top = c, y0 = 0) => { B.box(x, y0 + h / 2, z * out, w, h, d, c, top); if (y0 < 5 && h > 4) { const px = O[0] + Math.cos(ang) * x + Math.sin(ang) * z * out, pz = O[2] - Math.sin(ang) * x + Math.cos(ang) * z * out; boxes.push({ x: px, y: -pz, w, d, h: y0 + h, c: Math.cos(ang), s: Math.sin(ang) }); } };
  const glass = (x: number, z: number, w: number, d: number, h: number, y0: number) => G2.box(x, y0 + h / 2, z * out, w, h, d, 0x4d7185);
  const tint = [0xc65b3c, 0x2f7f86, 0xd49a2e, 0x44618f, 0x8b4a5e, 0x4f8757][Math.floor(hash(a.i, 3) * 6)], wall = [0xe9e4d8, 0xdfe3e4, 0xe8dcc6][Math.floor(hash(a.i, 9) * 3)];
  const planeAt = (x: number, z: number, turn: number) => { const m = new Matrix4().makeRotationY(turn).setPosition(x, 0.1, z * out); B.add(parkedPlane(Math.floor(r() * 6)), m); };
  if (L.size === 2) {
    const hw = L.half * 0.72; box(0, 34, hw * 2, 52, 14, wall, 0xd3d6d4); glass(0, 7.6, hw * 2 - 4, 1, 10, 2); glass(0, 60.4, hw * 2 - 4, 1, 9, 2.5);
    for (let i = -3; i <= 3; i++) box(i * hw * 0.28, 34, hw * 0.25, 64, 3.2, tint, 0xf3f2ee, 14 + (3 - Math.abs(i)) * 1.6); // stepped roof
    for (const p of [-0.62, 0, 0.62]) { const x = p * hw; box(x, -58, 24, 134, 9, wall, 0xe4e6e4); glass(x, -58, 24.6, 130, 4, 3.4); B.box(x, 10, -58 * out, 10, 2, 128, tint, 0xf3f2ee);
      for (const e of [1, -1]) for (const z of [-38, -92]) if (r() < 0.82) { planeAt(x + e * 41, z, e * out > 0 ? (out > 0 ? Math.PI / 2 : Math.PI / 2) : -Math.PI / 2); box(x + e * 17.5, z - 10, 12, 3, 3, 0xd7d9d8, 0xb9bdbd, 3); } }
    box(-hw - 46, 40, 64, 56, 16, 0xcfd3d2, tint); box(-hw - 120, 40, 64, 56, 16, 0xcfd3d2, 0x9aa3a6); box(hw + 60, 44, 90, 40, 11, 0xd9d3c4, 0xa7a193);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 16; j++) if (r() < 0.75) B.box(-hw * 0.7 + j * 9 + (r() - 0.5), 0.8, (92 + i * 11) * out, 2, 1.6, 4.4, [0xd8432b, 0xf2f2f2, 0x2b2f35, 0x3a6ea5, 0xb9bec2, 0xe3b22c][Math.floor(r() * 6)]);
    F.add(new Shape().box(-hw * 0.2, 0, 112 * out, hw * 1.4, 0.06, 66, 0x6a6e70), M);
  } else if (L.size === 1) {
    box(0, 26, L.half * 1.1, 34, 11, wall, tint); glass(0, 8.6, L.half * 1.1 - 4, 1, 7, 2); box(0, 26, L.half * 0.4, 42, 5, tint, 0xf3f2ee, 11); box(L.half * 0.8, 26, 46, 40, 13, 0xcfd3d2, tint); for (const x of [-90, -30, 30, 90]) if (r() < 0.75) planeAt(x * L.half / 240 * 1.3, -36, out > 0 ? Math.PI : 0);
  } else { box(0, 18, L.half * 0.7, 18, 7, wall, tint); glass(0, 8.7, L.half * 0.7 - 3, 1, 3.6, 1.6); box(L.half * 0.62, 18, 30, 26, 9, 0xcfd3d2, tint); if (r() < 0.8) planeAt(-20, -32, out > 0 ? Math.PI : 0); }
  { // control tower
    const x = -L.half * [0.55, 0.78, 0.9][L.size], z = 34, h = [22, 38, 62][L.size], q = h / 62; const t = new Shape(); t.rod([x, 0, z * out], [x, h, z * out], 6 * q + 1.6, 4 * q + 1.2, 8, wall); t.rod([x, h, z * out], [x, h + 3, z * out], 5 * q + 1.5, 9 * q + 2, 8, tint); t.rod([x, h + 8, z * out], [x, h + 9.6, z * out], 9.6 * q + 2, 7 * q + 1.5, 8, 0xf0f0ec); t.rod([x, h + 9, z * out], [x, h + 20, z * out], 0.3, 0.1, 4, 0xd8432b); B.add(t); G2.rod([x, h + 3, z * out], [x, h + 8, z * out], 8.4 * q + 1.8, 9.2 * q + 2, 8, 0x37586b);
    const px = O[0] + Math.cos(ang) * x + Math.sin(ang) * z * out, pz = O[2] - Math.sin(ang) * x + Math.cos(ang) * z * out; boxes.push({ x: px, y: -pz, w: 16 * q + 4, d: 16 * q + 4, h: h + 10, c: 1, s: 0 }); Lp.add(px, -pz, h + 20.5, 1, 0.1, 0.08, 4, 0);
  }
  for (let i = 0; i < 3 + L.size; i++) { const x = L.half * 0.98 + 26 + i * 22; if (x < L.half + 90) B.rod([x, 0, 70 * out], [x, 9, 70 * out], 8, 8, 10, 0xeeeeea); }
  for (let i = -2; i <= 2; i++) { const x = i * L.half * 0.42, px = O[0] + Math.cos(ang) * x, pz = O[2] - Math.sin(ang) * x; if (L.size) { Lp.add(px, -pz, 24, 1, 0.8, 0.5, 9, 0); B.rod([x, 0, 0], [x, 24, 0], 0.4, 0.25, 4, 0x8b9092); } }
  S.add(B, M); W.add(G2, M);
  { // windsock by the threshold
    const p = at(rw, 380, -T(70), 0), dx = Math.sin(windDir), dz = -Math.cos(windDir); S.rod([p[0], 0, p[2]], [p[0], 9, p[2]], 0.18, 0.14, 5, 0xe8e8e4);
    for (let i = 0; i < 4; i++) S.rod([p[0] + dx * i * 1.5, 8.6 - i * 0.25, p[2] + dz * i * 1.5], [p[0] + dx * (i + 1) * 1.5, 8.35 - i * 0.25, p[2] + dz * (i + 1) * 1.5], 0.95 - i * 0.14, 0.8 - i * 0.14, 6, i % 2 ? 0xf5f5f0 : 0xe8622a);
  }
  const f = new Mesh(F.build(), mat.flat); f.renderOrder = 1; f.receiveShadow = true; const s = new Mesh(S.build(), mat.solid), w = new Mesh(W.build(), mat.glassy); s.castShadow = s.receiveShadow = true; s.renderOrder = w.renderOrder = 2;
  g.add(f, s, w, Lp.build()); g.matrixAutoUpdate = false; return { group: g, boxes };
}

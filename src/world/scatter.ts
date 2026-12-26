/** Trees, farmhouses and clouds. */
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, type BufferGeometry } from 'three';
import { Shape, type P3 } from '../planes/geo';
import { clamp, hash, rng } from '../geo';
import type { Country } from './data';
import { atmos } from './light';

export interface Spot { a: P3; b: P3; c: P3; tree: number; farm: number; real: number }
let mat: MeshLambertMaterial | null = null; const geos: Record<string, BufferGeometry> = {};
const plant = () => mat ??= atmos(new MeshLambertMaterial({ vertexColors: true, flatShading: true }), { key: 'plant' });

function geo(kind: string): BufferGeometry {
  if (geos[kind]) return geos[kind]; const s = new Shape(), r = rng(kind.length * 31);
  const blob = (x: number, y: number, z: number, w: number, h: number, c: number) => { const n = 5, ring = (k: number, yy: number, o: number): P3[] => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * 6.283 + o) * w * k, y + yy * h, z + Math.sin(i / n * 6.283 + o) * w * k] as P3); s.skin([ring(0.55, 0, 0), ring(1, 0.4, 0.3), ring(0.62, 0.85, 0.1)], c, false, false); const t = ring(0.62, 0.85, 0.1); for (let i = 0; i < n; i++) s.tri(t[i], [x, y + h * 1.05, z], t[(i + 1) % n], c); };
  if (kind === 'pine') for (const [x, z, k] of [[0, 0, 1], [11, 5, 0.8], [-6, 11, 0.7]]) for (const [y, w, h] of [[4, 6.5, 14], [12, 4.8, 13]]) s.rod([x, y * k, z], [x, (y + h) * k, z], w * k, 0.05, 5, y > 5 ? 0x7f9f74 : 0x6f9068, false);
  else if (kind === 'round') for (const [x, z, k] of [[0, 0, 1], [13, 4, 0.75], [-4, 13, 0.85]]) { s.rod([x, 0, z], [x, 7 * k, z], 0.9 * k, 0.7 * k, 4, 0x6b543c, false); blob(x, 4.5 * k, z, 7.4 * k, 11 * k, 0x9dbb74 - Math.floor(r() * 3) * 0x080a06); }
  else if (kind === 'palm') for (const [x, z, k] of [[0, 0, 1], [9, 7, 0.8]]) { s.rod([x, 0, z], [x + 1.5, 15 * k, z], 0.7, 0.45, 4, 0x9a8260, false); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, c = Math.cos(a), q = Math.sin(a), T: P3 = [x + 1.5, 15 * k, z], M1: P3 = [x + 1.5 + c * 4 - q * 1.1, 16 * k, z + q * 4 + c * 1.1], M2: P3 = [x + 1.5 + c * 4 + q * 1.1, 16 * k, z + q * 4 - c * 1.1], E: P3 = [x + 1.5 + c * 7.5, 12.5 * k, z + q * 7.5]; s.tri(T, M1, M2, 0x9ab867).tri(M1, E, M2, 0x8aa95a).tri(T, M2, M1, 0x8aa95a).tri(M1, M2, E, 0x7f9c54); } }
  else { s.box(0, 2.6, 0, 11, 6, 8, 0xffffff); const e = 4.9; s.quad([-6.2, 5.4, e], [6.2, 5.4, e], [6.2, 9.4, 0], [-6.2, 9.4, 0], kind === 'hut' ? 0xb9784e : 0xb0563c).quad([6.2, 5.4, -e], [-6.2, 5.4, -e], [-6.2, 9.4, 0], [6.2, 9.4, 0], kind === 'hut' ? 0xb9784e : 0xa04c35).tri([5.5, 5.6, 4], [5.5, 5.6, -4], [5.5, 9.2, 0], 0xffffff).tri([-5.5, 5.6, -4], [-5.5, 5.6, 4], [-5.5, 9.2, 0], 0xffffff); }
  return geos[kind] = s.build();
}

/** Plants one tile. Returns meshes in the tile's own coordinates. */
export function scatter(spots: Spot[], seed: number, lat: number, country: Country | undefined, amount: number): InstancedMesh[] {
  const r = rng(Math.floor(seed * 1e9)), out: InstancedMesh[] = [], m = new Matrix4(), col = new Color(), abs = Math.abs(lat), trees: Record<string, number[]> = {}, tint: Record<string, number[]> = {};
  const add = (k: string, x: number, y: number, z: number, s: number, turn: number, c: Color) => { m.makeRotationY(turn).scale({ x: s, y: s * (0.85 + r() * 0.35), z: s } as never).setPosition(x, y - 0.6, z); (trees[k] ??= []).push(...m.elements); (tint[k] ??= []).push(c.r, c.g, c.b); };
  const on = (s: Spot): P3 => { let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; } return [s.a[0] + (s.b[0] - s.a[0]) * u + (s.c[0] - s.a[0]) * v, s.a[1] + (s.b[1] - s.a[1]) * u + (s.c[1] - s.a[1]) * v, s.a[2] + (s.b[2] - s.a[2]) * u + (s.c[2] - s.a[2]) * v]; };
  for (const s of spots) {
    const want = (s.tree * 1.15 + s.farm * 0.34) * amount, n = Math.floor(want + r()); if (!n) continue;
    const pine = abs > 50 || s.real > 1900 + (45 - abs) * 25 || abs > 40 && r() < 0.35, kind = pine ? 'pine' : abs < 27 && r() < 0.16 ? 'palm' : 'round';
    for (let i = 0; i < n; i++) { const p = on(s), g = 0.78 + r() * 0.4; col.setRGB(0.5 * g * (pine ? 0.7 : 1 + r() * 0.25), 0.72 * g * (pine ? 0.8 : 1), 0.36 * g * (pine ? 0.95 : 0.9)); add(kind, p[0], p[1], p[2], 0.95 + r() * 0.75, r() * 6.28, col); }
  }
  const farms = spots.filter(s => s.farm > 0.25), poor = country && (country.cont === 'Africa' || country.sub === 'Southern Asia' || country.sub === 'South-Eastern Asia');
  const villages = farms.length > 60 ? Math.round((0.6 + r() * 1.6) * amount) : 0, walls = poor ? [0xf0dcb8, 0xe3b08a, 0xf4ead8, 0xc9dbe0] : [0xf4eee0, 0xe9d9bd, 0xf3f3ef, 0xd9c3a6];
  for (let k = 0; k < villages; k++) { const h = farms[Math.floor(r() * farms.length)], turn = r() * 3; for (let i = 0; i < 9 + r() * 10; i++) { const a = r() * 6.28, d = 14 + Math.sqrt(r()) * 85, p: P3 = [h.a[0] + Math.cos(a) * d, h.a[1], h.a[2] + Math.sin(a) * d]; col.set(walls[Math.floor(r() * 4)]); add(poor ? 'hut' : 'house', p[0], p[1] + 0.4, p[2], 0.95 + r() * 0.5, turn + (r() < 0.5 ? 1.571 : 0), col); } }
  for (const k in trees) { const n = trees[k].length / 16, im = new InstancedMesh(geo(k), plant(), n); (im.instanceMatrix.array as Float32Array).set(trees[k]); im.instanceColor = new InstancedBufferAttribute(new Float32Array(tint[k]), 3); im.computeBoundingSphere(); im.castShadow = true; im.renderOrder = 2; out.push(im); }
  return out;
}

/** A drifting field of blocky clouds around the aircraft */
export class Clouds {
  group = new Group(); private im: InstancedMesh; private ox = 0; private oy = 0; cover = 0.34; base = 1050; private key = ''; private m = new Matrix4();
  constructor(private max = 900) {
    const s = new Shape(), n = 6, ring = (k: number, y: number, o: number): P3[] => Array.from({ length: n }, (_, i) => [Math.cos(i / n * 6.283 + o) * k, y, Math.sin(i / n * 6.283 + o) * k] as P3);
    s.skin([ring(0.62, -0.42, 0), ring(1, -0.08, 0.26), ring(0.86, 0.4, 0.02), ring(0.42, 0.74, 0.3)], 0xffffff, false, false); s.fan(ring(0.62, -0.42, 0), 0xffffff, false); s.fan(ring(0.42, 0.74, 0.3), 0xffffff, true);
    const mt = atmos(new MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x6d737c, side: 2 }), {
      key: 'cloud', fragment: [['#include <color_fragment>', `#include <color_fragment>
        { float d = length(vEye); float k = smoothstep(40.0, 260.0, d); float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (n > k) discard; }`],
      ['#include <tonemapping_fragment>', `{ vec3 v = -normalize(vEye); float s = max(dot(v, uSun), 0.0); gl_FragColor.rgb += uSunCol * pow(s, 14.0) * 0.5 * (1.0 - uNight); gl_FragColor.rgb = mix(gl_FragColor.rgb, uZen * 0.25 + 0.012, uNight * 0.86); }
        #include <tonemapping_fragment>`]],
    });
    this.im = new InstancedMesh(s.build(), mt, max); this.im.frustumCulled = false; this.im.renderOrder = 3; this.group.add(this.im);
  }
  private readonly cell = 2300;
  /** Moves the field as the aircraft flies dx, dy metres in frame axes */
  shift(dx: number, dy: number) { this.ox += dx; this.oy += dy; }
  update(alt: number, dark: boolean) {
    const C = this.cell, ci = Math.floor(this.ox / C), cj = Math.floor(this.oy / C), k = `${ci},${cj},${this.cover},${this.base}`;
    this.group.position.set(-(this.ox - ci * C), 0, this.oy - cj * C); this.group.visible = this.cover > 0;
    if (k === this.key) return; this.key = k; let n = 0; const S = 11; void alt;
    const c = (this.im.material as MeshLambertMaterial); c.color.set(dark ? 0x767c86 : 0xffffff);
    for (let ring = 0; ring <= S && n < this.max - 14; ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue; const a = ci + i, b = cj + j, h = hash(a, b, 77); if (h > this.cover) continue;
      const r = rng(Math.floor(hash(a, b, 5) * 1e9)), x = (i + r()) * C, z = -(j + r()) * C, size = 90 + r() * 190 * (0.6 + this.cover), y = this.base + r() * 480, puffs = Math.min(4 + Math.floor(r() * 7), this.max - n), dir = r() * 3.14;
      for (let p = 0; p < puffs; p++) { const f = (p / Math.max(1, puffs - 1) - 0.5) * 2, w = size * (1.15 - Math.abs(f) * 0.55) * (0.75 + r() * 0.5), lx = Math.cos(dir) * f * size * 1.9 + (r() - 0.5) * size * 0.8, lz = Math.sin(dir) * f * size * 1.9 + (r() - 0.5) * size * 0.8; this.m.makeRotationY(r() * 6.28).scale({ x: w, y: w * (0.72 + r() * 0.34), z: w } as never).setPosition(x + lx, y + (r() - 0.3) * size * 0.35 + clamp(1 - Math.abs(f), 0, 1) * size * 0.3, z + lz); this.im.setMatrixAt(n++, this.m); }
    }
    this.im.count = n; this.im.instanceMatrix.needsUpdate = true;
  }
}

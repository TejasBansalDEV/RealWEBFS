/**
 * The ground: a cube wrapped onto the globe and split into tiles, finer near
 * the aircraft. Every triangle has one flat colour.
 */
import { BufferAttribute, BufferGeometry, Group, type InstancedMesh, Mesh, MeshLambertMaterial, Sphere, Vector3 } from 'three';
import { type Frame, type Site, type V3, R, VSCALE, clamp, dot, hash, latOf, lonOf, local, noise, norm, offset, place, site, smooth, distance, hyp } from '../geo';
import { atmos } from './light';
import type { Heights } from './height';
import type { Airport } from './data';
import { type Spot, scatter } from './scatter';

const N = 24;                 // squares along one side of a tile
export const MAXL = 8;
const FACES: [V3, V3, V3][] = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, -1, 0], [0, 0, 1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
];
const onCube = (f: number, a: number, b: number): V3 => {
  const [n, u, v] = FACES[f], x = Math.tan(a * Math.PI / 4), y = Math.tan(b * Math.PI / 4);
  return norm([n[0] + u[0] * x + v[0] * y, n[1] + u[1] * x + v[1] * y, n[2] + u[2] * x + v[2] * y]);
};
const sizeAt = (l: number) => (Math.PI / 2) * R / (1 << l);

interface Tile { f: number; l: number; i: number; j: number; s: Site; size: number; mesh: Mesh | null; empty: boolean; low: number; high: number; seen: number; kids: Tile[] | null; water: boolean; dist: number }

/** Scratch space shared by every tile that gets built */
const WORK = Array.from({ length: 7 }, () => new Float64Array((N + 1) * (N + 1)));

export class Terrain {
  group = new Group(); view = 60000; private roots: Tile[] = []; private tick = 0; private live = new Set<Tile>(); pending = 0; quality = 1.5;
  readonly mat: MeshLambertMaterial; private spare: BufferGeometry[] = []; private ways: Airport[] = []; tris = 0;
  constructor(private hs: Heights) {
    for (let f = 0; f < 6; f++) this.roots.push(this.tile(f, 0, 0, 0));
    this.mat = atmos(new MeshLambertMaterial({ vertexColors: true, flatShading: true }), {
      key: 'ground',
      vhead: 'varying vec3 vLoc;\n', vertex: [['#include <begin_vertex>', '#include <begin_vertex>\n vLoc = position;']],
      head: /* glsl */`varying vec3 vLoc;
        float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`,
      // vertex alpha says what the triangle is: 0 water, about 0.5 city, 1 open land
      fragment: [['#include <color_fragment>', `float kind = vColor.a; diffuseColor.rgb = pow(vColor.rgb, vec3(2.0));
        if (kind > 0.2) { // small facets underfoot, so speed can be felt close to the ground
          float d0 = length(vEye); float a1 = exp(-d0 / 700.0), a2 = exp(-d0 / 3200.0);
          vec2 g1 = vLoc.xz / 9.0, g2 = vLoc.xz / 37.0; vec2 f1 = fract(g1), f2 = fract(g2); vec2 i1 = floor(g1), i2 = floor(g2);
          float t1 = h2(i1 + (f1.x > f1.y ? 0.37 : 0.0)), t2 = h2(i2 + (f2.x + f2.y > 1.0 ? 0.53 : 0.0));
          diffuseColor.rgb *= 1.0 + (t1 - 0.5) * 0.16 * a1 + (t2 - 0.5) * 0.17 * a2;
        }`],
        ['#include <tonemapping_fragment>', /* glsl */`
        if (kind < 0.2) {
          vec3 v = normalize(vEye); float dist = length(vEye);
          vec3 q = vLoc; float a = 0.0, b = 0.0;
          float near = exp(-dist / 2600.0);
          // two layers of drifting facets
          vec2 c1 = floor(q.xz / 26.0 + vec2(uTime * 0.05, 0.0)); vec2 c2 = floor(q.xz / 9.0 - vec2(0.0, uTime * 0.12));
          a += (h2(c1) - 0.5) * 0.07 + (h2(c2) - 0.5) * 0.09 * near; b += (h2(c1 + 17.0) - 0.5) * 0.07 + (h2(c2 + 9.0) - 0.5) * 0.09 * near;
          a += 0.03 * sin(q.x * 0.045 + uTime * 0.9) * near; b += 0.03 * sin(q.z * 0.05 - uTime * 0.8) * near;
          vec3 n = normalize(vec3(a, 1.0, b));
          float fr = pow(1.0 - max(dot(v, n), 0.0), 5.0);
          vec3 r = reflect(-v, n); r.y = abs(r.y);
          vec3 base = gl_FragColor.rgb;
          gl_FragColor.rgb = mix(base, skyColor(r), clamp(0.06 + fr * 0.85, 0.0, 0.9));
          float sp = max(dot(normalize(r), uSun), 0.0);
          gl_FragColor.rgb += uSunCol * (pow(sp, 420.0) * 7.0 + pow(sp, 60.0) * 0.55) * (1.0 - uNight * 0.75);
        } else if (kind < 0.8) {
          // streets at night: scattered warm lights that melt into a glow far away
          float dist = length(vEye); vec2 g = vLoc.xz / 46.0; vec2 c = floor(g), p = fract(g) - 0.5;
          float on = step(0.35, h2(c)), dot1 = smoothstep(0.16, 0.02, length(p - (vec2(h2(c + 3.1), h2(c + 7.7)) - 0.5) * 0.7));
          float mixd = smoothstep(1800.0, 6500.0, dist);
          gl_FragColor.rgb += vec3(1.0, 0.62, 0.28) * uNight * (0.8 - kind) * 3.0 * mix(on * dot1 * 2.6, 0.16, mixd);
        }
        #include <tonemapping_fragment>`]],
    });
    this.mat.customProgramCacheKey = () => 'ground';
  }

  private tile(f: number, l: number, i: number, j: number): Tile {
    const k = 2 / (1 << l), s = site(onCube(f, -1 + (i + 0.5) * k, -1 + (j + 0.5) * k));
    return { f, l, i, j, s, size: sizeAt(l), mesh: null, empty: false, low: 0, high: 300, seen: 0, kids: null, water: false, dist: 0 };
  }

  /** Picks tiles for this position, builds a few that are missing, and lays them out */
  update(fr: Frame, alt: number, budget: number) {
    this.tick++; this.pending = 0; this.tris = 0;
    const show: Tile[] = [], missing: Tile[] = [], up = Math.max(0, alt);
    const visit = (t: Tile): boolean => { // true when this area is covered by something on screen
      const d = hyp(Math.max(0, distance(t.s.u, fr.u) - t.size * 0.62), up * 0.8);
      t.dist = d; if (d > this.view) return true;
      t.seen = this.tick;
      const split = t.l < MAXL && (t.l < 5 || d < t.size * this.quality);
      if (split) {
        t.kids ??= [0, 1, 2, 3].map(q => this.tile(t.f, t.l + 1, t.i * 2 + (q & 1), t.j * 2 + (q >> 1)));
        const mark = show.length; let all = true;
        for (const c of t.kids) if (!visit(c)) all = false;
        if (all || t.l < 5) return all;
        if (t.mesh) { show.length = mark; show.push(t); return true; } // children not ready yet: keep the parent
        missing.push(t); return false;
      }
      if (t.mesh) { show.push(t); return true; }
      missing.push(t); return false;
    };
    for (const r of this.roots) visit(r);
    missing.sort((a, b) => a.dist - b.dist);
    // hand back what is out of sight, so its memory can be used again right away
    for (const t of this.live) {
      if (this.tick - t.seen > 240 || this.tick - t.seen > 1 && distance(t.s.u, fr.u) > this.view * 1.35 + t.size * 2) { if (!t.mesh) continue; this.group.remove(t.mesh); for (const k of t.mesh.children as InstancedMesh[]) { if (k.isInstancedMesh) k.dispose(); else k.geometry.dispose(); } this.spare.length < 80 ? this.spare.push(t.mesh.geometry) : t.mesh.geometry.dispose(); t.mesh = null; this.live.delete(t); }
    }
    const t0 = performance.now();
    for (const t of missing) {
      if (performance.now() - t0 > budget) break;
      if (!this.hs.d.ready(t.s.u, t.size / R * 0.8)) { this.pending++; continue; }
      this.build(t);
    }
    this.pending += missing.filter(t => !t.mesh).length;
    const on = new Set(show); for (const t of this.live) if (t.mesh) t.mesh.visible = on.has(t);
    for (const t of show) { place(fr, t.s, t.mesh!.matrix); t.mesh!.matrixWorldNeedsUpdate = true; this.tris += N * N * 2; }
    if (this.tick % 300 === 0) for (const r of this.roots) this.prune(r);
  }
  private prune(t: Tile): boolean { // drop branches we have flown away from
    if (t.kids && t.kids.map(k => this.prune(k)).every(x => x)) t.kids = null;
    return !t.kids && !t.mesh && this.tick - t.seen > 300;
  }

  private build(t: Tile) {
    const { hs } = this, W = N + 1, k = 2 / (1 << t.l), cell = t.size / N;
    const near = hs.shapers(t.s.u, t.size * 0.75), towns = hs.towns(t.s.u, t.size * 0.75);
    const [X, Y, Z, C, RL, FD, UR] = WORK; this.ways = near.filter(a => distance(a.site.u, t.s.u) < t.size + a.rad + 3000);
    const p: [number, number] = [0, 0]; let low = 1e9, high = -1e9;
    for (let j = 0, n = 0; j < W; j++) for (let i = 0; i < W; i++, n++) {
      let q = onCube(t.f, -1 + (t.i + i / N) * k, -1 + (t.j + j / N) * k), g = hs.at(q, near, towns);
      if (Math.abs(g.coast) < cell * 0.46 && g.field < 0.01) { // slide onto the shoreline so coasts are crisp
        const c0 = g.coast, st = site(q), e = cell * 0.3;
        const gx = hs.at(offset(st, e, 0), near).coast - c0, gy = hs.at(offset(st, 0, e), near).coast - c0, gl = hyp(gx, gy);
        if (gl > e * 0.2) { const m = clamp(c0 / (gl / e), -cell * 0.46, cell * 0.46); q = offset(st, -gx / gl * m, -gy / gl * m); g = hs.at(q, near, towns); if (Math.abs(g.coast) < cell * 0.12) { g.h = Math.min(g.h, hs.d.s.low * VSCALE + 0.4); g.coast = 0; } }
      }
      local(t.s, q, p); X[n] = p[0]; Y[n] = g.h; Z[n] = -p[1]; C[n] = g.coast; RL[n] = g.real; FD[n] = g.field; UR[n] = g.urban;
      if (g.h < low) low = g.h; if (g.h > high) high = g.h;
    }
    const tris = N * N * 2 + N * 8, geo = this.spare.pop() ?? this.blank(tris);
    const pos = geo.getAttribute('position') as BufferAttribute, col = geo.getAttribute('color') as BufferAttribute;
    const P = (pos.array.length ? pos.array : new Float32Array(tris * 9)) as Float32Array, A = (col.array.length ? col.array : new Uint8Array(tris * 12)) as Uint8Array; pos.array = P; col.array = A;
    const spots: Spot[] = []; let v = 0; const rgb: number[] = [0, 0, 0, 0];
    const lat = latOf(t.s.u), rivers = t.l >= 6 ? this.streams(t, near) : [];
    const tri = (a: number, b: number, c: number, seed: number) => {
      const cx = (X[a] + X[b] + X[c]) / 3, cz = (Z[a] + Z[b] + Z[c]) / 3;
      const ax = X[b] - X[a], ay = Y[b] - Y[a], az = Z[b] - Z[a], bx = X[c] - X[a], by = Y[c] - Y[a], bz = Z[c] - Z[a];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, steep = 1 - Math.abs(ny) / (hyp(nx, ny, nz) || 1);
      this.paint(rgb, offset(t.s, cx, -cz), (C[a] + C[b] + C[c]) / 3, (RL[a] + RL[b] + RL[c]) / 3, steep, Math.max(FD[a], FD[b], FD[c]), (UR[a] + UR[b] + UR[c]) / 3, seed, cell, lat);
      const gw = this.grow; if (t.l === MAXL && (gw.tree > 0.05 || gw.farm > 0.05)) spots.push({ a: [X[a], Y[a], Z[a]], b: [X[b], Y[b], Z[b]], c: [X[c], Y[c], Z[c]], tree: gw.tree, farm: gw.farm, real: RL[a] });
      for (const n of [a, b, c]) { P[v * 3] = X[n]; P[v * 3 + 1] = Y[n]; P[v * 3 + 2] = Z[n]; A[v * 4] = rgb[0]; A[v * 4 + 1] = rgb[1]; A[v * 4 + 2] = rgb[2]; A[v * 4 + 3] = rgb[3]; v++; }
    };
    const bi = t.i * N, bj = t.j * N, ls = t.l * 7919 + t.f * 131;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1, h = hash(bi + i, bj + j, ls);
      if ((i + j) & 1) { tri(a, b, c, h); tri(b, d, c, h + 0.013); } else { tri(a, b, d, h); tri(a, d, c, h + 0.013); }
    }
    // skirts hide the cracks between tiles of different detail
    const dropBy = cell * 0.35 + 12, edge = (a: number, b: number, src: number) => {
      for (let e = 0; e < 6; e++) { const n = e === 0 || e === 3 || e === 5 ? a : b, s = e === 2 || e > 3 ? 1 : 0; P[v * 3] = X[n]; P[v * 3 + 1] = Y[n] - s * dropBy; P[v * 3 + 2] = Z[n]; for (let k = 0; k < 4; k++) A[v * 4 + k] = A[src * 4 + k]; v++; }
    };
    for (let i = 0; i < N; i++) {
      edge(i + 1, i, i * 6); edge((N * W) + i, N * W + i + 1, ((N - 1) * N + i) * 6);
      edge(i * W, (i + 1) * W, i * N * 6); edge((i + 1) * W + N, i * W + N, (i * N + N - 1) * 6);
    }
    pos.needsUpdate = true; col.needsUpdate = true; geo.boundingSphere = new Sphere(new Vector3(0, (low + high) / 2, 0), hyp(t.size * 0.86, (high - low) / 2 + dropBy));
    t.low = low; t.high = high;
    const m = new Mesh(geo, this.mat); m.matrixAutoUpdate = false; m.receiveShadow = t.l >= 7; m.visible = false;
    if (rivers.length) m.add(...rivers);
    if (spots.length) { const c0 = hs.d.countries[hs.d.country(t.s.u)]; for (const x of scatter(spots, hash(t.i, t.j, t.f), lat, c0, this.trees)) m.add(x); }
    t.mesh = m; this.live.add(t); this.group.add(m);
  }
  private blank(tris: number) {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(tris * 9), 3)); g.setAttribute('color', new BufferAttribute(new Uint8Array(tris * 12), 4, true)); return g;
  }

  /** Rivers are ribbons of water draped over the tile */
  private streams(t: Tile, near: Airport[]): Mesh[] {
    const half = t.size * 0.62, out: number[] = []; const p: [number, number] = [0, 0];
    for (const [l, i] of this.hs.d.riversNear(t.s.u, half)) {
      const a = local(t.s, fromLL(l.pts[i + 1], l.pts[i]), p), ax = a[0], ay = a[1], b = local(t.s, fromLL(l.pts[i + 3], l.pts[i + 2]), p), bx = b[0], by = b[1];
      if (Math.max(ax, bx) < -half || Math.min(ax, bx) > half || Math.max(ay, by) < -half || Math.min(ay, by) > half) continue;
      const len = hyp(bx - ax, by - ay); if (len < 1 || len > 60000) continue;
      const w = clamp(120 - l.rank * 9, 42, 120) * 0.5, nx = -(by - ay) / len, ny = (bx - ax) / len, n = Math.max(1, Math.ceil(len / 45));
      let prev: number[] | null = null;
      for (let s = 0; s <= n; s++) {
        const x = ax + (bx - ax) * s / n, y = ay + (by - ay) * s / n, u = offset(t.s, x, y);
        const inside = this.inside(t, u), g = inside ? this.hs.at(u, near) : null;
        if (!g || g.field > 0.02 || g.coast < 0) { prev = null; continue; }
        const wob = noise(u, 700) * 60, X = x + nx * wob, Y = y + ny * wob, L = this.hs.at(offset(t.s, X + nx * w, Y + ny * w), near).h, H = this.hs.at(offset(t.s, X - nx * w, Y - ny * w), near).h, h = Math.max(L, H, g.h) + 1.2;
        const cur = [X + nx * w, h, -(Y + ny * w), X - nx * w, h, -(Y - ny * w)];
        if (prev) out.push(prev[0], prev[1], prev[2], prev[3], prev[4], prev[5], cur[0], cur[1], cur[2], cur[0], cur[1], cur[2], prev[3], prev[4], prev[5], cur[3], cur[4], cur[5]);
        prev = cur;
      }
    }
    if (!out.length) return [];
    const g = new BufferGeometry(), c = new Uint8Array(out.length / 3 * 4);
    for (let i = 0; i < c.length; i += 4) { c[i] = 34; c[i + 1] = 96; c[i + 2] = 118; c[i + 3] = 0; }
    g.setAttribute('position', new BufferAttribute(new Float32Array(out), 3)); g.setAttribute('color', new BufferAttribute(c, 4, true));
    this.riverMat ??= (() => { const m = this.mat.clone(); m.onBeforeCompile = this.mat.onBeforeCompile; m.customProgramCacheKey = this.mat.customProgramCacheKey; m.polygonOffset = true; m.polygonOffsetFactor = -1.5; m.polygonOffsetUnits = -6; m.side = 2; return m; })();
    const m = new Mesh(g, this.riverMat); return [m];
  }
  private riverMat: MeshLambertMaterial | null = null;
  private inside(t: Tile, u: V3) {
    const [n, a, b] = FACES[t.f], z = dot(u, n); if (z <= 0) return false;
    const k = (1 << t.l) / 2, i = (Math.atan(dot(u, a) / z) * 4 / Math.PI + 1) * k, j = (Math.atan(dot(u, b) / z) * 4 / Math.PI + 1) * k;
    return i >= t.i - 0.02 && i < t.i + 1.02 && j >= t.j - 0.02 && j < t.j + 1.02;
  }

  /** What could grow on the triangle just painted */
  private grow = { tree: 0, farm: 0 }; trees = 1;
  private paint(o: number[], u: V3, coast: number, real: number, steep: number, field: number, urban: number, seed: number, cell: number, lat: number) {
    const r1 = seed % 1, r2 = (seed * 17.31) % 1, gw = this.grow; gw.tree = gw.farm = 0;
    if (coast <= 0) { // sea: turquoise shallows to deep blue
      const d = smooth(0, 2600, -coast + noise(u, 1500) * 500), warm = clamp(1 - Math.abs(lat) / 48, 0, 1), v = 0.95 + r1 * 0.1;
      const s = [38 + warm * 10, 120 + warm * 42, 138 + warm * 26], e = [9, 40, 82];
      for (let i = 0; i < 3; i++) o[i] = (s[i] + (e[i] - s[i]) * d) * v; o[3] = 0; return;
    }
    const wob = 0.13 - 0.09 * smooth(900, 2600, real), la = latOf(u) + (r1 - 0.5) * wob, lo = lonOf(u) + (r2 - 0.5) * wob;
    const c = LOOK(this.hs.d.palette)[this.hs.d.color(la, lo)]; let [r, g, b] = c.rgb; const flat = steep < 0.02;
    if (c.farm && flat && real < 2400) { // patchwork fields
      const pick = r1 * 6 | 0, f = FIELDS[pick], k = c.farm * 0.6; r += (f[0] - r) * k; g += (f[1] - g) * k; b += (f[2] - b) * k;
    } else if (c.tree > 0.5) { const n = noise(u, 420) * 14; r -= n * 0.5; g -= n; b -= n * 0.5; }
    const snow = 5700 - Math.max(0, Math.abs(lat) - 20) * 108 + noise(u, 900) * 420 + r1 * 300;
    const high = smooth(1500, 4200, real), rock = smooth(0.09 - high * 0.055, 0.26 - high * 0.13, steep); if (rock > 0) { const q = 100 + r2 * 34 - high * 14; r += (q * 1.04 - r) * rock * 0.85; g += (q * 0.95 - g) * rock * 0.85; b += (q * 0.88 - b) * rock * 0.85; }
    if (real > snow && steep < 0.5) { const k = smooth(0, 420, real - snow) * (1 - rock * 0.82); r += (238 - r) * k; g += (243 - g) * k; b += (250 - b) * k; }
    if (coast < Math.max(75, cell * 0.33) && real < 260 && c.snow < 0.5) { r += (226 - r) * 0.8; g += (205 - g) * 0.8; b += (158 - b) * 0.8; }
    const v = 0.93 + r2 * 0.14; r *= v; g *= v; b *= v;
    if (field > 0.45) { // mown airfield grass, in the local colour
      const k = Math.min(1, field * 1.2), dry = c.farm + c.tree > 0.25 ? 0 : 1, G = dry ? [196, 176, 132] : [138, 164, 92], w = 0.93 + r1 * 0.14;
      r += (G[0] * w - r) * k; g += (G[1] * w - g) * k; b += (G[2] * w - b) * k;
    }
    o[3] = 255;
    if (urban > 0.12) { const k = Math.min(0.86, urban * 1.1), q = 0.9 + r2 * 0.2; r += (172 * q - r) * k; g += (165 * q - g) * k; b += (152 * q - b) * k; o[3] = 200 - urban * 118; }
    if (coast > 130 && steep < 0.2 && field < 0.12 && urban < 0.2 && real < snow - 200 && c.snow < 0.5 && !this.ways.some(a => inWay(a, u))) { gw.tree = c.tree * (1 - rock * 0.6); gw.farm = Math.max(c.farm, c.tree * 0.2, 0.06); }
    o[0] = clamp(r, 0, 255); o[1] = clamp(g, 0, 255); o[2] = clamp(b, 0, 255);
  }
  dispose() { for (const t of this.live) t.mesh?.geometry.dispose(); }
}
/** Keeps trees out of the approach lights */
const way: [number, number] = [0, 0];
function inWay(a: Airport, u: V3) { local(a.site, u, way); const x = way[0], y = way[1]; for (const r of a.rw) { const s = (x - r.x1) * r.ux + (y - r.y1) * r.uy, t = -(x - r.x1) * r.uy + (y - r.y1) * r.ux; if (s > -1500 && s < r.len + 1500 && Math.abs(t) < 420) return true; } return false; }
const fromLL = (lat: number, lon: number): V3 => { const a = lat / 57.29578, o = lon / 57.29578, c = Math.cos(a); return [c * Math.cos(o), c * Math.sin(o), Math.sin(a)]; };
const FIELDS = [[176, 188, 98], [122, 164, 84], [212, 194, 118], [146, 178, 92], [104, 146, 78], [194, 168, 110]];

export interface Look { rgb: [number, number, number]; farm: number; tree: number; snow: number }
let looks: Look[] | null = null;
/** Turns muted satellite colours into the game's cleaner, brighter palette */
export function LOOK(pal: number[][]): Look[] {
  return looks ??= pal.map(([r, g, b]) => {
    const l = (r + g + b) / 3, green = (g - r) / Math.max(l, 1), snow = l > 150 && b > r * 0.92 ? 1 : l > 120 && b > r * 0.98 ? 0.6 : 0;
    if (snow) { const k = snow; return { rgb: [lerpc(l, 236, k), lerpc(l, 242, k), lerpc(l, 250, k)], farm: 0, tree: 0, snow } as Look; }
    // olive and brown farmland drifts towards green; forests keep their depth
    const wet = clamp((118 - l) / 60, 0, 1), forest = green > 0.14 && l < 62 ? 1 : clamp((58 - l) / 26, 0, 1), sand = clamp((r - b) / Math.max(r, 1) * 1.6, 0, 1) * clamp((l - 78) / 60, 0, 1);
    const k = 1.42 + 0.4 * clamp((70 - l) / 50, 0, 1); let R1 = r * k + 14, G1 = g * k + 14, B1 = b * k + 6;
    R1 -= wet * 20 * (1 - forest); G1 += wet * 24 * (1 - forest * 0.5); B1 -= wet * 4;
    const m = (R1 + G1 + B1) / 3, s = 1.05 + sand * 0.1; R1 = m + (R1 - m) * s; G1 = m + (G1 - m) * s; B1 = m + (B1 - m) * s;
    return { rgb: [clamp(R1, 18, 246), clamp(G1, 22, 240), clamp(B1, 14, 235)], farm: clamp(wet * 1.3 - forest, 0, 1), tree: forest, snow: 0 } as Look;
  });
}
const lerpc = (a: number, b: number, t: number) => a + (b - a) * t;

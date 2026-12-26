/** Block-built cities with lit windows, styled by region, plus hand-made landmarks. */
import { BoxGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial } from 'three';
import { hash, local, offset, rng, site, smooth, clamp, hyp } from '../geo';
import type { Airport, City, WorldData } from './data';
import type { Heights } from './height';
import { atmos } from './light';
import { materials, type Box } from './airport';
import { LANDMARKS, type Landmark } from './landmarks';

interface Style { walls: number[]; roofs: number[]; low: number; high: number; towers: number; glass: number }
const STYLES: Record<string, Style> = {
  india: { walls: [0xe9d8b8, 0xdca27a, 0xd98f7a, 0xeee6d6, 0xb9cbd0, 0xe6c06e, 0xcfd6d2], roofs: [0xb9a68c, 0x9c8c78, 0xc27a56], low: 9, high: 105, towers: 0.1, glass: 0.25 },
  gulf: { walls: [0xe8dcc2, 0xd9c8a4, 0xf0e9da, 0x9fc0cc, 0xb9d2d8], roofs: [0xd6c6a6, 0xe9e2d2], low: 10, high: 270, towers: 0.2, glass: 0.6 },
  asia: { walls: [0xe6e8e6, 0xc9d3d6, 0x9db6c2, 0xe0d2bf, 0xbcc4c6], roofs: [0x9aa0a2, 0xb3aa9c, 0x7c8f86], low: 14, high: 250, towers: 0.26, glass: 0.5 },
  america: { walls: [0xb98d72, 0xd8cdbd, 0x8fabb9, 0xaab4ba, 0x9c6b56, 0xe0ddd4], roofs: [0x7f8385, 0x99938a], low: 10, high: 290, towers: 0.17, glass: 0.55 },
  europe: { walls: [0xefe3cc, 0xe5cfae, 0xf2ece0, 0xd9b48e, 0xd3d6d4], roofs: [0xb65c3e, 0xa44f38, 0x6d757b, 0xc06a45], low: 14, high: 62, towers: 0.05, glass: 0.15 },
  africa: { walls: [0xe0b987, 0xd29a6b, 0xefe0c4, 0xc7856a, 0xe9d9b0], roofs: [0xb08a66, 0x9e8f7c], low: 8, high: 95, towers: 0.08, glass: 0.25 },
  latin: { walls: [0xf0e6d6, 0xe4a27c, 0xefcf87, 0xd9d9d2, 0xa9c5c0], roofs: [0xc06a48, 0xa09a90], low: 10, high: 130, towers: 0.12, glass: 0.3 },
};
export function styleOf(d: WorldData, c: City): Style {
  const k = d.countries[c.country], s = k?.sub ?? '', o = k?.cont ?? '';
  return STYLES[s === 'Southern Asia' ? 'india' : s === 'Western Asia' ? 'gulf' : o === 'Asia' ? 'asia' : s === 'Northern America' || o === 'Oceania' ? 'america' : o === 'Europe' ? 'europe' : o === 'Africa' ? 'africa' : 'latin'];
}
const TALL: Record<string, number> = { Mumbai: 230, Dubai: 330, 'New York': 380, 'Hong Kong': 330, Singapore: 260, Shanghai: 340, Delhi: 90, 'New Delhi': 70, Chicago: 340, Tokyo: 230, Paris: 34, London: 190, Washington: 34 };

let boxGeo: BoxGeometry | null = null, mat: MeshLambertMaterial | null = null;
function material() {
  if (mat) return mat; boxGeo = new BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
  return mat = atmos(new MeshLambertMaterial(), {
    key: 'city', vhead: 'varying vec3 vP; varying vec3 vS; varying vec3 vNo; varying float vSeed; attribute vec4 roof; varying vec4 vRoof;\n',
    vertex: [['#include <begin_vertex>', '#include <begin_vertex>\n vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vP = position * vS; vNo = normal; vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071); vRoof = roof;']],
    head: 'varying vec3 vP; varying vec3 vS; varying vec3 vNo; varying float vSeed; varying vec4 vRoof; float hw(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }',
    fragment: [['#include <color_fragment>', /* glsl */`#include <color_fragment>
      float lit = 0.0; float isGlass = vRoof.a;
      if (vNo.y > 0.5) { diffuseColor.rgb = vRoof.rgb; }
      else {
        float along = abs(vNo.x) > 0.5 ? vP.z : vP.x; float wide = abs(vNo.x) > 0.5 ? vS.z : vS.x;
        float cols = max(1.0, floor(wide / 5.2)), rows = max(1.0, floor(vS.y / 4.2));
        vec2 g = vec2((along / wide + 0.5) * cols, vP.y / vS.y * rows), c = floor(g), p = fract(g);
        float fw = max(fwidth(g.x), fwidth(g.y)), soft = clamp(1.4 - fw * 1.7, 0.0, 1.0);
        float mx = mix(0.24, 0.07, isGlass), my = mix(0.26, 0.12, isGlass);
        float win = smoothstep(mx, mx + 0.06 + fw, p.x) * smoothstep(1.0 - mx, 0.94 - mx - fw, p.x) * smoothstep(my, my + 0.06 + fw, p.y) * smoothstep(1.0 - my, 0.94 - my - fw, p.y);
        float avg = mix(0.3, 0.68, isGlass); win = mix(avg, win, soft);
        vec3 pane = mix(vec3(0.10, 0.15, 0.20), vec3(0.16, 0.30, 0.38), isGlass);
        diffuseColor.rgb = mix(diffuseColor.rgb, pane, win * 0.78);
        float on = step(0.52, hw(vec3(c, floor(vSeed * 97.0) + vNo.x * 3.0 + vNo.z * 5.0))); lit = win * mix(0.42, on, soft);
        diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 16.0, vP.y)); // darker near the street
      }`],
      ['#include <tonemapping_fragment>', /* glsl */`
      if (isGlass > 0.5 && vNo.y < 0.5) { vec3 n = normalize(cross(dFdx(vEye), dFdy(vEye))); vec3 v = normalize(vEye); if (dot(n, v) < 0.0) n = -n; vec3 r = reflect(-v, n); r.y = abs(r.y); gl_FragColor.rgb = mix(gl_FragColor.rgb, skyColor(r), 0.28 + 0.35 * pow(1.0 - max(dot(n, v), 0.0), 3.0)); }
      gl_FragColor.rgb += lit * uNight * mix(vec3(1.0, 0.66, 0.3), vec3(0.85, 0.9, 1.0), step(0.78, vSeed)) * 1.15;
      #include <tonemapping_fragment>`]],
  });
}

export interface Mark { name: string; site: City['site']; h: number }
export interface Built { group: Group; boxes: Box[]; site: City['site']; count: number; marks: Mark[] }
/** True where nothing should be built because an airport needs the room; also returns the height limit */
export function keepOut(near: Airport[], u: [number, number, number], base: number): number {
  let cap = 1e9;
  for (const a of near) { const [x, y] = local(a.site, u); for (const r of a.rw) { const s = (x - r.x1) * r.ux + (y - r.y1) * r.uy, t = Math.abs(-(x - r.x1) * r.uy + (y - r.y1) * r.ux), o = Math.max(0, -s, s - r.len); if (o < 650 && t < 620) return 0; cap = Math.min(cap, a.elev + Math.max(0, o - 500) * 0.03 + Math.max(0, t - 420) * 0.3 - base); } }
  return cap;
}

export function buildCity(hs: Heights, c: City, quality: number): Built {
  const placed: Mark[] = [], d = hs.d, st = styleOf(d, c), r = rng(c.i * 7919 + 13), near = hs.shapers(c.site.u, c.r), group = new Group(), boxes: Box[] = [], m = new Matrix4(), rot = hash(c.i, 5) * 1.5, cs = Math.cos(rot), sn = Math.sin(rot);
  const spots = landmarksOf(d, c).map(l => ({ l, ...findSpot(hs, c, l, near) })), clear = spots.map(s => ({ x: s.x, y: s.y, r: s.l.clear + 35 }));
  for (const o of d.citiesNear(c.site.u, c.r + 4500)) if (o !== c) for (const l of landmarksOf(d, o)) { const q = findSpot(hs, o, l, hs.shapers(o.site.u, o.r)), [x, y] = local(c.site, offset(o.site, q.x, q.y)); clear.push({ x, y, r: l.clear + 35 }); } // leave room for the neighbours' landmarks too
  const block = 78, R = c.r * 1.12, N = Math.ceil(R / block), mats: number[] = [], cols: number[] = [], roofs: number[] = [], top = TALL[c.name] ?? st.high * clamp(0.35 + Math.sqrt(c.pop / 5e6), 0.3, 1.1), col = new Color();
  const put = (x: number, y: number, h0: number, w: number, dd: number, h: number, wall: number, roof: number, glass: boolean) => {
    m.makeRotationY(rot).setPosition(x, h0, -y); const e = m.elements; for (let i = 0; i < 16; i++) mats.push(i < 3 ? e[i] * w : i >= 4 && i < 7 ? e[i] * h : i >= 8 && i < 11 ? e[i] * dd : e[i]);
    col.set(wall).multiplyScalar(0.9 + r() * 0.2); cols.push(col.r, col.g, col.b); col.set(roof); roofs.push(col.r, col.g, col.b, glass ? 1 : 0);
  };
  const max = Math.round(3600 * quality);
  for (let i = -N; i <= N && mats.length / 16 < max; i++) for (let j = -N; j <= N; j++) {
    const gx = i * block, gy = j * block, x = gx * cs - gy * sn, y = gx * sn + gy * cs, dist = hyp(x, y) / c.r; if (dist > 1.12) continue;
    const seed = r(), core = Math.exp(-dist * dist * 9), keep = 0.97 - smooth(0.35, 1.12, dist) * 0.62; if (seed > keep) continue; if ((i % 7 === 0 && j % 5 === 0) || i % 6 === 0 && dist > 0.1) continue; // parks and avenues
    const u = offset(c.site, x, y), g = hs.at(u, near); if (g.coast < 45 || g.field > 0.05) continue; const h0 = g.h - 2.5, cap = keepOut(near, u, g.h); if (cap < 6) continue; if (clear.some(s => hyp(s.x - x, s.y - y) < s.r)) continue;
    const tower = r() < st.towers * (0.25 + core * 2.6), n = tower ? 1 : core > 0.4 ? 1 : dist > 0.6 ? 4 : 2;
    for (let k = 0; k < n; k++) {
      const q = n === 1 ? [0, 0] : n === 2 ? [k ? 17 : -17, 0] : [k & 1 ? 17 : -17, k & 2 ? 17 : -17], ox = q[0] * cs - q[1] * sn, oy = q[0] * sn + q[1] * cs;
      if (n > 1 && r() > 0.84) continue; let h = tower ? top * (0.28 + 0.72 * Math.pow(r(), 1.7)) * (0.35 + core * 0.75) : st.low * (0.55 + r() * 0.9) * (1 + core * 2.4); h = Math.min(Math.max(h, 5), cap);
      const w = n === 1 ? (tower ? 24 + r() * 16 : 40 + r() * 16) : 18 + r() * 11, dd = n === 1 ? (tower ? 24 + r() * 14 : 36 + r() * 18) : n === 2 ? 34 + r() * 18 : 18 + r() * 11, wall = st.walls[Math.floor(r() * st.walls.length)], roof = st.roofs[Math.floor(r() * st.roofs.length)], gl = tower && r() < st.glass + 0.15;
      put(x + ox, y + oy, h0, w, dd, h + 2.5, wall, roof, gl); boxes.push({ x: x + ox, y: y + oy, w, d: dd, h: g.h + h, c: cs, s: sn });
      if (tower && h > 70) { const f = 0.62 + r() * 0.15, h2 = h * (0.12 + r() * 0.2); if (h + h2 < cap) { put(x + ox, y + oy, h0 + h + 2.5, w * f, dd * f, h2, wall, roof, gl); if (r() < 0.4) put(x + ox, y + oy, h0 + h + h2 + 2.5, 2, 2, h * 0.16, 0xd9dcdc, 0xd9dcdc, false); } }
    }
  }
  const n = mats.length / 16;
  if (n) {
    const mt = material(), geo = boxGeo!.clone(); geo.setAttribute('roof', new InstancedBufferAttribute(new Float32Array(roofs), 4)); const im = new InstancedMesh(geo, mt, n);
    (im.instanceMatrix.array as Float32Array).set(mats); im.instanceColor = new InstancedBufferAttribute(new Float32Array(cols), 3); im.computeBoundingSphere(); im.renderOrder = 2; im.castShadow = im.receiveShadow = true; group.add(im);
  }
  for (const s of spots) { const ms = new Mesh(s.l.make().build(), materials().solid), k = s.l.scale; ms.scale.setScalar(k); ms.position.set(s.x, s.h - 0.5, -s.y); ms.rotation.y = -(s.l.turn ?? 0); ms.renderOrder = 2; ms.castShadow = true; group.add(ms); placed.push({ name: s.l.name, site: site(offset(c.site, s.x, s.y)), h: s.h + s.l.tall * k }); boxes.push({ x: s.x, y: s.y, w: s.l.solid * 2, d: s.l.solid * 2, h: s.h + s.l.tall * k, c: 1, s: 0 }); }
  group.matrixAutoUpdate = false; return { group, boxes, site: c.site, count: n, marks: placed };
}
/** Landmarks that belong to this city: only the biggest city of that name has them */
function landmarksOf(d: WorldData, c: City): Landmark[] { const l = LANDMARKS.filter(l => l.city === c.name); return l.length && d.cities.some(o => o.name === c.name && o.pop > c.pop) ? [] : l; }
/** Finds dry, clear ground near where the landmark belongs */
export function findSpot(hs: Heights, c: City, l: Landmark, near: Airport[]): { x: number; y: number; h: number; ok: boolean } {
  const X = l.at[0] * c.r, Y = l.at[1] * c.r;
  for (let ring = 0; ring < (l.water ? 44 : 14); ring++) for (let k = 0; k < Math.max(1, ring * 6); k++) {
    const a = k / Math.max(1, ring * 6) * 6.283, x = X + Math.cos(a) * ring * 160, y = Y + Math.sin(a) * ring * 160, u = offset(c.site, x, y), g = hs.at(u, near), h = g.h, coast = g.coast;
    if (l.water ? coast > -60 || coast < -900 : coast < l.solid * l.scale * 0.8 + 30) continue; if (g.field > 0.05 || keepOut(near, u, h) < l.tall * l.scale) continue; return { x, y, h: l.water ? h - 1 : h, ok: true };
  }
  return { x: X, y: Y, h: hs.at(offset(c.site, X, Y), near).h, ok: false };
}

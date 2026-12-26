/** Everything outside the aircraft: decides what is near enough to draw and keeps it in place. */
import { Group, type InstancedMesh, type Mesh, type Points, type Scene } from 'three';
import { type Frame, type V3, distance, local, place } from '../geo';
import type { City, WorldData } from './data';
import { Heights } from './height';
import { Terrain } from './terrain';
import { buildAirport, type Box } from './airport';
import { buildCity, type Mark } from './city';
import { Clouds } from './scatter';

interface Thing { key: string; group: Group; site: City['site']; y: number; boxes: Box[]; reach: number; high: number; marks?: Mark[] }
export class World {
  group = new Group(); hs: Heights; terrain: Terrain; clouds = new Clouds(); private things = new Map<string, Thing>(); private t = 0; quality = 1; wind = 0;
  constructor(public d: WorldData, scene: Scene) { this.hs = new Heights(d); this.terrain = new Terrain(this.hs); this.group.add(this.terrain.group); scene.add(this.group, this.clouds.group); }

  get waiting() { return this.terrain.pending; }
  /** view is how far to draw, in metres. budget is build time allowed this frame, in ms. */
  update(f: Frame, alt: number, view: number, budget: number) {
    this.terrain.view = view; this.terrain.update(f, alt, budget);
    if (this.t++ % 20 === 0 || budget > 40) this.pick(f, budget > 40 ? 99 : 1);
    for (const o of this.things.values()) { const d = place(f, o.site, o.group.matrix, o.y); o.group.matrixWorldNeedsUpdate = true; o.group.visible = d < o.reach * 1.4; for (const m of o.group.children) if ((m as InstancedMesh).isInstancedMesh || (m as Mesh).isMesh) m.castShadow = d < 5000; }
  }
  private pick(f: Frame, builds: number) {
    const want = new Map<string, () => Omit<Thing, 'key'>>();
    const A = this.d.airportsNear(f.u, 17000).sort((a, b) => distance(a.site.u, f.u) - distance(b.site.u, f.u)), C = this.d.citiesNear(f.u, 21000).filter(c => distance(c.site.u, f.u) < 9000 + c.r * 4).sort((a, b) => distance(a.site.u, f.u) - distance(b.site.u, f.u)).slice(0, 9);
    for (const a of A) want.set('a' + a.i, () => { const b = buildAirport(a, this.wind); return { group: b.group, site: a.site, y: a.elev, boxes: b.boxes.map(x => ({ ...x, h: x.h + a.elev })), reach: 17000, high: a.elev + 90 }; });
    for (const c of C) want.set('c' + c.i, () => { const b = buildCity(this.hs, c, this.quality); return { group: b.group, site: c.site, y: 0, boxes: b.boxes, reach: 9000 + c.r * 4, marks: b.marks, high: b.boxes.reduce((m, x) => Math.max(m, x.h), 0) }; });
    for (const [k, make] of want) { if (this.things.has(k)) continue; const site = k[0] === 'a' ? this.d.airports[+k.slice(1)].site : this.d.cities[+k.slice(1)].site; if (!this.d.ready(site.u, 0.012)) continue; const o = { key: k, ...make() }; this.things.set(k, o); this.group.add(o.group); if (--builds <= 0) break; }
    for (const [k, o] of this.things) if (!want.has(k) && distance(o.site.u, f.u) > o.reach * 1.15) { this.group.remove(o.group); o.group.traverse(m => { const g = m as Mesh & Points & InstancedMesh; if (g.isInstancedMesh) { g.geometry.dispose(); g.dispose(); } else g.geometry?.dispose(); }); this.things.delete(k); }
  }
  /** Name of a building hit at this point, if any */
  private p: [number, number] = [0, 0];
  hits(u: V3, alt: number, pad = 3): boolean {
    for (const o of this.things.values()) {
      if (alt > o.high + 5) continue; const [x, y] = local(o.site, u, this.p); if (Math.abs(x) > 9000 || Math.abs(y) > 9000) continue;
      for (const b of o.boxes) { if (alt > b.h) continue; const dx = x - b.x, dy = y - b.y; if (Math.abs(dx) > 420 || Math.abs(dy) > 420) continue; const a = dx * b.c + dy * b.s, q = -dx * b.s + dy * b.c; if (Math.abs(a) < b.w / 2 + pad && Math.abs(q) < b.d / 2 + pad) return true; }
    }
    return false;
  }
  /** Landmarks close enough to name */
  marks(): Mark[] { return [...this.things.values()].flatMap(o => o.marks ?? []); }
  /** Forgets everything, for a jump to another part of the world */
  get size() { return this.things.size; }
  /** What is below: the country, and a city if close */
  over(u: V3) { const c = this.d.citiesNear(u, 6500).filter(x => distance(x.site.u, u) < x.r * 1.6 + 400).sort((a, b) => b.pop - a.pop)[0]; return { country: this.d.country(u), city: c ?? null }; }
}

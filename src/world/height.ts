/** Terrain height at any point, with airports levelled into it. */
import { type V3, VSCALE, local, noise, smooth, lerp, clamp, distance } from '../geo';
import type { Airport, City, WorldData } from './data';

export interface Ground { h: number; coast: number; real: number; field: number; urban: number }
const FLAT_R = 420, BLEND = 1700, REACH = 9500;

export class Heights {
  constructor(public d: WorldData) {}
  readonly g: Ground = { h: 0, coast: 0, real: 0, field: 0, urban: 0 };
  /** Airports that could shape the ground within r metres of u */
  shapers(u: V3, r: number) { return this.d.airportsNear(u, r + REACH + 4000).sort((a, b) => distance(b.site.u, u) - distance(a.site.u, u)); }
  towns(u: V3, r: number) { return this.d.citiesNear(u, r + 3200); }

  /**
   * h: height in game metres; coast: metres inland (negative over water);
   * real: height of the land in real metres; field: 1 on an airfield; urban: 0..1 in a city.
   */
  at(u: V3, near: Airport[], towns?: City[]): Ground {
    const s = this.d.sample(u), g = this.g;
    let coast = s.coast, field = 0, h: number;
    if (coast < 0) h = s.low * VSCALE;
    else {
      // rolling ground on the plains, sharp ridges where the real land is rugged
      const amp = Math.min(900, 9 + s.rough * 0.55), wild = smooth(150, 700, s.rough);
      const soft = noise(u, 620) * 0.6 + noise(u, 260) * 0.3 + noise(u, 120) * 0.1;
      const ridge = wild > 0 ? (0.42 - Math.abs(noise(u, 1150))) * 1.25 + (0.4 - Math.abs(noise(u, 430))) * 0.55 + noise(u, 170) * 0.16 : 0;
      const real = Math.max(s.low * lerp(1, 0.9, wild), s.h + amp * lerp(soft, ridge, wild));
      h = lerp(s.low * VSCALE, real * VSCALE, smooth(0, 420, coast)) + 2.5 * smooth(0, 60, coast);
    }
    for (const a of near) {
      const [x, y] = local(a.site, u, this.p);
      if (Math.abs(x) > REACH + a.rad || Math.abs(y) > REACH + a.rad) continue;
      let dist = 1e9, cap = 1e9;
      for (const r of a.rw) {
        const s1 = (x - r.x1) * r.ux + (y - r.y1) * r.uy, t = Math.abs(-(x - r.x1) * r.uy + (y - r.y1) * r.ux);
        const o = Math.max(0, -s1, s1 - r.len);
        dist = Math.min(dist, Math.hypot(o, t));
        // nothing may stick up into the approach path
        cap = Math.min(cap, a.elev + 2 + Math.max(0, o - 500) * 0.026 + Math.max(0, o - 5600) * 0.42 + Math.max(0, t - 340) * 0.24);
      }
      const w = 1 - smooth(FLAT_R, FLAT_R + BLEND, dist);
      if (h > cap) h = cap;
      if (w > 0) { h = lerp(h, a.elev, w); coast = Math.max(coast, FLAT_R + 90 - dist); field = Math.max(field, w); if (coast > 0 && h < 2) h = 2; }
    }
    let urban = 0;
    if (towns) for (const c of towns) { const d = distance(c.site.u, u); if (d < c.r * 1.25) urban = Math.max(urban, 1 - smooth(c.r * 0.55, c.r * 1.25, d)); }
    g.h = h; g.coast = coast; g.real = s.h; g.field = clamp(field, 0, 1); g.urban = urban * (1 - field);
    return g;
  }
  private p: [number, number] = [0, 0];

  // One-off lookups for the simulation, remembering the airports close by
  private lastU: V3 = [9, 9, 9]; private near: Airport[] = [];
  height(u: V3): number {
    if (distance(u, this.lastU) > 1500) { this.lastU = [...u]; this.near = this.shapers(u, 2500); }
    return this.at(u, this.near).h;
  }
  coast(u: V3): number { this.height(u); return this.g.coast; }
}

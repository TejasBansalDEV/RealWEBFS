/** Loads and unpacks world.bin (built by tools/build_world.py). */
import { SCALE, type Site, type V3, latOf, lonOf, local, siteAt, distance, VSCALE, clamp } from '../geo';

export interface Runway { x1: number; y1: number; x2: number; y2: number; w: number; a: string; b: string; len: number; ux: number; uy: number }
export interface Airport { i: number; code: string; name: string; city: string; country: number; lat: number; lon: number; elev: number; rw: Runway[]; rad: number; site: Site }
export interface City { i: number; name: string; country: number; pop: number; r: number; capital: boolean; lat: number; lon: number; site: Site }
export interface Country { name: string; iso: string; cont: string; sub: string }
export interface Line { rank: number; pts: Float32Array }
interface Chunk { h: Uint8Array; s: Uint8Array; c: Uint8Array; id: Uint8Array; used: number }

const inflate = async (b: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

function undelta(src: Uint8Array, off: number, w: number, h: number) {
  const out = src.slice(off, off + w * h);
  for (let y = 0; y < h; y++) for (let x = 1, i = y * w + 1; x < w; x++, i++) out[i] = (out[i] + out[i - 1]) & 255;
  return out;
}

function lines(b: Uint8Array): Line[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: Line[] = [];
  let p = 4;
  for (let i = v.getUint32(0, true); i > 0; i--) {
    const n = v.getUint16(p, true), rank = v.getUint16(p + 2, true); p += 4;
    const pts = new Float32Array(n * 2);
    for (let j = 0; j < n * 2; j++, p += 2) pts[j] = v.getInt16(p, true) / 180;
    out.push({ rank, pts });
  }
  return out;
}

/** Towns better known by another name */
const ALIAS: Record<string, string> = { GOI: 'Goa', GOX: 'North Goa', DPS: 'Bali', BOM: 'Mumbai', DEL: 'Delhi', NRT: 'Tokyo Narita', HND: 'Tokyo Haneda', CDG: 'Paris', ORY: 'Paris Orly', LGW: 'London Gatwick', STN: 'London Stansted', EWR: 'Newark', IXZ: 'Port Blair' };

export class WorldData {
  w = 0; h = 0; ch = 0; cols = 0; sdfStep = 15;
  palette: number[][] = [];
  airports: Airport[] = []; cities: City[] = []; countries: Country[] = [];
  borders: Line[] = []; rivers: Line[] = [];
  globe = { w: 0, h: 0, height: new Uint8Array(), land: new Uint8Array(), color: new Uint8Array() };
  byCode = new Map<string, Airport>();
  private file = new Uint8Array(new ArrayBuffer(0)); private start: number[] = []; private size: number[] = [];
  private chunks = new Map<number, Chunk | null>(); private busy = new Map<number, Promise<void>>(); private clock = 0;
  private aGrid = new Map<number, Airport[]>(); private cGrid = new Map<number, City[]>(); private rGrid = new Map<number, [Line, number][]>();

  async open(file: Uint8Array<ArrayBuffer>) {
    if (String.fromCharCode(...file.subarray(0, 4)) !== 'RWFS') throw new Error('world.bin is damaged');
    const hl = new DataView(file.buffer, file.byteOffset).getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + hl)));
    let p = 8 + hl; const part = (n: string) => { const b = file.subarray(p, p + head.sizes[n]); p += head.sizes[n]; return inflate(b); };
    const [mb, bb, rb, gb] = await Promise.all([part('meta'), part('borders'), part('rivers'), part('globe')]);
    const m = JSON.parse(new TextDecoder().decode(mb));
    if (m.scale !== SCALE) throw new Error('world.bin was built for another scale');
    this.w = m.w; this.h = m.h; this.ch = m.chunk; this.cols = m.w / m.chunk; this.sdfStep = m.sdfStep; this.palette = m.palette;
    this.countries = m.countries.map((c: string[]) => ({ name: c[0], iso: c[1], cont: c[2], sub: c[3] }));
    this.airports = m.airports.map((a: any[], i: number): Airport => {
      const rw = a[7].map((r: any[]): Runway => { const len = Math.hypot(r[2] - r[0], r[3] - r[1]); return { x1: r[0], y1: r[1], x2: r[2], y2: r[3], w: r[4], a: r[5], b: r[6], len, ux: (r[2] - r[0]) / len, uy: (r[3] - r[1]) / len }; });
      return { i, code: a[0], name: a[1], city: ALIAS[a[0]] ?? (a[2] || a[1]), country: a[3], lat: a[4], lon: a[5], elev: Math.max(3, a[6] * 0.3048 * VSCALE + 2), rw, rad: Math.max(...rw.flatMap((r: Runway) => [Math.hypot(r.x1, r.y1), Math.hypot(r.x2, r.y2)])), site: siteAt(a[4], a[5]) };
    });
    this.cities = m.cities.map((c: any[], i: number): City => ({ i, name: c[0], lat: c[1], lon: c[2], r: c[3], pop: c[4], country: c[5], capital: !!c[6], site: siteAt(c[1], c[2]) }));
    for (const a of this.airports) { this.byCode.set(a.code, a); push(this.aGrid, key(a.lat, a.lon), a); }
    for (const c of this.cities) push(this.cGrid, key(c.lat, c.lon), c);
    this.borders = lines(bb); this.rivers = lines(rb);
    for (const l of this.rivers) for (let i = 0; i + 3 < l.pts.length; i += 2) push(this.rGrid, key(l.pts[i + 1], l.pts[i]), [l, i]);
    const [gw, gh] = head.globe, n = gw * gh;
    this.globe = { w: gw, h: gh, height: undelta(gb, 0, gw, gh), land: undelta(gb, n, gw, gh), color: undelta(gb, 2 * n, gw, gh) };
    for (const s of head.chunks) { this.start.push(p); this.size.push(s); p += s; }
    this.file = file;
  }

  // ------------------------------------------------------------ rasters
  private id(lat: number, lon: number) {
    const x = Math.floor(((lon + 540) % 360) / 360 * this.cols), y = clamp(Math.floor((90 - lat) / 180 * (this.h / this.ch)), 0, this.h / this.ch - 1);
    return y * this.cols + x;
  }
  private load(i: number): Promise<void> | null {
    if (this.chunks.has(i)) return null;
    let p = this.busy.get(i);
    if (!p) {
      p = this.size[i] === 0 ? Promise.resolve().then(() => { this.chunks.set(i, null); this.busy.delete(i); })
        : inflate(this.file.subarray(this.start[i], this.start[i] + this.size[i])).then(b => {
          const n = this.ch, a = n / 2, q = n / 4;
          this.chunks.set(i, { h: undelta(b, 0, n, n), s: undelta(b, n * n, n, n), c: undelta(b, 2 * n * n, a, a), id: undelta(b, 2 * n * n + a * a, q, q), used: ++this.clock });
          this.busy.delete(i);
          if (this.chunks.size > 26) { // forget the ones not used for longest
            const old = [...this.chunks].filter(e => e[1]).sort((x, y) => x[1]!.used - y[1]!.used).slice(0, 8);
            for (const [k] of old) if (k !== i) this.chunks.delete(k);
          }
        });
      this.busy.set(i, p);
    }
    return p;
  }
  /** True when the data around a point is in memory; otherwise starts loading it */
  ready(u: V3, reach = 0.02): boolean {
    const lat = latOf(u), lon = lonOf(u), dl = reach * 57.3, dn = dl / Math.max(0.08, Math.cos(lat / 57.3));
    let ok = true;
    for (const a of [-dl, 0, dl]) for (const o of [-dn, 0, dn]) if (this.load(this.id(clamp(lat + a, -89.9, 89.9), lon + o))) ok = false;
    return ok;
  }
  async want(u: V3, reach = 0.02) { while (!this.ready(u, reach)) await Promise.all([...this.busy.values()]); }

  private at(x: number, y: number): Chunk | null {
    const c = this.chunks.get(((y / this.ch) | 0) * this.cols + ((x / this.ch) | 0));
    if (c) c.used = this.clock; return c ?? null;
  }
  /** Raw cells around a point: height in real metres and distance to the coast in game metres */
  readonly s = { h: 0, rough: 0, coast: 0, low: 0 };
  sample(u: V3) {
    const W = this.w, H = this.h, n = this.ch;
    let x = (lonOf(u) + 180) / 360 * W - 0.5; if (x < 0) x += W;
    const y = clamp((90 - latOf(u)) / 180 * H - 0.5, 0, H - 1.001);
    const x0 = Math.floor(x) % W, y0 = Math.floor(y), fx = x - Math.floor(x), fy = y - y0, x1 = (x0 + 1) % W, y1 = y0 + 1;
    const h: number[] = this.hh, s: number[] = this.ss;
    for (let k = 0; k < 4; k++) {
      const X = k & 1 ? x1 : x0, Y = k & 2 ? y1 : y0, c = this.at(X, Y), i = (Y % n) * n + (X % n);
      const v = c ? c.h[i] / 2.7 : 0; h[k] = v * v; s[k] = c ? c.s[i] - 128 : -127;
    }
    const o = this.s, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
    o.h = h[0] * a + h[1] * b + h[2] * c + h[3] * d;
    o.low = Math.min(h[0], h[1], h[2], h[3]);
    o.rough = Math.max(h[0], h[1], h[2], h[3]) - o.low;
    o.coast = (s[0] * a + s[1] * b + s[2] * c + s[3] * d) / this.sdfStep * CELL;
    return o;
  }
  private hh = [0, 0, 0, 0]; private ss = [0, 0, 0, 0];
  color(lat: number, lon: number) {
    const W = this.w / 2, H = this.h / 2, n = this.ch / 2;
    const x = Math.floor(((lon + 540) % 360) / 360 * W) % W, y = clamp(Math.floor((90 - lat) / 180 * H), 0, H - 1), c = this.at(x * 2, y * 2);
    return c ? c.c[(y % n) * n + (x % n)] : 0;
  }
  country(u: V3) {
    const W = this.w / 4, H = this.h / 4, n = this.ch / 4;
    const x = Math.floor(((lonOf(u) + 540) % 360) / 360 * W) % W, y = clamp(Math.floor((90 - latOf(u)) / 180 * H), 0, H - 1), c = this.at(x * 4, y * 4);
    return c ? c.id[(y % n) * n + (x % n)] : 0;
  }

  // ------------------------------------------------------------ things nearby
  private near<T extends { site: Site }>(g: Map<number, T[]>, u: V3, r: number): T[] {
    const out: T[] = [];
    for (const t of around(g, u, r)) if (distance(t.site.u, u) < r) out.push(t);
    return out;
  }
  airportsNear(u: V3, r: number) { return this.near(this.aGrid, u, r); }
  citiesNear(u: V3, r: number) { return this.near(this.cGrid, u, r); }
  riversNear(u: V3, r: number) { return around(this.rGrid, u, r + 3000); }
}

/** Size of one height cell on the ground, in game metres */
const CELL = 2 * Math.PI * 6371000 / SCALE / 5400;
const STEP = 3; // grid cell size in degrees
const key = (lat: number, lon: number) => Math.floor((clamp(lat, -89.99, 89.99) + 90) / STEP) * 1000 + Math.floor(((lon + 540) % 360) / STEP);
const push = <T>(m: Map<number, T[]>, k: number, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
function around<T>(g: Map<number, T[]>, u: V3, r: number): T[] {
  const lat = latOf(u), lon = lonOf(u), dl = r / (R_DEG), dn = Math.min(180, dl / Math.max(0.03, Math.cos(lat / 57.3)));
  const out: T[] = [], seen = new Set<number>(); if (!Number.isFinite(lat + lon + dn)) return out;
  for (let a = lat - dl; ; a += STEP) {
    const la = Math.min(a, lat + dl);
    for (let o = lon - dn; ; o += STEP) {
      const k = key(la, Math.min(o, lon + dn)); if (!seen.has(k)) { seen.add(k); const l = g.get(k); if (l) out.push(...l); }
      if (o >= lon + dn) break;
    }
    if (a >= lat + dl) break;
  }
  return out;
}
const R_DEG = 6371000 / SCALE / 57.2958;

/** Where a point sits relative to a runway: s metres past end 1, t metres to its left */
export const along = (r: Runway, x: number, y: number) => ({ s: (x - r.x1) * r.ux + (y - r.y1) * r.uy, t: -(x - r.x1) * r.uy + (y - r.y1) * r.ux });
export { local };

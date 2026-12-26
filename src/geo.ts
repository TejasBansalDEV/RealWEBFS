/**
 * Globe maths.
 *
 * The Earth is a sphere shrunk SCALE times. The aircraft carries a Frame: a
 * tangent plane that slides over the sphere with it. Everything on the ground
 * is laid out around the aircraft on that plane each frame (an azimuthal
 * equidistant map), so numbers stay small, nearby ground is exactly flat, and
 * there is no trouble at the poles.
 *
 * Scene axes: x = frame east, y = up, z = frame south.
 */
import { Matrix4 } from 'three';

export const SCALE = 15;
export const R = 6371000 / SCALE;
/** Mountains shrink less than distances, so they still look tall. */
export const VSCALE = 0.3;
export const DEG = Math.PI / 180;

export type V3 = [number, number, number];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Length of a vector; much lighter than Math.hypot, which makes garbage on every call */
export const hyp = (a: number, b: number, c = 0) => Math.sqrt(a * a + b * b + c * c);
export const norm = (a: V3): V3 => { const l = hyp(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Wraps an angle in radians to -PI..PI */
export const wrap = (a: number) => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };

export const toVec = (lat: number, lon: number): V3 => {
  const a = lat * DEG, o = lon * DEG, c = Math.cos(a);
  return [c * Math.cos(o), c * Math.sin(o), Math.sin(a)];
};
export const latOf = (u: V3) => Math.asin(clamp(u[2], -1, 1)) / DEG;
export const lonOf = (u: V3) => Math.atan2(u[1], u[0]) / DEG;
export const angleBetween = (a: V3, b: V3) => { const c = cross(a, b); return Math.atan2(hyp(c[0], c[1], c[2]), dot(a, b)); };
/** Ground distance in game metres */
export const distance = (a: V3, b: V3) => angleBetween(a, b) * R;

export const eastAt = (u: V3): V3 => { const h = hyp(u[0], u[1]); return h < 1e-9 ? [0, 1, 0] : [-u[1] / h, u[0] / h, 0]; };

/** A fixed spot on the ground with its own compass directions */
export interface Site { u: V3; e: V3; n: V3 }
export const site = (u: V3): Site => { const e = eastAt(u); return { u, e, n: cross(u, e) }; };
export const siteAt = (lat: number, lon: number) => site(toVec(lat, lon));

/** The point x metres east and y metres north of a site */
export function offset(s: Site, x: number, y: number, out: V3 = [0, 0, 0]): V3 {
  const d = hyp(x, y);
  if (d < 1e-6) { out[0] = s.u[0]; out[1] = s.u[1]; out[2] = s.u[2]; return out; }
  const a = d / R, c = Math.cos(a), k = Math.sin(a) / d;
  for (let i = 0; i < 3; i++) out[i] = s.u[i] * c + (s.e[i] * x + s.n[i] * y) * k;
  return out;
}
/** Inverse of offset: where a point sits on a site's local map, in metres */
export function local(s: Site, p: V3, out: [number, number] = [0, 0]): [number, number] {
  const a = dot(p, s.e), b = dot(p, s.n), c = dot(p, s.u), h = hyp(a, b);
  const k = h < 1e-12 ? R : (Math.atan2(h, c) * R) / h;
  out[0] = a * k; out[1] = b * k; return out;
}
export const bearing = (from: V3, to: V3) => { const s = site(from), l = local(s, to); return Math.atan2(l[0], l[1]); };

/** The tangent plane that travels with the aircraft */
export class Frame implements Site {
  u: V3; e: V3; n: V3;
  constructor(u: V3) { const s = site(u); this.u = s.u; this.e = s.e; this.n = s.n; }
  /** Slides the frame over the ground, in metres along its own axes */
  move(x: number, y: number) {
    const d = hyp(x, y); if (d < 1e-9) return;
    const a = d / R, c = Math.cos(a), s = Math.sin(a), tx = x / d, ty = y / d;
    const t: V3 = [0, 0, 0], u0 = this.u;
    for (let i = 0; i < 3; i++) t[i] = this.e[i] * tx + this.n[i] * ty;
    const u: V3 = [0, 0, 0], t1: V3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) { u[i] = u0[i] * c + t[i] * s; t1[i] = t[i] * c - u0[i] * s; }
    const p: V3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) p[i] = -this.e[i] * ty + this.n[i] * tx;
    for (let i = 0; i < 3; i++) { this.e[i] = t1[i] * tx - p[i] * ty; this.n[i] = t1[i] * ty + p[i] * tx; }
    this.u = norm(u);
    // keep the axes square
    const k = dot(this.e, this.u); for (let i = 0; i < 3; i++) this.e[i] -= this.u[i] * k;
    this.e = norm(this.e); this.n = cross(this.u, this.e);
  }
  /** Angle from true north to the frame's north; add it to a frame heading for a true one */
  get twist() { const e = eastAt(this.u); return Math.atan2(dot(this.n, e), dot(this.n, cross(this.u, e))); }
}

/** Beyond this the ground starts to fall away with the curve of the Earth */
const FLAT = 12000, RV = 1.7e6;
export const drop = (d: number) => (d <= FLAT ? 0 : ((d - FLAT) * (d - FLAT)) / (2 * RV));

/** Matrix that puts something built around site s into the scene; returns its distance */
export function place(f: Site, s: Site, m: Matrix4, y = 0): number {
  const a = dot(s.u, f.e), b = dot(s.u, f.n), c = dot(s.u, f.u), h = hyp(a, b);
  const ang = Math.atan2(h, c), d = ang * R;
  const dx = h < 1e-12 ? 1 : a / h, dn = h < 1e-12 ? 0 : b / h;
  // direction of travel on arrival, in the site's own axes
  const sn = Math.sin(ang), cs = Math.cos(ang);
  let te = 0, tn = 0;
  for (let i = 0; i < 3; i++) { const t = (f.e[i] * dx + f.n[i] * dn) * cs - f.u[i] * sn; te += t * s.e[i]; tn += t * s.n[i]; }
  const k = ang < 1e-6 ? 1 : ang / sn, sl = d <= FLAT ? 0 : (d - FLAT) / RV;
  const ee = te * dx + tn * k * dn, en = te * dn - tn * k * dx;
  const ne = tn * dx - te * k * dn, nn = tn * dn + te * k * dx;
  m.set(
    ee, sl * dx, -ne, d * dx,
    -sl * te, 1, sl * tn, y - drop(d),
    -en, -sl * dn, nn, -d * dn,
    0, 0, 0, 1);
  return d;
}

/** Cheap repeatable hash, 0..1 */
export function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647 - 1442695);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const n3 = (x: number, y: number, z: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const h = (i: number, j: number, k: number) => hash(xi + i, yi + j, zi + k);
  return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v), lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v), w);
};
/** Smooth noise over the globe, -1..1; size is the feature size in metres */
export const noise = (u: V3, size: number) => { const k = R / size; return n3(u[0] * k + 500, u[1] * k + 500, u[2] * k + 500) * 2 - 1; };

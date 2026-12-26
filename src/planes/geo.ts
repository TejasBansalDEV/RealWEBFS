/** Small toolkit for building flat-shaded shapes out of coloured triangles. */
import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Vector3 } from 'three';

export type P3 = [number, number, number];
export type Paint = number | ((x: number, y: number, z: number) => number);
const c = new Color(), t1 = new Vector3(), t2 = new Vector3(), t3 = new Vector3();

export class Shape {
  pos: number[] = []; col: number[] = [];
  tri(a: P3, b: P3, d: P3, paint: Paint) {
    const x = (a[0] + b[0] + d[0]) / 3, y = (a[1] + b[1] + d[1]) / 3, z = (a[2] + b[2] + d[2]) / 3;
    c.set(typeof paint === 'number' ? paint : paint(x, y, z));
    for (const p of [a, b, d]) { this.pos.push(p[0], p[1], p[2]); this.col.push(c.r, c.g, c.b); }
    return this;
  }
  quad(a: P3, b: P3, d: P3, e: P3, paint: Paint) {
    if (typeof paint === 'function') { const v = paint((a[0] + b[0] + d[0] + e[0]) / 4, (a[1] + b[1] + d[1] + e[1]) / 4, (a[2] + b[2] + d[2] + e[2]) / 4); return this.tri(a, b, d, v).tri(a, d, e, v); }
    return this.tri(a, b, d, paint).tri(a, d, e, paint);
  }
  /** Box by centre and full size */
  box(x: number, y: number, z: number, w: number, h: number, d: number, paint: Paint, top?: Paint) {
    const X = w / 2, Y = h / 2, Z = d / 2, p = (i: number, j: number, k: number): P3 => [x + i * X, y + j * Y, z + k * Z];
    this.quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), paint).quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), paint)
      .quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), paint).quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), paint)
      .quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), top ?? paint).quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), paint);
    return this;
  }
  /** Joins rings of points into a skin. Rings run anticlockwise seen from the first ring's outside. */
  skin(rings: P3[][], paint: Paint, capA = false, capB = false) {
    for (let i = 0; i + 1 < rings.length; i++) { const a = rings[i], b = rings[i + 1], n = a.length; for (let j = 0; j < n; j++) { const k = (j + 1) % n; this.quad(a[j], b[j], b[k], a[k], paint); } }
    if (capA) this.fan(rings[0], paint, false); if (capB) this.fan(rings[rings.length - 1], paint, true);
    return this;
  }
  fan(r: P3[], paint: Paint, flip: boolean) { for (let i = 1; i + 1 < r.length; i++) flip ? this.tri(r[0], r[i + 1], r[i], paint) : this.tri(r[0], r[i], r[i + 1], paint); return this; }
  /** Tube between two points */
  rod(a: P3, b: P3, ra: number, rb: number, n: number, paint: Paint, caps = true) {
    t1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); t2.set(Math.abs(t1.y) < 0.9 ? 0 : 1, Math.abs(t1.y) < 0.9 ? 1 : 0, 0).cross(t1).normalize(); t3.copy(t1).cross(t2);
    const ring = (p: P3, r: number): P3[] => Array.from({ length: n }, (_, i) => { const w = -i / n * Math.PI * 2, x = Math.cos(w) * r, y = Math.sin(w) * r; return [p[0] + t2.x * x + t3.x * y, p[1] + t2.y * x + t3.y * y, p[2] + t2.z * x + t3.z * y] as P3; });
    return this.skin([ring(a, ra), ring(b, rb)], paint, caps, caps);
  }
  add(s: Shape, m?: Matrix4) {
    if (!m) { for (const v of s.pos) this.pos.push(v); }
    else for (let i = 0; i < s.pos.length; i += 3) { t1.set(s.pos[i], s.pos[i + 1], s.pos[i + 2]).applyMatrix4(m); this.pos.push(t1.x, t1.y, t1.z); }
    for (const v of s.col) this.col.push(v); return this;
  }
  /** Mirror image across x = 0 */
  mirror() {
    const o = new Shape();
    for (let i = 0; i < this.pos.length; i += 9) for (const k of [0, 2, 1]) { o.pos.push(-this.pos[i + k * 3], this.pos[i + k * 3 + 1], this.pos[i + k * 3 + 2]); o.col.push(this.col[i + k * 3], this.col[i + k * 3 + 1], this.col[i + k * 3 + 2]); }
    return o;
  }
  /** Re-expresses the shape relative to a hinge */
  into(m: Matrix4) { const inv = m.clone().invert(), o = new Shape(); return o.add(this, inv); }
  get empty() { return this.pos.length === 0; }
  build() {
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new Float32BufferAttribute(this.col, 3)); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
}

/** Fuselage cross-section ring: z position, half width, half height, centre height, squareness */
export type Ring = [z: number, w: number, h: number, y: number, sq?: number];
export function hull(rings: Ring[], n: number): P3[][] {
  return rings.map(([z, w, h, y, sq = 1]) => Array.from({ length: n }, (_, i) => {
    const a = -(i + 0.5) / n * Math.PI * 2 + Math.PI / 2, cs = Math.cos(a), sn = Math.sin(a), e = 1 / (sq * 2 || 2) * 2;
    const f = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), e); return [f(cs) * w, y + f(sn) * h, z] as P3;
  }));
}
/** Half width and surface point of a hull at z and height y, for sticking windows on */
export function sideAt(rings: Ring[], z: number, y: number): number {
  let i = 0; while (i < rings.length - 2 && z > rings[i + 1][0]) i++;
  const a = rings[i], b = rings[i + 1], t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0] || 1))), m = (k: 1 | 2 | 3) => a[k] + (b[k] - a[k]) * t;
  const v = Math.min(0.98, Math.abs(y - m(3)) / m(2)); return m(1) * Math.sqrt(1 - v * v);
}

export interface Station { x: number; y: number; z: number; c: number; t: number }
export interface Surface { shape: Shape; hinge: Matrix4; kind: string; side: number }
/**
 * A wing half (x grows outward). Moving parts are cut out of the trailing edge
 * between span fractions and returned separately with their hinges.
 */
export function wing(st: Station[], cuts: { kind: string; a: number; b: number; hinge?: number }[], paint: Paint, trim: Paint = paint): { fixed: Shape; parts: Surface[] } {
  const span = (s: Station) => Math.hypot(s.x - st[0].x, s.y - st[0].y), total = span(st[st.length - 1]);
  const at = (f: number): Station => {
    const d = f * total; let i = 0; while (i < st.length - 2 && d > span(st[i + 1])) i++;
    const a = st[i], b = st[i + 1], t = (d - span(a)) / (span(b) - span(a) || 1), m = (k: keyof Station) => a[k] + (b[k] - a[k]) * t; return { x: m('x'), y: m('y'), z: m('z'), c: m('c'), t: m('t') };
  };
  const marks = [...new Set([0, 1, ...st.map(s => span(s) / total), ...cuts.flatMap(c => [c.a, c.b])].map(v => Math.round(v * 1e4) / 1e4))].sort((a, b) => a - b);
  const pt = (s: Station, u: number, h: number): P3 => { const dy = st[st.length - 1].y - st[0].y, dx = st[st.length - 1].x - st[0].x, l = Math.hypot(dx, dy) || 1; return [s.x - dy / l * h * s.t, s.y + dx / l * h * s.t, s.z + u * s.c]; };
  const fixed = new Shape(), parts: Surface[] = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const a = at(marks[i]), b = at(marks[i + 1]), mid = (marks[i] + marks[i + 1]) / 2, cut = cuts.find(k => mid > k.a && mid < k.b), h = cut?.hinge ?? 0.74;
    const ring = (s: Station) => cut ? [pt(s, 0, 0), pt(s, 0.12, 0.42), pt(s, 0.4, 0.55), pt(s, h, 0.34), pt(s, h, -0.12), pt(s, 0.35, -0.4), pt(s, 0.1, -0.3)] : [pt(s, 0, 0), pt(s, 0.12, 0.42), pt(s, 0.4, 0.55), pt(s, h, 0.34), pt(s, 1, 0.02), pt(s, 0.35, -0.4), pt(s, 0.1, -0.3)];
    fixed.skin([ring(a), ring(b)], paint, i === 0, i + 2 === marks.length);
  }
  for (const k of cuts) {
    const h = k.hinge ?? 0.74, s = new Shape(), pts = marks.filter(m => m >= k.a - 1e-6 && m <= k.b + 1e-6).map(at);
    s.skin(pts.map(q => [pt(q, h, 0.34), pt(q, 1, 0.02), pt(q, h, -0.12)]), trim, true, true);
    const A = pt(at(k.a), h, 0.1), B = pt(at(k.b), h, 0.1), X = new Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]).normalize(), Y = new Vector3(0, 1, 0);
    if (Math.abs(X.y) > 0.8) Y.set(-1, 0, 0);
    const Z = X.clone().cross(Y).normalize(); Y.copy(Z).cross(X); const m = new Matrix4().makeBasis(X, Y, Z).setPosition(A[0], A[1], A[2]);
    parts.push({ shape: s.into(m), hinge: m, kind: k.kind, side: 1 });
  }
  return { fixed, parts };
}
/** The other wing, with hinges flipped so the same angle moves it the same way */
export function mirrorSurface(p: Surface): Surface {
  const world = new Shape().add(p.shape, p.hinge).mirror(), X = new Vector3(), Y = new Vector3(), Z = new Vector3(), o = new Vector3().setFromMatrixPosition(p.hinge); p.hinge.extractBasis(X, Y, Z);
  X.set(X.x, -X.y, -X.z); Y.set(-Y.x, Y.y, Y.z); Z.copy(X).cross(Y); const m = new Matrix4().makeBasis(X, Y, Z).setPosition(-o.x, o.y, o.z);
  return { shape: world.into(m), hinge: m, kind: p.kind, side: -1 };
}

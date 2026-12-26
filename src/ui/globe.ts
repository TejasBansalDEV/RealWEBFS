/** A small low-poly Earth for choosing airports. */
import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, HemisphereLight, CatmullRomCurve3, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, Points, Scene, ShaderMaterial, SphereGeometry, TubeGeometry, Vector3, type WebGLRenderer } from 'three';
import { type V3, clamp, latOf, lerp, lonOf, toVec, wrap, DEG } from '../geo';
import type { Airport, WorldData } from '../world/data';
import { LOOK } from '../world/terrain';

const xyz = (u: V3, r = 1): [number, number, number] => [u[0] * r, u[2] * r, -u[1] * r]; // earth axes to scene axes
const SELECT = new Color(0xff6a3d);
/** Sample points inside a triangle, so colours average out and coasts stay clean */
const MIX = [[0.34, 0.33, 0.33], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7], [0.45, 0.45, 0.1], [0.1, 0.45, 0.45], [0.45, 0.1, 0.45]];
/** The sphere starts as an icosahedron, and each of its 20 faces is cut into CUT x CUT triangles */
const CUT = 97, T = (1 + Math.sqrt(5)) / 2, ICO = [-1, T, 0, 1, T, 0, -1, -T, 0, 1, -T, 0, 0, -1, T, 0, 1, T, 0, -1, -T, 0, 1, -T, T, 0, -1, T, 0, 1, -T, 0, -1, -T, 0, 1];
const FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
export class Globe {
  scene = new Scene(); cam = new PerspectiveCamera(34, 1, 0.01, 20); private ball = new Group(); private dots!: Points; private route: Mesh | null = null; private edge: Mesh | null = null; private open: ((a: Airport) => boolean) | null = null; private pins = new Group(); lat = 22; lon = 78; dist = 3.4; private to: { lat: number; lon: number; dist: number } | null = null; private v = new Vector3(); private px = { value: 1 }; private zoom = { value: 1 };
  constructor(private d: WorldData) {
    const look = LOOK(d.palette), G = d.globe, tris = 20 * CUT * CUT, pos = new Float32Array(tris * 9), col = new Uint8Array(tris * 9), g = new BufferGeometry(), t = new Float64Array(9); let i = 0;
    const at = (x: number, y: number, z: number) => { const la = Math.asin(clamp(y, -1, 1)) / DEG, lo = Math.atan2(-z, x) / DEG; return clamp(Math.floor((90 - la) / 180 * G.h), 0, G.h - 1) * G.w + Math.floor((lo + 540) % 360 / 360 * G.w) % G.w; };
    // corner k of the triangle in hand: u steps towards b and v steps towards c on the big face a, b, c
    const corner = (k: number, a: number, b: number, c: number, u: number, v: number) => { const w = CUT - u - v; const x = ICO[a] * w + ICO[b] * u + ICO[c] * v, y = ICO[a + 1] * w + ICO[b + 1] * u + ICO[c + 1] * v, z = ICO[a + 2] * w + ICO[b + 2] * u + ICO[c + 2] * v; const l = Math.sqrt(x * x + y * y + z * z); t[k] = x / l; t[k + 1] = y / l; t[k + 2] = z / l; };
    // written straight into compact arrays: three's own sphere makes a hundred megabytes of short-lived lists at this size
    const put = () => {
      let wet = 0, R = 0, Gr = 0, B = 0; const j = 0.965 + ((i / 3 * 7919) % 97) / 97 * 0.07;
      for (const m of MIX) { const x = t[0] * m[0] + t[3] * m[1] + t[6] * m[2], y = t[1] * m[0] + t[4] * m[1] + t[7] * m[2], z = t[2] * m[0] + t[5] * m[1] + t[8] * m[2], l = Math.sqrt(x * x + y * y + z * z), k = at(x / l, y / l, z / l); if (G.land[k] < 128) { wet++; continue; } const q = look[G.color[k]].rgb; R += q[0]; Gr += q[1]; B += q[2]; }
      const n = MIX.length - wet; if (n > MIX.length / 2 - 0.5) { const f = 1.1 / n; R *= f; Gr *= f; B *= f; } else { R = 40; Gr = 112; B = 168; }
      for (let m = 0; m < 9; m += 3) { const q = at(t[m], t[m + 1], t[m + 2]), h = G.land[q] > 127 ? 1.001 + G.height[q] / 255 * 0.02 : 1; pos[i] = t[m] * h; pos[i + 1] = t[m + 1] * h; pos[i + 2] = t[m + 2] * h; col[i] = Math.min(255, R * j); col[i + 1] = Math.min(255, Gr * j); col[i + 2] = Math.min(255, B * j); i += 3; }
    };
    for (let f = 0; f < FACES.length; f += 3) { const a = FACES[f] * 3, b = FACES[f + 1] * 3, c = FACES[f + 2] * 3; for (let u = 0; u < CUT; u++) for (let v = 0; v < CUT - u; v++) { corner(0, a, b, c, u, v); corner(3, a, b, c, u + 1, v); corner(6, a, b, c, u, v + 1); put(); if (v < CUT - u - 1) { corner(0, a, b, c, u + 1, v); corner(3, a, b, c, u + 1, v + 1); corner(6, a, b, c, u, v + 1); put(); } } }
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3, true)); const mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true }); mat.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = pow(vColor.rgb, vec3(2.0));'); }; this.ball.add(new Mesh(g, mat));
    let n = 0; for (const l of d.borders) n += Math.max(0, l.pts.length / 2 - 1); const bp = new Float32Array(n * 6); n = 0; for (const l of d.borders) for (let i = 0; i + 3 < l.pts.length; i += 2) { bp.set(xyz(toVec(l.pts[i + 1], l.pts[i]), 1.0065), n); bp.set(xyz(toVec(l.pts[i + 3], l.pts[i + 2]), 1.0065), n + 3); n += 6; }
    const bg = new BufferGeometry(); bg.setAttribute('position', new BufferAttribute(bp, 3)); this.ball.add(new LineSegments(bg, new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42 })));
    const dp = new Float32Array(d.airports.length * 3), ds = new Float32Array(d.airports.length); d.airports.forEach((a, i) => { dp.set(xyz(a.site.u, 1.012), i * 3); ds[i] = this.rank(a); });
    const dg = new BufferGeometry(); dg.setAttribute('position', new BufferAttribute(dp, 3)); dg.setAttribute('rank', new BufferAttribute(ds, 1));
    this.dots = new Points(dg, new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: this.px, zoom: this.zoom }, vertexShader: 'attribute float rank; uniform float px, zoom; varying float a; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; float face = dot(normalize(normalMatrix * position), normalize(-mv.xyz)); a = smoothstep(0.05, 0.25, face) * smoothstep(zoom - 0.12, zoom + 0.02, rank); gl_PointSize = px * mix(3.6, 8.5, rank); }', fragmentShader: 'varying float a; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (a < 0.02 || r > 1.0) discard; vec3 c = mix(vec3(1.0), vec3(0.05, 0.13, 0.2), smoothstep(0.55, 0.72, r)); gl_FragColor = vec4(c, a * smoothstep(1.0, 0.85, r));\n#include <colorspace_fragment>\n}' }));
    this.ball.add(this.dots, this.pins); this.scene.add(this.ball);
    const rim = new Mesh(new SphereGeometry(1.16, 40, 28), new ShaderMaterial({ side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending, vertexShader: 'varying vec3 n, e; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalize(normalMatrix * normal); e = normalize(-p.xyz); gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec3 n, e; void main(){ float k = pow(clamp(dot(n, -e) * 1.75, 0.0, 1.0), 3.2); gl_FragColor = vec4(vec3(0.42, 0.7, 1.0) * k, k); }' })); this.scene.add(rim);
    const s = new DirectionalLight(0xfff0d8, 3.1); s.position.set(-1.2, 1.1, 1.6); this.cam.add(s); s.target = this.cam; this.scene.add(this.cam, new HemisphereLight(0xbcd8ff, 0x6a7890, 1.25));
  }
  private rank(a: Airport) { return clamp((Math.max(...a.rw.map(r => r.len)) - 900) / 3000 + (a.rw.length > 1 ? 0.14 : 0), 0.05, 1); }
  look(u: V3, dist = 2.1) { this.to = { lat: clamp(latOf(u), -75, 75), lon: lonOf(u), dist }; }
  drag(dx: number, dy: number) { this.to = null; const k = (this.dist - 1) * 0.055; this.lon = wrap((this.lon - dx * k) * DEG) / DEG; this.lat = clamp(this.lat + dy * k, -84, 84); }
  wheel(d: number) { const t = this.to?.dist ?? this.dist; const n = clamp(1 + (t - 1) * Math.exp(d * 0.0012), 1.16, 4.2); if (this.to) this.to.dist = n; else this.dist = n; }
  /** Hides airports that are not on offer */
  only(f: ((a: Airport) => boolean) | null) { this.open = f; const r = this.dots.geometry.getAttribute('rank') as BufferAttribute; this.d.airports.forEach((a, i) => { r.array[i] = !f || f(a) ? this.rank(a) : -9; }); r.needsUpdate = true; }
  /** Outlines a room's area */
  ring(pts: V3[]) {
    if (this.edge) { this.ball.remove(this.edge); this.edge.geometry.dispose(); (this.edge.material as MeshBasicMaterial).dispose(); this.edge = null; } if (!pts.length) return;
    this.edge = new Mesh(new TubeGeometry(new CatmullRomCurve3(pts.filter((_, i) => i % 2 === 0).map(u => new Vector3(...xyz(u, 1.012))), true), 180, 0.0022, 4, true), new MeshBasicMaterial({ color: 0xffe08a })); this.ball.add(this.edge);
  }
  /** Draws the chosen route, with an optional aircraft position */
  show(from: V3 | null, to: V3 | null, plane: V3 | null = null) {
    if (this.route) { this.ball.remove(this.route); this.route.geometry.dispose(); this.route = null; } for (const c of [...this.pins.children]) { this.pins.remove(c); (c as Mesh).geometry.dispose(); }
    const start = plane ?? from; if (start && to) { const pts: Vector3[] = [], w = Math.acos(clamp(start[0] * to[0] + start[1] * to[1] + start[2] * to[2], -1, 1)), n = 64; if (w > 1e-4) for (let i = 0; i <= n; i++) { const t = i / n, a = Math.sin((1 - t) * w) / Math.sin(w), b = Math.sin(t * w) / Math.sin(w); pts.push(new Vector3(...xyz([start[0] * a + to[0] * b, start[1] * a + to[1] * b, start[2] * a + to[2] * b], 1.013 + Math.sin(t * Math.PI) * Math.min(0.16, w * 0.12)))); } if (pts.length) { this.route = new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 64, 0.0026, 5), new MeshBasicMaterial({ color: SELECT })); this.ball.add(this.route); } }
    const pin = (u: V3, c: number | Color, r: number) => { const m = new Mesh(new SphereGeometry(r, 10, 8), new MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.55 })); m.position.set(...xyz(u, 1.015)); this.pins.add(m); }; if (from) pin(from, 0xffffff, 0.0085); if (to) pin(to, SELECT, 0.0105); if (plane) pin(plane, 0x38d27f, 0.0105);
  }
  /** Screen position of a place, or null when it is on the far side */
  project(u: V3, w: number, h: number): [number, number] | null { const v = this.v.set(...xyz(u, 1.012)), c = this.cam.position; if (v.x * (c.x - v.x) + v.y * (c.y - v.y) + v.z * (c.z - v.z) < 0.02) return null; v.project(this.cam); return [(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h]; }
  pick(x: number, y: number, w: number, h: number): Airport | null {
    let best: Airport | null = null, bd = 15; for (const a of this.d.airports) { if (this.open && !this.open(a)) continue; const r = this.rank(a); if (r < this.zoom.value - 0.05) continue; const p = this.project(a.site.u, w, h); if (!p) continue; const q = Math.hypot(p[0] - x, p[1] - y) - r * 3; if (q < bd) { bd = q; best = a; } } return best;
  }
  render(gl: WebGLRenderer, w: number, h: number, dt: number, shift: number) {
    if (this.to) { const k = 1 - Math.exp(-dt * 4.5); this.lat = lerp(this.lat, this.to.lat, k); this.lon += wrap((this.to.lon - this.lon) * DEG) / DEG * k; this.dist = lerp(this.dist, this.to.dist, k); if (Math.abs(this.dist - this.to.dist) < 0.002 && Math.abs(this.lat - this.to.lat) < 0.05) this.to = null; }
    const p = toVec(this.lat, this.lon); this.cam.position.set(...xyz(p, this.dist)); this.cam.lookAt(0, 0, 0); this.cam.aspect = w / h; this.cam.fov = w < h ? 46 : 34; this.cam.setViewOffset(w, h, shift, 0, w, h); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    this.px.value = gl.getPixelRatio() * clamp(1.5 / this.dist, 0.75, 1.5); this.zoom.value = clamp((this.dist - 1.25) * 0.42, 0, 0.72); gl.render(this.scene, this.cam);
  }
  dispose() { this.scene.traverse(o => { const m = o as Mesh; m.geometry?.dispose(); if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => x.dispose()); }); }
}

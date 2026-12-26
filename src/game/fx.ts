/** Tyre smoke, fire, trails, rain, and the gates that show the way down to a runway. */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Quaternion, ShaderMaterial, Vector3, type Camera } from 'three';
import { atmos, U } from '../world/light';
import { Shape } from '../planes/geo';
import { type Frame, place } from '../geo';
import { AIM, GLIDE, type Approach } from '../sim/autopilot';

interface Puff { p: Vector3; v: Vector3; t: number; life: number; a: number; b: number; c: number; hot: boolean; spin: number }
const m = new Matrix4(), q = new Quaternion(), s = new Vector3(), ax = new Vector3(0.4, 0.8, 0.3).normalize(), col = new Color();
class Trail {
  mesh: Mesh; private g = new BufferGeometry(); private pts: Vector3[] = []; private str: number[] = []; private acc = 0; readonly N = 70;
  constructor(mat: ShaderMaterial) { this.g.setAttribute('position', new BufferAttribute(new Float32Array(this.N * 6), 3)); this.g.setAttribute('k', new BufferAttribute(new Float32Array(this.N * 2), 1)); const ix: number[] = []; for (let i = 0; i + 1 < this.N; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); this.g.setIndex(ix); this.mesh = new Mesh(this.g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; }
  update(dt: number, head: Vector3, on: number, dx: number, dz: number, every: number, width: number, cam: Camera) {
    for (const p of this.pts) { p.x -= dx; p.z -= dz; } this.acc += dt; const any = on > 0.01 || this.str.some(v => v > 0.01); this.mesh.visible = any; if (!any) { this.pts.length = this.str.length = 0; return; }
    if (this.acc > every || !this.pts.length) { this.acc = 0; this.pts.unshift(head.clone()); this.str.unshift(on); if (this.pts.length > this.N) { this.pts.pop(); this.str.pop(); } } else { this.pts[0].copy(head); this.str[0] = on; }
    const P = this.g.getAttribute('position') as BufferAttribute, K = this.g.getAttribute('k') as BufferAttribute, n = this.pts.length, side = new Vector3(), dir = new Vector3();
    for (let i = 0; i < this.N; i++) { const j = Math.min(i, n - 1), p = this.pts[j], o = this.pts[Math.min(j + 1, n - 1)], o2 = this.pts[Math.max(0, j - 1)]; dir.subVectors(o2, o); side.subVectors(p, cam.position).cross(dir).normalize().multiplyScalar(width * (0.35 + 0.65 * Math.sqrt(j / this.N))); P.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z); P.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z); const f = i >= n ? 0 : this.str[j] * (1 - j / this.N); K.setX(i * 2, f); K.setX(i * 2 + 1, f); }
    P.needsUpdate = K.needsUpdate = true;
  }
  clear() { this.pts.length = this.str.length = 0; this.mesh.visible = false; }
}
export class Effects {
  group = new Group(); private puffs: Puff[] = []; private cold: InstancedMesh; private hot: InstancedMesh; private rain: LineSegments; private drops = new Float32Array(900 * 3); private trails: Trail[]; raining = 0;
  constructor() {
    const g = new IcosahedronGeometry(1, 0); this.cold = new InstancedMesh(g, atmos(new MeshLambertMaterial({ flatShading: true, emissive: 0x30343a }), { key: 'puff' }), 220); this.hot = new InstancedMesh(g, new MeshBasicMaterial(), 120);
    for (const i of [this.cold, this.hot]) { i.frustumCulled = false; i.count = 0; i.setColorAt(0, col); i.renderOrder = 4; this.group.add(i); }
    const rg = new BufferGeometry(); rg.setAttribute('position', new BufferAttribute(new Float32Array(900 * 6), 3)); this.rain = new LineSegments(rg, new LineBasicMaterial({ color: 0xbfd0e0, transparent: true, opacity: 0.34, depthWrite: false })); this.rain.frustumCulled = false; this.rain.visible = false; this.rain.renderOrder = 7; this.group.add(this.rain); for (let i = 0; i < this.drops.length; i++) this.drops[i] = Math.random();
    const tm = new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, uniforms: U, vertexShader: 'attribute float k; varying float v; void main(){ v = k; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform vec3 uHor; uniform float uNight; varying float v; void main(){ gl_FragColor = vec4(mix(vec3(1.0), uHor, 0.25) * mix(1.0, 0.16, uNight), v * 0.6);\n#include <colorspace_fragment>\n}' });
    this.trails = [new Trail(tm), new Trail(tm)]; for (const t of this.trails) this.group.add(t.mesh);
  }
  private add(p: Vector3, v: Vector3, life: number, a: number, b: number, c: number, hot = false) { if (this.puffs.length > 320) this.puffs.shift(); this.puffs.push({ p: p.clone(), v: v.clone(), t: 0, life, a, b, c, hot, spin: Math.random() * 6 }); }
  tyres(spots: Vector3[], size: number, vel: Vector3) { for (const p of spots) for (let i = 0; i < 9; i++) this.add(p, s.set((Math.random() - 0.5) * 4, 1 + Math.random() * 2.4, (Math.random() - 0.5) * 4).addScaledVector(vel, 0.1 + Math.random() * 0.14), 0.9 + Math.random() * 0.9, size * 0.25, size * (0.8 + Math.random() * 0.7), 0xdfe2e4); }
  spray(p: Vector3, size: number, vel: Vector3, c: number) { this.add(p, s.set((Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3).addScaledVector(vel, 0.25), 0.6 + Math.random() * 0.5, size * 0.2, size * (0.6 + Math.random() * 0.5), c); }
  boom(p: Vector3, size: number, water: boolean) {
    const k = Math.sqrt(size);
    for (let i = 0; i < 46; i++) { const a = Math.random() * 6.283, u = Math.random(); this.add(p, s.set(Math.cos(a) * u * 7 * k, (4 + Math.random() * 9) * k * 0.7, Math.sin(a) * u * 7 * k), 1.4 + Math.random() * 1.6, size * 0.1, size * (0.16 + Math.random() * 0.2), water ? 0xe8f4f8 : [0x3a3a3d, 0x55524f, 0x2a2a2c][i % 3]); }
    if (!water) for (let i = 0; i < 40; i++) { const a = Math.random() * 6.283, u = Math.random(); this.add(p, s.set(Math.cos(a) * u * 5 * k, (2 + Math.random() * 7) * k * 0.7, Math.sin(a) * u * 5 * k), 0.5 + Math.random() * 0.9, size * 0.14, size * (0.1 + Math.random() * 0.16), [0xffd23f, 0xff8a1f, 0xff4f1a][i % 3], true); }
  }
  burn(p: Vector3, size: number) { if (Math.random() < 0.5) this.add(p, s.set((Math.random() - 0.5) * 2, 6 + Math.random() * 4, (Math.random() - 0.5) * 2), 2.6, size * 0.05, size * 0.22, 0x37373a); if (Math.random() < 0.6) this.add(p, s.set((Math.random() - 0.5) * 3, 4, (Math.random() - 0.5) * 3), 0.5, size * 0.09, size * 0.02, 0xff8a1f, true); }
  clear() { this.puffs.length = 0; for (const t of this.trails) t.clear(); }
  /** dx, dz: how far the scene slid under us this frame */
  update(dt: number, dx: number, dz: number, vel: Vector3, cam: Camera, tips: [Vector3, Vector3], vapour: number, contrail: number, size: number) {
    let a = 0, b = 0;
    for (const p of this.puffs) { p.t += dt; p.p.x += p.v.x * dt - dx; p.p.z += p.v.z * dt - dz; p.p.y += p.v.y * dt; p.v.multiplyScalar(Math.exp(-dt * 1.9)); }
    this.puffs = this.puffs.filter(p => p.t < p.life);
    for (const p of this.puffs) { const f = p.t / p.life, r = (p.a + (p.b - p.a) * Math.min(1, f * 2.2)) * (f > 0.45 ? 1 - ((f - 0.45) / 0.55) ** 2 : 1); q.setFromAxisAngle(ax, p.spin + f * 1.5); m.compose(p.p, q, s.setScalar(Math.max(0.001, r))); const im = p.hot ? this.hot : this.cold, i = p.hot ? b++ : a++; if (i < im.instanceMatrix.count) { im.setMatrixAt(i, m); im.setColorAt(i, col.set(p.c)); } }
    this.cold.count = Math.min(a, 220); this.hot.count = Math.min(b, 120); for (const i of [this.cold, this.hot]) if (i.count) { i.instanceMatrix.needsUpdate = true; i.instanceColor!.needsUpdate = true; }
    const far = contrail > vapour; this.trails.forEach((t, i) => t.update(dt, tips[i], Math.max(contrail, vapour), dx, dz, far ? 0.16 : 0.03, far ? size * 0.07 : 0.16, cam));
    this.rain.visible = this.raining > 0.02;
    if (this.rain.visible) {
      const P = this.rain.geometry.getAttribute('position') as BufferAttribute, B = 46, D = this.drops, vx = -vel.x, vy = -11 - vel.y, vz = -vel.z, L = 0.022, c = cam.position;
      for (let i = 0; i < 900; i++) { const j = i * 3; D[j] = (D[j] + vx * dt / B + 100) % 1; D[j + 1] = (D[j + 1] + vy * dt / B + 100) % 1; D[j + 2] = (D[j + 2] + vz * dt / B + 100) % 1; const x = c.x + (D[j] - 0.5) * B, y = c.y + (D[j + 1] - 0.5) * B, z = c.z + (D[j + 2] - 0.5) * B; P.setXYZ(i * 2, x, y, z); P.setXYZ(i * 2 + 1, x - vx * L, y - vy * L, z - vz * L); }
      P.needsUpdate = true; (this.rain.material as LineBasicMaterial).opacity = 0.34 * this.raining;
    }
  }
}

/** A line of square gates down the glidepath */
export class Gates {
  group = new Group(); private mesh: Mesh | null = null; target: Approach | null = null; on = true; private mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false });
  constructor() {
    this.group.matrixAutoUpdate = false; // gates melt away as you reach them and grow faint in the distance
    this.mat.onBeforeCompile = s => { s.vertexShader = 'varying float vD;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vD = length(mvPosition.xyz);'); s.fragmentShader = 'varying float vD;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= smoothstep(150.0, 620.0, vD) * mix(1.0, 0.45, smoothstep(3000.0, 9000.0, vD));'); };
  }
  aim(p: Approach | null, stand: number, size: number) {
    if (p === this.target) return; this.target = p; if (this.mesh) { this.group.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; } if (!p) return;
    const g = new Shape();
    for (let i = 0, b = 520; b < 10500; i++, b += 640 + i * 40) {
      const w = Math.min(130, 34 + size * 0.75 + b * 0.007), h = w * 0.62, t = 0.62 + b * 0.0004, x = p.x - p.ux * b, y = p.y - p.uy * b, H = p.airport.elev + stand + (b + AIM) * GLIDE, c = i % 2 ? 0xf6f0e6 : 0xff6a3d, rx = p.uy, ry = -p.ux;
      const at = (a: number, v: number): [number, number, number] => [x + rx * a, H + v, -(y + ry * a)], L = Math.min(w, h) * 0.32; // corners only, so the view stays open
      for (const sx of [1, -1]) for (const sy of [1, -1]) { g.rod(at(sx * w / 2, sy * h / 2), at(sx * (w / 2 - L), sy * h / 2), t, t, 4, c); g.rod(at(sx * w / 2, sy * h / 2), at(sx * w / 2, sy * (h / 2 - L)), t, t, 4, c); }
    }
    this.mesh = new Mesh(g.build(), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.group.add(this.mesh);
  }
  update(f: Frame, show: boolean) { this.group.visible = false; if (!this.target || !this.on || !show) return; const d = place(f, this.target.airport.site, this.group.matrix, 0); this.group.matrixWorldNeedsUpdate = true; this.group.visible = d < 24000; }
}

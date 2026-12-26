/**
 * Sun, sky, haze and the shared material tweaks that make simple shapes look
 * lit by a real atmosphere. Distant things fade into exactly the colour the sky
 * has behind them, which is what sells the scale.
 */
import {
  BackSide, Color, DirectionalLight, HemisphereLight, Material, Mesh, PMREMGenerator, Scene, ShaderMaterial,
  SphereGeometry, type Texture, Vector3, type WebGLRenderer, type WebGLRenderTarget, Points, BufferGeometry, Float32BufferAttribute,
} from 'three';
import { clamp, DEG, lerp, rng, smooth } from '../geo';

export const U = {
  uSun: { value: new Vector3(0, 1, 0) }, uZen: { value: new Color() }, uHor: { value: new Color() }, uMid: { value: new Color() }, uGlow: { value: new Color() }, uBlue: { value: new Color() },
  uFog: { value: new Vector3(1e-5, 1 / 2600, 0) }, // density at sea level, falloff, camera height
  uNight: { value: 0 }, uTime: { value: 0 }, uSunCol: { value: new Color() }, uCloud: { value: 0 },
};
const SKY = /* glsl */`
uniform vec3 uSun, uZen, uHor, uMid, uGlow, uBlue; uniform vec3 uFog; uniform float uNight, uTime; uniform vec3 uSunCol;
vec3 skyColor(vec3 d) {
  float y = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
  vec3 c = mix(mix(uHor, uMid, smoothstep(0.0, 0.2, y)), uZen, smoothstep(0.1, 0.85, y));
  float low = pow(1.0 - y, 5.0);
  c += uGlow * (pow(s, 5.0) * 0.55 * low + pow(s, 28.0) * 0.5 + pow(s, 240.0) * 0.9);
  return c;
}
vec3 haze(vec3 col, vec3 toEye) {
  float dist = length(toEye); vec3 d = -toEye / max(dist, 1e-3);
  float dy = d.y * dist * uFog.y, thin = abs(dy) < 1e-3 ? 1.0 : (1.0 - exp(-dy)) / dy;
  float f = 1.0 - exp(-dist * uFog.x * exp(-max(uFog.z, 0.0) * uFog.y) * thin);
  vec3 far = skyColor(normalize(vec3(d.x, max(d.y, 0.0) + 0.015, d.z)));
  return mix(col, mix(uBlue, far, smoothstep(0.1, 0.85, f)), clamp(f * 1.02, 0.0, 1.0));
}`;

/** Hooks a material up to the shared sky and haze. Extra code can be spliced in too. */
export function atmos<T extends Material>(m: T, extra?: { key: string; vertex?: [string, string][]; fragment?: [string, string][]; uniforms?: Record<string, { value: unknown }>; head?: string; vhead?: string }): T {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, extra?.uniforms);
    sh.vertexShader = 'varying vec3 vEye;\n' + (extra?.vhead ?? '') + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vEye = (vec4(-mvPosition.xyz, 0.0) * viewMatrix).xyz;');
    for (const [a, b] of extra?.vertex ?? []) sh.vertexShader = sh.vertexShader.replace(a, b);
    for (const [a, b] of extra?.fragment ?? []) sh.fragmentShader = sh.fragmentShader.replace(a, b);
    sh.fragmentShader = 'varying vec3 vEye;\n' + SKY + '\n' + (extra?.head ?? '') + '\n' + sh.fragmentShader.replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = haze(gl_FragColor.rgb, vEye);\n#include <tonemapping_fragment>');
  };
  m.customProgramCacheKey = () => 'atmos-' + (extra?.key ?? '');
  return m;
}

// Colours by height of the sun, in degrees
interface Key { a: number; zen: string; mid: string; hor: string; glow: string; blue: string; sun: string; si: number; sky: string; gnd: string; hi: number; ex: number }
const KEYS: Key[] = [
  { a: -14, zen: '#050c20', mid: '#0a1733', hor: '#13264a', glow: '#000000', blue: '#0b1730', sun: '#8fb0ff', si: 0.55, sky: '#5a7cc4', gnd: '#1c2436', hi: 0.6, ex: 1.2 },
  { a: -6, zen: '#0c1d47', mid: '#3a3f78', hor: '#a0607a', glow: '#b0452a', blue: '#26305a', sun: '#9fb0ff', si: 0.4, sky: '#7788c8', gnd: '#322e40', hi: 0.8, ex: 1.15 },
  { a: 0, zen: '#1f4a94', mid: '#c987a0', hor: '#ff9a58', glow: '#ff6a26', blue: '#6d6790', sun: '#ff8440', si: 1.7, sky: '#9aa8d8', gnd: '#6a4e48', hi: 1.15, ex: 1.05 },
  { a: 6, zen: '#2a68bc', mid: '#a9bfd4', hor: '#ffcf96', glow: '#ff9238', blue: '#8f9fc0', sun: '#ffad5c', si: 3.5, sky: '#a9c0ec', gnd: '#80664e', hi: 1.2, ex: 1.0 },
  { a: 17, zen: '#2470d0', mid: '#7fb9ea', hor: '#f3ead2', glow: '#ffbe70', blue: '#8dbbe6', sun: '#ffdca4', si: 4.0, sky: '#b6d4fa', gnd: '#8d7c60', hi: 1.3, ex: 0.97 },
  { a: 50, zen: '#1c68d2', mid: '#63abee', hor: '#d6ecfb', glow: '#ffe6bc', blue: '#86bdf0', sun: '#fff1da', si: 4.2, sky: '#c0dcff', gnd: '#92866c', hi: 1.35, ex: 0.92 },
];
const ca = new Color(), cb = new Color();
function key(alt: number) {
  let i = 0; while (i < KEYS.length - 2 && alt > KEYS[i + 1].a) i++;
  const p = KEYS[i], q = KEYS[i + 1], t = clamp((alt - p.a) / (q.a - p.a), 0, 1);
  return { col: (k: 'zen' | 'mid' | 'hor' | 'glow' | 'blue' | 'sun' | 'sky' | 'gnd', out: Color) => out.copy(ca.set(p[k])).lerp(cb.set(q[k]), t), num: (k: 'si' | 'hi' | 'ex') => lerp(p[k], q[k], t) };
}

export type Weather = 'clear' | 'cloudy' | 'hazy' | 'storm';

export class Light {
  sun = new DirectionalLight(0xffffff, 3); hemi = new HemisphereLight(0xffffff, 0x888888, 1);
  dome: Mesh; stars: Points; dir = new Vector3(); elevation = 40; night = 0; hour = 17.2; weather: Weather = 'clear';
  env: Texture | null = null; private rt: WebGLRenderTarget | null = null; private pm: PMREMGenerator; private envScene = new Scene(); private lastEnv = -99;
  envUsers: { envMap: Texture | null; needsUpdate: boolean }[] = [];
  constructor(private gl: WebGLRenderer, scene: Scene) {
    const mat = new ShaderMaterial({
      side: BackSide, depthWrite: false, depthTest: false, uniforms: U,
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 d; ${SKY}
        void main(){ vec3 n = normalize(d); vec3 c = skyColor(n);
          float s = dot(n, uSun); float disc = smoothstep(0.99955, 0.99975, s);
          c += uSunCol * disc * mix(9.0, 1.4, uNight) * step(-0.08, uSun.y);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new Mesh(new SphereGeometry(10, 24, 16), mat); this.dome.frustumCulled = false; this.dome.renderOrder = -10;
    const r = rng(7), pos: number[] = [], siz: number[] = [];
    for (let i = 0; i < 1100; i++) { const z = r() * 0.98 + 0.02, a = r() * 6.283, q = Math.sqrt(1 - z * z); pos.push(q * Math.cos(a), z, q * Math.sin(a)); siz.push(Math.pow(r(), 5) * 2.4 + 0.9); }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('size', new Float32BufferAttribute(siz, 1));
    this.stars = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { ...U, uPx: { value: 1 } },
      vertexShader: 'attribute float size; uniform float uPx; varying float h; void main(){ h = position.y; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; gl_PointSize = size * uPx; }',
      fragmentShader: 'uniform float uNight; varying float h; void main(){ float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.9, 0.95, 1.0), smoothstep(0.5, 0.1, r) * uNight * smoothstep(0.0, 0.35, h)); }',
    }));
    this.stars.frustumCulled = false; this.stars.renderOrder = -9;
    const s = this.sun; s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.06; s.shadow.radius = 2.5;
    scene.add(this.dome, this.stars, s, s.target, this.hemi);
    this.pm = new PMREMGenerator(gl);
    this.envScene.add(new Mesh(this.dome.geometry, mat));
  }

  /** hour: 0..24 local time. northTwist turns compass north into scene north. */
  update(hour: number, lat: number, twist: number, camY: number, view: number) {
    this.hour = hour;
    // a friendly sun: rises due east at 6, sets due west at 18, never far overhead
    const t = (hour - 6) / 12 * Math.PI, peak = clamp(68 - Math.abs(lat) * 0.6, 22, 64);
    const el = Math.sin(t) * peak; this.elevation = el;
    const day = el > -7, az0 = 90 + (hour - 6) * 15, az = ((day ? az0 : az0 + 150) * DEG) - twist, e = (day ? Math.max(el, -5) : 38) * DEG;
    this.dir.set(Math.sin(az) * Math.cos(e), Math.sin(e), -Math.cos(az) * Math.cos(e));
    const k = key(el), cloudy = this.weather === 'cloudy' ? 0.35 : this.weather === 'storm' ? 0.85 : this.weather === 'hazy' ? 0.25 : 0;
    U.uSun.value.copy(this.dir); k.col('zen', U.uZen.value); k.col('hor', U.uHor.value); k.col('mid', U.uMid.value); k.col('glow', U.uGlow.value); k.col('blue', U.uBlue.value); k.col('sun', U.uSunCol.value);
    this.night = 1 - smooth(-9, 3, el); U.uNight.value = this.night;
    if (cloudy) { // grey everything a little
      const l = lerp(0.42, 0.03, this.night) * (this.weather === 'storm' ? 0.55 : 1); ca.setRGB(l, l * 1.04, l * 1.1);
      U.uZen.value.lerp(ca, cloudy * 0.8); U.uHor.value.lerp(ca, cloudy * 0.7); U.uMid.value.lerp(ca, cloudy * 0.8); U.uBlue.value.lerp(ca, cloudy * 0.7); U.uGlow.value.multiplyScalar(1 - cloudy);
    }
    // thinner air means darker blue overhead
    U.uZen.value.multiplyScalar(lerp(1, 0.42, smooth(1500, 5200, camY))); U.uMid.value.multiplyScalar(lerp(1, 0.72, smooth(1500, 5200, camY)));
    const thick = this.weather === 'hazy' ? 3.4 : this.weather === 'storm' ? 2.6 : this.weather === 'cloudy' ? 1.35 : 1;
    U.uFog.value.set(1.45 / view * thick, 1 / 2300, camY);
    this.sun.color.copy(U.uSunCol.value); this.sun.intensity = k.num('si') * (1 - cloudy * 0.75);
    k.col('sky', this.hemi.color); k.col('gnd', this.hemi.groundColor); this.hemi.intensity = k.num('hi') * (1 + cloudy * 0.25);
    this.gl.toneMappingExposure = k.num('ex');
    this.stars.visible = this.night > 0.05; (this.stars.material as ShaderMaterial).uniforms.uPx.value = this.gl.getPixelRatio() * 1.3;
    const sig = el + camY / 260 + cloudy * 40;
    if (Math.abs(sig - this.lastEnv) > 2.5) { this.lastEnv = sig; this.bake(); }
  }
  /** Reflections for the aircraft */
  private bake() {
    const rt = this.pm.fromScene(this.envScene, 0.02, 0.1, 100, { size: 64 }); this.rt?.dispose(); this.rt = rt; this.env = rt.texture;
    for (const u of this.envUsers) u.envMap = this.env;
  }
  /** Keeps the shadow map tight around the action. reach is half its width in metres. */
  shadows(x: number, y: number, z: number, reach: number) {
    const s = this.sun, c = s.shadow.camera, step = reach * 2 / 2048;
    if (Math.abs(c.right - reach) > 0.5) { c.left = c.bottom = -reach; c.right = c.top = reach; c.near = 1; c.far = 2400; c.updateProjectionMatrix(); }
    x = Math.round(x / step) * step; z = Math.round(z / step) * step;
    const d = this.dir.y < 0.07 ? tmp.copy(this.dir).setY(0.07).normalize() : this.dir;
    s.target.position.set(x, y, z); s.position.set(x, y, z).addScaledVector(d, 1200);
  }
}
const tmp = new Vector3();

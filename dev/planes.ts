// Developer page: renders one or more aircraft for a visual check.
import { PerspectiveCamera, Scene, WebGLRenderer, NeutralToneMapping, PCFShadowMap, Mesh, PlaneGeometry, MeshLambertMaterial, Color } from 'three';
import { Light } from '../src/world/light'; import { PlaneModel } from '../src/planes/model'; import { SPECS } from '../src/planes/specs';
const q = new URLSearchParams(location.search), gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); document.body.append(gl.domElement); gl.setSize(innerWidth, innerHeight);
gl.toneMapping = NeutralToneMapping; gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; gl.autoClear = false;
const scene = new Scene(), light = new Light(gl, scene), cam = new PerspectiveCamera(30, 1, 0.5, 4000); light.update(+(q.get('h') ?? 16.4), 20, 0, 0, 40000);
const ids = (q.get('p') ?? 'all') === 'all' ? SPECS.map(s => s.id) : q.get('p')!.split(','), cols = Math.ceil(Math.sqrt(ids.length * innerWidth / innerHeight / 1.6)), rows = Math.ceil(ids.length / cols);
const ground = new Mesh(new PlaneGeometry(900, 900), new MeshLambertMaterial({ color: new Color(0x6d7568) })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
gl.clear();
ids.forEach((id, i) => {
  const s = SPECS.find(x => x.id === id)!, m = new PlaneModel(s); m.paint.envMap = m.glass.envMap = light.env; const y = -Math.min(...s.wheels.map(w => w.p[1])); m.root.position.y = y; scene.add(m.root);
  const gear = +(q.get('g') ?? 1); m.pose(null, 0.016, +(q.get('n') ?? 0), { gear, flap: +(q.get('f') ?? 0), n: +(q.get('rpm') ?? 0) }); ground.visible = gear === 1; light.shadows(0, 0, 0, s.L * 0.8);
  const W = innerWidth / cols, H = innerHeight / rows; gl.setViewport((i % cols) * W, innerHeight - (Math.floor(i / cols) + 1) * H, W, H); gl.setScissor((i % cols) * W, innerHeight - (Math.floor(i / cols) + 1) * H, W, H); gl.setScissorTest(true); cam.aspect = W / H; cam.updateProjectionMatrix();
  const a = +(q.get('a') ?? 215) / 57.3, e = +(q.get('e') ?? 14) / 57.3, d = Math.max(s.L, s.b) * +(q.get('d') ?? 1.75); cam.position.set(Math.sin(a) * Math.cos(e) * d, y + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d); cam.lookAt(0, y + s.L * 0.01, 0); cam.updateMatrixWorld(); gl.render(scene, cam); scene.remove(m.root);
});
(window as unknown as { done: boolean }).done = true;

import './ui/style.css';
import { Color, Group, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer, WebGLRenderTarget, DirectionalLight, HemisphereLight, type Matrix4 } from 'three';
import { type V3, clamp, distance, latOf, lerp, local, lonOf, offset, place, site, smooth, toVec, wrap, Frame } from './geo';
import { WorldData, type Airport } from './world/data';
import { World } from './world/world';
import { Light, U } from './world/light';
import { LAMP_PX } from './world/airport';
import { Aircraft } from './sim/flight';
import { Autopilot, bestApproach, onApproach, type Approach } from './sim/autopilot';
import { SPECS, specById, KT } from './planes/specs';
import { PlaneModel } from './planes/model';
import { Cockpit } from './planes/cockpit';
import { Input } from './game/input';
import { Effects, Gates } from './game/fx';
import { Sound } from './game/audio';
import { alongside, departure, finalDistance, finish, judge, lineUp, onFinal, windAt, windFor, ROUGH, WIND, type Landing } from './game/route';
import { Party } from './game/party';
import type { Mate } from './net/mate';
import { $, Hud, narrow } from './ui/hud';
import { Globe } from './ui/globe';
import { Menu, Picker, crashCard, keysCard, load, pauseCard, place as town, reportCard, save, type Settings } from './ui/menu';

type Screen = 'load' | 'menu' | 'globe' | 'flight' | 'pause' | 'report';
type View = 'chase' | 'cockpit' | 'window' | 'flyby';
const VIEWS: Record<View, string> = { chase: 'Chase view', cockpit: 'Cockpit', window: 'Window seat', flyby: 'Fly-by' };
/** Passenger window for each aircraft: x, y, z in body axes */
const SEAT: Record<string, [number, number, number]> = { c172: [-0.5, 0.55, 0.1], b737: [-1.95, 0.85, 4.6], a320: [-2.05, 0.9, 4.8], b747: [-3.35, 0.9, 11], a380: [-3.7, 1.2, 13], dash8: [-1.42, 0.55, 3.4], bizjet: [-0.92, 0.35, -1.6], f16: [-0.5, 0.95, -2.6], spitfire: [-0.5, 1.05, 1.2], concorde: [-1.5, 0.6, -5] };
const touch = matchMedia('(pointer: coarse)').matches;
const v = new Vector3(), w = new Vector3(), qa = new Quaternion(), qb = new Quaternion(), qc = new Quaternion(), UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0), BACK = new Vector3(0, 0, 1);

/** Undoes tools/share.mjs: a list of base64 lines, for hosts that only hand out text files */
function plain(file: Uint8Array) {
  const lines = JSON.parse(new TextDecoder().decode(file)) as string[], out = new Uint8Array(lines.reduce((n, l) => n + l.length * 0.75 - (l.endsWith('==') ? 2 : l.endsWith('=') ? 1 : 0), 0)); let o = 0;
  for (const l of lines) { const b = atob(l); for (let i = 0; i < b.length; i++) out[o++] = b.charCodeAt(i); } return out;
}

export class Game {
  gl: WebGLRenderer; scene = new Scene(); cam = new PerspectiveCamera(48, 1, 1, 160000); light: Light; data = new WorldData(); world!: World;
  ac!: Aircraft; ap!: Autopilot; model!: PlaneModel; cockpit: Cockpit | null = null; input = new Input(); fx = new Effects(); gates = new Gates(); sound = new Sound(); hud!: Hud; menu!: Menu; picker!: Picker; globe: Globe | null = null; party!: Party;
  set: Settings = load(); screen: Screen = 'load'; view: View = 'chase'; from!: Airport; to!: Airport; target: Approach | null = null; warp = 1; landing: Landing | null = null; elapsed = 0; total = 1; hour = 17;
  private last = 0; private acc = 0; rig = new Quaternion(); private zoom = 1; private orbit = { yaw: 0, pitch: 0, hold: 0 }; private shake = 0; private fly: { x: number; y: number; z: number; far: number } | null = null; private spin = 0.9; private seq = 0; private over = { country: -1, city: '', t: 0 }; private tags: { el: HTMLElement; km: HTMLElement; site: { u: V3; e: V3; n: V3 }; y: number; to: number }[] = []; private tagT = 0; private endT = -1; private once = new Set<string>(); private flash = 0; private ratio = 1; private slowT = 0; private slowN = 0; apT = 0; hot: 'from' | 'to' | 'map' | 'area' = 'to'; lon0 = 0; private queue: string[] = []; private windDir = 0; private windV = 0; private wasGround = true; private noTouch = 0;
  constructor() {
    this.gl = new WebGLRenderer({ canvas: $<HTMLCanvasElement>('view'), antialias: true, powerPreference: 'high-performance', stencil: false }); const g = this.gl; g.toneMapping = NeutralToneMapping; g.shadowMap.enabled = true; g.shadowMap.type = PCFShadowMap; g.autoClear = false; g.setClearColor(0x17384c);
    this.light = new Light(g, this.scene); this.scene.add(this.fx.group, this.gates.group); addEventListener('resize', () => this.size()); this.ratio = this.top(); this.size();
  }
  /** Sharpest picture worth drawing on this screen */
  private top() { const r = devicePixelRatio || 1, px = innerWidth * innerHeight, cap = Math.sqrt((this.set.gfx === 'light' ? 0.95e6 : 2.6e6) / px); return Math.min(r, this.set.gfx === 'light' ? 1 : 2, Math.max(0.6, cap)); }
  size() { const g = this.gl; g.setPixelRatio(this.ratio); g.setSize(innerWidth, innerHeight, false); this.cam.aspect = innerWidth / innerHeight; }

  async boot() {
    const bar = (p: number) => document.querySelector<HTMLElement>('#veil i')!.style.setProperty('--p', p * 100 + '%'); const src = document.documentElement.dataset.map ?? 'data/world.bin', text = src.endsWith('.json'), r = await fetch(new URL(src, document.baseURI)); if (!r.ok || !r.body) throw new Error('The map did not download');
    const size = +(r.headers.get('content-length') ?? 0) || (text ? 5.5e6 : 4.1e6), parts: Uint8Array[] = []; let n = 0; const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; bar(Math.min(0.92, n / size * 0.92)); }
    let all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } parts.length = 0; if (text) all = plain(all); await this.data.open(all); await document.fonts.load('700 16px "B612 Mono"').catch(() => {});
    const s = this.set; if (!this.data.byCode.has(s.from)) s.from = 'DEL'; if (!this.data.byCode.has(s.to)) s.to = 'BOM';
    this.world = new World(this.data, this.scene); this.hud = new Hud(this.data); this.wire(); this.quality(); this.queue = SPECS.map(p => p.id); await this.stage(); bar(1); this.show('menu'); $('veil').classList.add('gone'); requestAnimationFrame(t => { this.last = t; this.loop(t); }); this.party.invited();
  }
  private wire() {
    const m = this.menu = new Menu(this.data, this.set), s = this.set; m.onPlane = () => void this.stage(); m.onRoute = () => void this.stage(); m.onSky = () => { this.party.setSky(); this.sky(); }; m.onGo = () => void this.start(s.start); m.onGlobe = k => this.openGlobe(k); m.onSound = () => this.sound.mute(!s.sound); this.sound.muted = !s.sound; $('keysBtn').onclick = () => this.keys();
    const p = this.picker = new Picker(this.data); p.onSelect = a => { if (this.hot === 'area') this.look3(a); else this.globe!.look(a.site.u, 1.9); this.drawRoute(a); }; p.onOk = a => this.chosen(a); p.onBack = () => this.closeGlobe(); p.onSize = i => { this.party.size = i; }; this.party = new Party(this); p.only = a => this.hot === 'area' || this.party.allows(a);
    this.input.onKey = k => this.key(k); this.input.invert = s.invert;
    this.hud.bind({ throttle: t => { if (!this.ap.on) this.ac.c.throttle = t; }, flap: i => { this.ac.c.flap = i; }, gear: () => this.key('KeyG'), yoke: y => { this.input.touch = y; }, key: (k, down) => { if (k === 'KeyB') this.held = down; else if (down) this.key(k); } }, () => this.ac.spec.flaps.length, () => this.ac.c);
    $('mapBtn').onclick = () => this.openGlobe('map');
    const c = $('view'), pt = new Map<number, [number, number]>(); let moved = 0, gap = 0;
    c.addEventListener('pointerdown', e => { pt.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; c.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.(); });
    c.addEventListener('pointermove', e => { const q = pt.get(e.pointerId); if (!q) return; const dx = e.clientX - q[0], dy = e.clientY - q[1]; q[0] = e.clientX; q[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (pt.size === 2) { const [a, b] = [...pt.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) this.wheel((gap - d) * 4); gap = d; return; } if (this.screen === 'globe') this.globe?.drag(dx, dy); else { this.orbit.yaw -= dx * 0.005; this.orbit.pitch = clamp(this.orbit.pitch + dy * 0.004, -1.2, 1.2); this.orbit.hold = 3; } });
    const up = (e: PointerEvent) => { if (!pt.delete(e.pointerId)) return; gap = 0; if (this.screen === 'globe' && moved < 6) { const a = this.globe?.pick(e.clientX, e.clientY, innerWidth, innerHeight); if (a) this.picker.choose(a); } }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    $('fleet').addEventListener('wheel', e => { if (!e.deltaX) $('fleet').scrollLeft += e.deltaY; }, { passive: true }); c.addEventListener('wheel', e => { e.preventDefault(); this.wheel(e.deltaY); }, { passive: false }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.screen === 'flight') this.pause(); });
  }
  private held = false;
  private wheel(d: number) { if (this.screen === 'globe') this.globe?.wheel(d); else this.zoom = clamp(this.zoom * Math.exp(d * 0.001), 0.45, 4); }
  private quality() { const f = this.set.gfx; this.world.quality = f === 'light' ? 0.6 : 1; this.world.terrain.quality = f === 'light' ? 1.15 : 1.5; this.world.terrain.trees = f === 'light' ? 0.5 : 1; this.ratio = this.top(); this.size(); this.gates.on = this.set.gates; this.sound.talk = this.set.talk; this.sound.mute(!this.set.sound); this.input.invert = this.set.invert; }
  show(s: Screen) { this.screen = s; $('menu').hidden = s !== 'menu'; $('globe').hidden = s !== 'globe'; $('hud').hidden = s !== 'flight'; $('pause').hidden = s !== 'pause'; $('report').hidden = s !== 'report'; $('tags').hidden = s !== 'flight'; this.input.active = s === 'flight'; if (s !== 'flight') { this.sound.quiet(); this.input.clear(); this.held = false; } }

  // ------------------------------------------------------------ setting up a flight
  spec() { return specById(this.set.plane); }
  async veil(text: string, job: () => Promise<void>) { const e = $('veil'); $('veilT').textContent = text; e.classList.remove('gone'); await new Promise(r => setTimeout(r, 180)); await job(); e.classList.add('gone'); }
  /** Builds the scenery around a point before showing it */
  private async settle(u: V3, alt: number) {
    await this.data.want(u, 0.05); const f = new Frame(u); for (let i = 0; i < 400; i++) { this.world.update(f, alt, this.far(alt), 60); if (!this.world.waiting && i > 2) break; await new Promise(r => setTimeout(r, 0)); }
  }
  private far(alt: number) { return clamp(34000 + alt * 19, 34000, this.set.gfx === 'light' ? 60000 : 100000); }
  sky() { const s = this.set, wx = s.weather; this.light.weather = wx; this.hour = s.hour; const c = this.world.clouds; c.cover = { clear: 0.2, cloudy: 0.62, hazy: 0.1, storm: 0.8 }[wx]; c.base = (wx === 'storm' ? 620 : wx === 'cloudy' ? 900 : 1100) + (this.world.hs.height(this.ac.frame.u) > 600 ? 1300 : 0); this.fx.raining = wx === 'storm' ? 1 : 0; this.windV = WIND[wx]; }
  /** Parks the chosen aircraft on the departure runway */
  async stage() {
    const n = ++this.seq, s = this.set; this.from = this.data.byCode.get(s.from)!; this.to = this.data.byCode.get(s.to)!; if (this.from === this.to) this.to = this.data.byCode.get(s.from === 'BOM' ? 'DEL' : 'BOM')!;
    const far = !this.ac || distance(this.ac.frame.u, this.from.site.u) > 9000, p = departure(this.from, this.to.site.u), job = async () => { await this.data.want(this.from.site.u, 0.05); if (n !== this.seq) return; this.make(p.airport.site.u); this.park(p); this.ac.n.fill(0); this.aim(); this.sky(); await this.settle(this.ac.frame.u, this.ac.alt); };
    if (far && this.screen !== 'load') await this.veil(`Setting up at ${town(this.from)}`, job); else await job();
  }
  /** Lines up on the runway, clear of anyone else in the room */
  private park(p: Approach) { lineUp(this.ac, p, this.party.spot(a => { const x = this.ac.spec.L * 0.5 + 45 + a; return offset(p.airport.site, p.x + p.ux * x, p.y + p.uy * x); }, p.len)); }
  /** Builds the aircraft's looks, when they have changed */
  dress() {
    const sp = this.spec(), tint = this.party.tint(), look = `${sp.id}/${tint?.tail ?? ''}`; if (this.look === look) return; this.look = look; const old = this.model;
    if (old) { this.scene.remove(old.root); this.light.envUsers = this.light.envUsers.filter(x => x !== old.paint as never && x !== old.glass as never); old.dispose(); } if (old?.spec !== sp) { this.cockpit?.dispose(); this.cockpit = null; } const m = this.model = new PlaneModel(sp, tint ?? undefined); this.light.envUsers.push(m.paint as never, m.glass as never); m.paint.envMap = m.glass.envMap = this.light.env; this.scene.add(m.root);
  }
  private look = '';
  private make(u: V3) {
    this.dress(); const sp = this.spec();
    const ac = this.ac = new Aircraft(sp, this.world.hs, u); ac.assist = this.set.mode === 'easy'; ac.c.flap = sp.takeoffFlap; ac.flap = sp.takeoffFlap / (sp.flaps.length - 1); this.ap = new Autopilot(ac, q => this.world.hs.height(q)); this.landing = null; this.endT = -1; this.warp = 1; this.elapsed = 0; this.once.clear(); this.fx.clear(); this.shake = 0; this.over = { country: -1, city: '', t: 1.5 }; this.fly = null; this.wasGround = true; this.noTouch = 0;
  }
  private aim() { const o = this.ac.anyWheel ? this.from.site.u : this.ac.frame.u; this.target = bestApproach(this.to, o); this.gates.aim(this.target, this.ac.standing(), this.ac.spec.b); this.total = distance(this.ac.frame.u, this.to.site.u); this.lon0 = lonOf(this.ac.frame.u); this.windDir = windFor(this.target, this.from); }
  async start(how: 'runway' | 'final' | Mate) {
    this.sound.start(); this.sound.chime(); const s = this.set, mate = typeof how === 'string' ? null : how, ready = how === 'runway' && this.screen === 'menu' && this.ac.anyWheel;
    if (mate) { const to = this.data.airports[mate.said.to]; if (this.party.allows(to)) { if (s.from === to.code) s.from = s.to; s.to = to.code; } }
    if (!ready) { this.seq++; this.from = this.data.byCode.get(s.from)!; this.to = this.data.byCode.get(s.to)!; const at = how === 'final' ? this.to : this.from, p = how === 'final' ? bestApproach(this.to, this.from.site.u) : departure(this.from, this.to.site.u); await this.veil(mate ? `Catching up with ${mate.name}` : how === 'final' ? `Joining the approach to ${town(this.to)}` : `Setting up at ${town(this.from)}`, async () => { await this.data.want(mate?.u ?? at.site.u, 0.05); this.make(mate?.u ?? at.site.u); if (mate) { alongside(this.ac, mate); this.wasGround = false; } else if (how === 'final') { onFinal(this.ac, p, finalDistance(this.ac.spec)); this.wasGround = false; } else { this.park(p); this.ac.n.fill(0); } this.aim(); this.sky(); await this.settle(this.ac.frame.u, this.ac.alt); this.rig.copy(this.ac.q); }); }
    this.ac.assist = s.mode === 'easy'; this.hud.reset(); this.view = 'chase'; this.zoom = 1; this.orbit = { yaw: 0, pitch: 0, hold: 0 }; this.show('flight'); this.acc = 0; this.last = performance.now(); if (mate) alongside(this.ac, mate); this.party.room?.nudge(); if (mate) this.hud.toast(`Beside ${mate.name}`, `On the way to ${town(this.to)}`); else this.hud.toast(how === 'final' ? `Runway ${this.target!.name}, ${town(this.to)}` : `${town(this.from)} to ${town(this.to)}`, how === 'final' ? 'Follow the gates down' : `${this.ac.spec.name}, cleared for take-off`);
  }
  private pause() { this.show('pause'); pauseCard(this.set, { resume: () => this.show('flight'), again: () => void this.start('runway'), final: () => void this.start('final'), hangar: () => this.hangar(), keys: () => this.keys(), changed: () => this.quality(), room: this.party.room ? 'Room' : 'Fly with friends', friends: () => this.party.sheet() }); $('pause').querySelector('button')?.focus({ preventScroll: true }); }
  private keys() { const k = $('keys'); const from = this.screen; if (from === 'flight') this.pause(); k.hidden = false; keysCard(() => { k.hidden = true; }); k.querySelector('button')!.focus({ preventScroll: true }); k.scrollTop = 0; }
  hangar() { this.set.from = this.from.code; this.set.to = this.to.code; this.menu.draw(); this.show('menu'); const s = this.ac; if (s.crashed || !s.anyWheel || distance(s.frame.u, this.from.site.u) > this.from.rad) void this.veil(`Setting up at ${town(this.from)}`, async () => { await this.stage(); }); else void this.stage(); }

  // ------------------------------------------------------------ globe
  openGlobe(k: 'from' | 'to' | 'map' | 'area') {
    if (k !== 'map' && this.screen !== 'menu' || k === 'map' && this.screen !== 'flight') return; this.hot = k; this.globe ??= new Globe(this.data); const cur = k === 'from' || k === 'area' ? this.from : this.to, zone = this.party.area; this.picker.mid = zone?.mid ?? null; this.show('globe'); this.globe.only(k === 'area' || !zone ? null : this.party.allows); this.globe.ring(k === 'area' || !zone ? [] : zone.ring); this.picker.about = k === 'area' ? a => this.party.preview(a) : null; this.picker.size(k === 'area' ? this.party.size : -1);
    if (k === 'area') { this.picker.open('Where will you all fly?', 'Make a room around', null, cur); this.globe.lat = clamp(latOf(cur.site.u), -70, 70); this.globe.lon = lonOf(cur.site.u) - 14; this.globe.dist = 2.9; this.look3(cur); this.drawRoute(cur); if (!touch) $('gFind').focus(); return; }
    this.picker.open(k === 'from' ? 'Where do you start?' : k === 'to' ? 'Where to?' : 'You are here', k === 'from' ? 'Start in' : 'Fly to', k === 'from' ? this.to : this.from, cur); const u = k === 'map' ? this.ac.frame.u : cur.site.u; this.globe.lat = clamp(latOf(u), -70, 70); this.globe.lon = lonOf(u) - 14; this.globe.dist = 2.9; this.globe.look(u, 2.1); this.drawRoute(cur); if (!touch && k !== 'map') $('gFind').focus();
  }
  /** Far enough out to see the whole room */
  private look3(a: Airport) { const i = this.party.size, low = [1.6, 3.4, 7, 0][i]; this.globe!.look(toVec(clamp(a.lat - low, -80, 80), a.lon), [1.42, 1.86, 2.7, 3.3][i]); } // a little south, so the card does not cover the circle
  private drawRoute(a: Airport) { const g = this.globe!, k = this.hot; if (k === 'area') { g.show(null, a.site.u); return; } g.show(k === 'from' ? a.site.u : this.from.site.u, k === 'from' ? this.to.site.u : a.site.u, k === 'map' ? this.ac.frame.u : null); }
  private closeGlobe() { this.globe?.dispose(); this.globe = null; this.show(this.hot === 'map' ? 'flight' : 'menu'); }
  private chosen(a: Airport) {
    const k = this.hot, s = this.set; if (k === 'area') { this.closeGlobe(); void this.party.make(a); return; } if (k === 'map') { this.to = a; s.to = a.code; save(s); this.aim(); if (this.ap.on) this.ap.engage(a); this.closeGlobe(); this.hud.toast(`New destination: ${town(a)}`); return; }
    if (k === 'from') { if (a === this.to) s.to = s.from; s.from = a.code; } else { if (a === this.from) s.from = s.to; s.to = a.code; } save(s); this.menu.draw(); this.closeGlobe(); void this.stage();
  }

  // ------------------------------------------------------------ keys
  key(k: string) {
    if (k === 'KeyU') { this.set.sound = !this.set.sound; save(this.set); this.sound.mute(!this.set.sound); this.menu.draw(); if (this.screen === 'flight') this.hud.toast(this.set.sound ? 'Sound on' : 'Sound off', '', 1.2); return; }
    if (k === 'Escape') { if (!$('room').hidden) $('room').hidden = true; else if (!$('keys').hidden) $('keys').hidden = true; else if (this.screen === 'flight') this.pause(); else if (this.screen === 'pause') this.show('flight'); else if (this.screen === 'globe') this.closeGlobe(); return; }
    if (k === 'KeyM' && this.screen === 'globe' && this.hot === 'map' && document.activeElement !== $('gFind')) { this.closeGlobe(); return; } if (this.screen !== 'flight') return; const c = this.ac.c, s = this.ac.spec, say = (t: string, x = '') => this.hud.toast(t, x, 1.4);
    if (k === 'KeyH') this.keys(); else if (k === 'KeyM') this.openGlobe('map');
    else if (k === 'KeyG') { if (!s.retract) say('The gear is fixed on this one'); else if (this.ac.anyWheel) say('Not while the wheels are on the ground'); else { c.gear = !c.gear; this.sound.click(); say(c.gear ? 'Gear coming down' : 'Gear coming up'); } }
    else if (k === 'KeyF' || k === 'KeyV') { const n = clamp(c.flap + (k === 'KeyF' ? 1 : -1), 0, s.flaps.length - 1); if (n !== c.flap) { c.flap = n; this.sound.click(); say(`Flaps ${s.flaps[n].name.toLowerCase()}`); } }
    else if (k === 'KeyX' && s.spoilers) { c.spoiler = !c.spoiler; this.sound.click(); } else if (k === 'KeyR' && s.reverse) { if (!this.ac.anyWheel) say('Reverse only works on the ground'); else { c.reverse = !c.reverse; if (c.reverse) c.throttle = 0; this.sound.click(); } }
    else if (k === 'KeyC') { const o = Object.keys(VIEWS) as View[]; this.view = o[(o.indexOf(this.view) + 1) % o.length]; this.orbit = { yaw: 0, pitch: 0, hold: 0 }; this.fly = null; say(VIEWS[this.view]); }
    else if (k === 'KeyP') { if (this.ap.on) { this.ap.disengage(); say('You have control'); } else if (!this.landing) { this.ap.engage(this.to, this.ac.anyWheel ? this.from.site.u : this.ac.frame.u); this.target = this.ap.target; this.gates.aim(this.target, this.ac.standing(), s.b); this.apT = 0; this.hud.toast('Autopilot on', `Flying you to ${town(this.to)}`, 2.4); this.sound.chime(); } }
    else if (k === 'KeyT' && this.party.room) say('Time is the same for everyone in a room'); else if (k === 'KeyT') { const top = this.ap.on ? 8 : 4; if (!this.calm()) { this.warp = 1; say('Not this low'); } else { this.warp = this.warp >= top ? 1 : this.warp * 2; say(`Time ${this.warp}×`); } }
    else if (k === 'KeyL') { this.set.gates = this.gates.on = !this.gates.on; save(this.set); say(this.gates.on ? 'Landing gates on' : 'Landing gates off'); } else if (k === 'KeyK') { this.input.mouse = !this.input.mouse; say(this.input.mouse ? 'Mouse is the yoke' : 'Mouse yoke off'); }
  }
  /** High enough, and far enough from landing, for faster time */
  private calm() { const a = this.ac; return !a.crashed && a.agl > 240 && !a.stalled && (this.left() > 13000 + a.speed * 12 || distance(a.frame.u, this.to.site.u) > 30000); }
  left() { return this.ap.on && this.ap.target ? this.ap.remaining() : distance(this.ac.frame.u, this.to.site.u); }

  // ------------------------------------------------------------ one frame
  loop = (t: number) => { requestAnimationFrame(this.loop); const dt = clamp((t - this.last) / 1000, 0.001, 0.1); this.last = t; this.frame(dt); };
  frame(dt: number) {
    const ac = this.ac, ex = ac.frame, p0: V3 = [...ex.u]; let gone = 0;
    if (this.screen === 'globe') { this.gl.clear(); this.globe!.render(this.gl, innerWidth, innerHeight, dt, !narrow() ? -innerWidth * 0.12 : 0); this.party.globe(); return; }
    const go = this.screen === 'flight' || this.screen === 'report' || this.landing !== null && this.screen !== 'pause'; let dx = 0, dy = 0;
    if (go) { const a: [number, number] = this.sim(dt); dx = a[0]; dy = a[1]; gone = 1; } void p0; void gone;
    this.world.clouds.shift(dx, dy); this.world.wind = this.windDir; const camAlt = ac.alt, view = this.far(camAlt);
    this.world.update(ac.frame, camAlt, view, this.screen === 'flight' ? 5 : 9); if (this.elapsed % 1 < dt) this.data.ready(ac.frame.u, 0.045);
    const lon = lonOf(ac.frame.u), hr = this.party.room ? this.party.hour(lon) : go ? this.set.hour + this.elapsed * 6 / 3600 + wrap((lon - this.lon0) / 57.2958) * 57.2958 / 15 : this.set.hour; this.hour = (hr + 48) % 24; U.uTime.value += dt;
    this.light.update(this.hour, latOf(ac.frame.u), ac.frame.twist, camAlt, view); this.lightning(dt); const low = ac.agl < 260; this.light.shadows(0, low ? ac.ground : ac.alt, 0, this.set.gfx === 'light' ? 160 : [70, 110, 170, 260, 400].find(r => r > ac.spec.L * 1.35 + (low ? ac.agl * 1.2 : 0)) ?? 400);
    this.world.clouds.update(ac.alt, this.set.weather === 'storm'); LAMP_PX.value = innerHeight * this.gl.getPixelRatio() * 0.9;
    const m = this.model; m.root.position.set(0, ac.alt, 0); m.root.quaternion.copy(ac.q); m.pose(this.screen === 'menu' ? ac : ac, dt * (this.screen === 'pause' ? 0 : 1), this.light.night); this.camera(dt, dx, dy);
    const tips: [Vector3, Vector3] = [v.clone(), v.clone()]; const cold = ac.alt > 3050 && !ac.spec.prop ? smooth(3050, 3400, ac.alt) * 0.75 : 0; tips.forEach((q, i) => { const e = ac.spec.engines[i ? ac.spec.engines.length - 1 : 0].p, side = i ? 1 : -1; cold ? q.set(e[0], e[1], e[2] + ac.spec.L * 0.12) : q.set(side * ac.spec.b * 0.49, ac.spec.points[2]?.[1] ?? 0, ac.spec.points[2]?.[2] ?? 0); q.applyQuaternion(ac.q); q.y += ac.alt; });
    if (go) this.fx.update(dt, dx, -dy, ac.vel, this.cam, tips, smooth(ac.spec.kind === 'fighter' ? 3.2 : 1.7, ac.spec.kind === 'fighter' ? 6 : 2.3, ac.load) * (ac.anyWheel ? 0 : 1), this.view === 'cockpit' ? 0 : cold, ac.spec.b); else if (this.screen === 'menu') this.fx.update(dt, 0, 0, v.set(0, 0, 0), this.cam, tips, 0, 0, 1);
    this.party.frame(dt); this.gates.update(ac.frame, this.screen === 'flight' && !ac.anyWheel && !this.landing);
    const inside = this.view === 'cockpit' && this.screen !== 'menu' && !ac.crashed && !!this.cockpit; m.root.visible = !inside; this.gl.clear(); this.gl.render(this.scene, this.cam);
    if (inside) { this.gl.clearDepth(); this.gl.render(this.cockpit!.scene, this.cockpit!.cam); }
    if (this.screen === 'flight') { const left = this.left(); this.hud.update(ac, dt, { seat: inside, target: this.target, from: this.from, left, total: this.total, secs: left / Math.max(ac.speed, 25) / this.warp, ap: this.ap.on, warp: this.warp, cam: VIEWS[this.view], braking: this.input.brake > 0 || this.held, night: this.light.night, dots: this.party.dots(), ring: this.party.area?.ring ?? [] }); this.advise(dt); this.names(dt); this.sound.update(ac, this.view === 'cockpit' || this.view === 'window', dt, this.fx.raining, this.view === 'flyby' ? clamp(120 / this.cam.position.distanceTo(m.root.position), 0.05, 1) : 1); }
    if (this.queue.length && this.screen === 'menu') this.thumb(this.queue.shift()!); this.adapt(dt);
  }
  /** Lowers or raises sharpness to keep motion smooth */
  private adapt(dt: number) {
    if (this.set.gfx !== 'auto' || document.hidden) return; this.slowT += dt; if (++this.slowN < 45) return; const ms = this.slowT / this.slowN * 1000; this.slowT = this.slowN = 0; const top = this.top(), r = this.ratio; if (ms > 26 && r > 0.62) this.ratio = Math.max(0.6, r * 0.86); else if (ms < 17.6 && r < top) this.ratio = Math.min(top, r * 1.05); if (Math.abs(this.ratio - r) > 0.01) this.size();
  }
  private lightning(dt: number) { if (this.set.weather !== 'storm') return; this.flash = Math.max(0, this.flash - dt * 5); if (Math.random() < dt * 0.09) { this.flash = 1; const wait = 400 + Math.random() * 2200; setTimeout(() => { if (this.screen === 'flight') this.sound.thud(0.9, 38); }, wait); } if (this.flash > 0) { this.light.hemi.intensity += this.flash * 2.4; U.uZen.value.addScalar(this.flash * 0.16); U.uHor.value.addScalar(this.flash * 0.2); } }

  /** Runs the physics and returns how far we moved over the ground */
  private sim(dt: number): [number, number] {
    const ac = this.ac, c = ac.c, i = this.input, H = 1 / 120; i.update(dt); if (this.held) i.brake = 1; let x = 0, y = 0; const flying = this.screen === 'flight';
    if (this.ap.on && flying && i.hands && this.apT > 0.4) { this.ap.disengage(); this.hud.toast('You have control', '', 2); } this.apT += dt;
    if (!this.ap.on) { const k = flying ? 1 : 0; c.pitch = i.pitch * k; c.roll = i.roll * k; c.yaw = i.yaw * k; c.throttle = clamp(c.throttle + i.lift * dt * 0.5 * k, 0, 1); c.brake = flying ? i.brake : 0; if (this.landing && !flying) { c.brake = 1; c.throttle = 0; } }
    if (c.throttle > 0.05 && !c.reverse || ac.speed > 5) { if (flying) c.parking = false; } if (this.warp > 1 && !this.calm()) { this.warp = 1; this.hud.toast('Back to normal time', '', 1.6); }
    const th = this.windDir - ac.frame.twist, wv = windAt(this.windV, ac.agl); ac.wind.set(Math.sin(th) * wv, 0, -Math.cos(th) * wv); ac.turbulence = ROUGH[this.set.weather];
    this.acc += dt * this.warp; let n = Math.min(Math.floor(this.acc / H), 110); this.acc -= n * H; if (this.acc > H) this.acc = 0;
    while (n-- > 0) { if (this.ap.on) this.ap.update(H); ac.step(H); x += ac.vel.x * H; y -= ac.vel.z * H; } this.elapsed += dt * this.warp;
    if (!ac.crashed && ac.agl < 900 && !ac.anyWheel && this.world.hits(ac.frame.u, ac.alt, Math.min(7, ac.spec.b * 0.2))) ac.crash('You flew into a building');
    if (!ac.crashed && ac.anyWheel && ac.speed > 6 && this.world.hits(ac.frame.u, ac.alt, 2)) ac.crash('You taxied into a building'); this.events(dt); return [x, y];
  }
  private events(dt: number) {
    const ac = this.ac, m = this.model, size = ac.spec.L;
    for (const e of ac.events.splice(0)) {
      if (e.type === 'touch') {
        if (ac.crashed) continue;
        this.sound.tyres(clamp(-e.vs / 4, 0, 1)); this.fx.tyres(m.wheelSpots(), clamp(ac.spec.b * 0.07, 0.5, 3.4), ac.vel); this.shake = clamp(-e.vs * 0.5, 0.3, 2); this.noTouch = 0;
        if (this.landing) { this.landing.bounces++; continue; } if (this.elapsed < 3) continue; const l = this.landing = judge(this.data, ac.frame.u, ac.track, ac.frame.twist, e); this.warp = 1; this.hud.toast(l.fpm < 130 ? 'Butter' : l.fpm < 260 ? 'Smooth touchdown' : l.fpm < 480 ? 'Touchdown' : 'Ouch', `${l.fpm} feet per minute${l.onRunway ? `, ${Math.abs(l.off).toFixed(0)} m off the centreline` : ''}`, 3.2);
      } else if (e.type === 'liftoff') { if (this.wasGround) { this.wasGround = false; this.once.add('air'); } }
      else if (e.type === 'crash') { this.warp = 1; this.ap.disengage(); this.sound.quiet(); this.sound.boom(); v.set(0, ac.ground + 1, 0); this.fx.boom(v, clamp(size * 0.5, 6, 34), ac.water); this.shake = 3; this.why = e.why; this.endT = 2.6; if (!ac.water) this.scorch = 9; if (this.view !== 'chase') { this.view = 'chase'; this.rig.copy(ac.q); } }
      else if (e.type === 'collapse') { this.sound.thud(1.6, 50); this.landing?.broken.push('The landing gear folded. Come down slower: aim for under 300 feet per minute.'); this.hud.toast('The gear folded'); } else if (e.type === 'scrape') { this.sound.tyres(1); this.landing?.broken.push(ac.gear < 0.5 ? 'You landed on the belly. Press G for the gear before the runway.' : 'Something scraped the ground. Keep the wings level and the nose lower.'); }
      else if (e.type === 'gearDamage') { this.hud.toast('The gear tore off', `It only comes down below ${Math.round(ac.spec.gearMax / KT)} knots`); this.sound.thud(1.2, 60); }
    }
    if (this.scorch > 0) { this.scorch -= dt; this.fx.burn(v.set(0, ac.ground + 1, 0), clamp(size * 0.5, 6, 30)); }
    if (this.landing && !ac.anyWheel && !ac.onGround) { this.noTouch += dt; if (this.noTouch > 9 && ac.agl > 40) { this.landing = null; this.noTouch = 0; this.hud.toast('Going around', 'Back into the air for another try'); } } else this.noTouch = 0;
    if (ac.anyWheel && ac.squash.some(q => q > 0.02) && ac.c.brake > 0.5 && ac.speed > 38 && Math.random() < dt * 14) this.fx.spray(m.wheelSpots()[Math.floor(Math.random() * 2)] ?? v, clamp(ac.spec.b * 0.05, 0.4, 2), ac.vel, 0xd5d8da);
    if (this.landing && this.endT < 0 && !ac.crashed && ac.speed < 1.6 && (ac.anyWheel || ac.onGround)) this.endT = 0.7;
    if (this.endT >= 0 && this.screen === 'flight') { this.endT -= dt; if (this.endT < 0) { this.show('report'); if (ac.crashed) { crashCard(this.why, { again: () => void this.start('runway'), final: () => void this.start('final'), hangar: () => this.hangar() }); if ((ac as Aircraft).water) this.scorch = 0; } else { this.sound.chime(); const l = finish(this.landing!); this.ap.disengage(); reportCard(l, this.set, { on: a => { const old = this.from; this.from = a; this.to = old === a ? this.to : old; this.set.from = a.code; this.set.to = this.to.code; save(this.set); this.menu.draw(); this.show('menu'); void this.stage().then(() => this.openGlobe('to')); }, again: () => void this.start('final'), hangar: () => this.hangar() }); } $('report').querySelector('button')?.focus({ preventScroll: true }); } }
    // where are we now?
    this.over.t -= dt; if (this.over.t < 0 && this.screen === 'flight') { this.over.t = 0.7; const o = this.world.over(ac.frame.u), name = this.data.countries[o.country]?.name ?? '', city = o.city?.name ?? ''; $('where').textContent = city ? `${city}\n${name}` : name; if (o.country !== this.over.country && o.country !== 0) { if (this.over.country > 0 || this.over.country === 0 && this.elapsed > 20) this.hud.toast(name, 'Crossing the border'); this.over.country = o.country; } else if (city && city !== this.over.city && this.elapsed > 25 && !ac.anyWheel) this.hud.toast(city, 'Below you now', 2.2); if (o.country === 0 && this.over.country < 0) this.over.country = 0; this.over.city = city; }
  }
  private why = ''; private scorch = 0;

  // ------------------------------------------------------------ camera
  private camera(dt: number, dx: number, dy: number) {
    const ac = this.ac, s = ac.spec, cam = this.cam, o = this.orbit, menu = this.screen === 'menu' || this.screen === 'load', D = s.cam; o.hold -= dt; const inside = this.view === 'cockpit' && !menu && !ac.crashed;
    if (o.hold < 0 && !menu) { const k = Math.exp(-dt * 2.2); o.yaw = wrap(o.yaw) * k; o.pitch *= k; } this.shake = Math.max(0, this.shake - dt * 2.4); let near = clamp(D * 0.12, 0.6, 8), fov = 48; cam.up.copy(UP);
    const rough = this.shake + (ac.anyWheel ? smooth(8, 80, ac.speed) * 0.22 : 0) + (ac.stalled ? 0.5 : 0) + ac.turbulence * 0.25 * (ac.anyWheel ? 0 : 1) + ac.burner * 0.1, t = performance.now() / 1000;
    if (menu || this.screen === 'report') {
      this.spin += dt * (menu ? 0.045 : 0.09); const a = this.spin + o.yaw - ac.heading, e = clamp(0.13 + o.pitch * 0.6, 0.03, 1.2), d = (menu ? Math.max(s.b, s.L) * 1.32 : D * 1.15) * clamp(this.zoom, 0.6, 2.2) * (cam.aspect < 1 ? 1.75 : 1); v.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(d); cam.position.set(v.x, Math.max(ac.ground + 1.6, ac.alt + v.y), v.z); cam.lookAt(0, ac.alt + (menu ? -s.L * 0.015 : 0), 0); fov = 40; near = Math.min(near, d * 0.1); this.rig.copy(ac.q);
    } else if (inside) {
      this.cockpit ??= new Cockpit(s); const look = { yaw: o.yaw, pitch: clamp(-o.pitch, -0.9, 0.9) - 0.17 }; this.cockpit.update(ac, dt, this.light, look, cam.aspect, rough, this.target ? (() => { const l = local(ac.frame, this.to.site.u); return { bearing: Math.atan2(l[0], l[1]) + ac.frame.twist, km: this.left() * 15 / 1000 }; })() : null);
      v.set(...s.eye).applyQuaternion(ac.q); cam.position.set(v.x, ac.alt + v.y, v.z); cam.quaternion.copy(this.cockpit.cam.quaternion); fov = this.cockpit.cam.fov; near = 1.2;
    } else if (this.view === 'window') {
      v.set(...(SEAT[s.id] ?? [-2, 1, 3])).applyQuaternion(ac.q); cam.position.set(v.x, ac.alt + v.y, v.z); qb.setFromAxisAngle(UP, (s.b > 25 && s.id !== 'concorde' ? 0.95 : 1.9) + o.yaw); qc.setFromAxisAngle(RIGHT, -0.13 - o.pitch); cam.quaternion.copy(ac.q).multiply(qb).multiply(qc); fov = 58; near = 0.25;
    } else if (this.view === 'flyby') {
      const far = 190 + ac.speed * 2.1; if (this.fly) { this.fly.x -= dx; this.fly.z += dy; } if (!this.fly || Math.hypot(this.fly.x, this.fly.z) > far * 1.15) { const h = ac.track, side = Math.random() < 0.5 ? 1 : -1, off = D * 0.55 + 14; this.fly = { x: Math.sin(h) * far * 0.8 + Math.cos(h) * off * side, z: -Math.cos(h) * far * 0.8 + Math.sin(h) * off * side, y: ac.alt + ac.vel.y * 1.6 + (Math.random() - 0.35) * D * 0.4, far }; const u = offset(ac.frame, this.fly.x, -this.fly.z); this.fly.y = Math.max(this.fly.y, this.world.hs.height(u) + 3); }
      cam.position.set(this.fly.x, this.fly.y, this.fly.z); cam.lookAt(0, ac.alt, 0); const d = cam.position.length(); fov = clamp(D * 2.6 / Math.hypot(this.fly.x, this.fly.z, ac.alt - this.fly.y) * 57.3, 9, 55); near = clamp(d * 0.04, 0.6, 6); near = Math.min(near, 4);
    } else {
      // follow the nose loosely; fighters can take the camera right over the top
      const h = ac.speed > 25 && !ac.anyWheel ? ac.track : ac.heading, wild = s.bank > 90 ? Math.max(smooth(0.6, 1, Math.abs(ac.pitch)), smooth(1.25, 1.75, Math.abs(ac.bank))) : 0; qa.setFromAxisAngle(UP, -h); qb.setFromAxisAngle(RIGHT, clamp(ac.anyWheel ? 0 : ac.path * 0.62, -0.5, 0.5)); qc.setFromAxisAngle(BACK, -ac.bank * 0.14); qa.multiply(qb).multiply(qc); if (wild) qa.slerp(ac.q, wild); this.rig.slerp(qa, 1 - Math.exp(-dt * lerp(2.6, 5, wild)));
      qb.setFromAxisAngle(UP, o.yaw); qc.setFromAxisAngle(RIGHT, -0.135 - o.pitch); cam.quaternion.copy(this.rig).multiply(qb).multiply(qc); const d = D * this.zoom * (1 + ac.burner * 0.08) * (cam.aspect < 0.9 ? 1.35 : 1); v.set(0, 0, 1).applyQuaternion(cam.quaternion).multiplyScalar(d); w.set(0, 1, 0).applyQuaternion(this.rig).multiplyScalar(d * 0.1); cam.position.set(v.x + w.x, ac.alt + v.y + w.y, v.z + w.z); const u = offset(ac.frame, cam.position.x, -cam.position.z), gy = this.world.hs.height(u) + 1.8; if (cam.position.y < gy) cam.position.y = gy; fov = 48 + smooth(60, 330, ac.speed) * 9;
    }
    if (!inside && rough > 0.01) { const k = rough * 0.0028; cam.rotateX(Math.sin(t * 43) * k + Math.sin(t * 71) * k * 0.6); cam.rotateY(Math.sin(t * 37 + 2) * k * 0.7); }
    cam.fov = cam.aspect < 0.8 && !inside ? fov * 1.18 : fov; cam.near = near; cam.far = this.far(ac.alt) * 1.5 + 9000; if (menu && !narrow()) cam.setViewOffset(innerWidth, innerHeight, innerWidth * 0.12, innerHeight * 0.07, innerWidth, innerHeight); else if (menu) cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.27, innerWidth, innerHeight); else if (this.screen === 'report' && innerWidth >= 1000) cam.setViewOffset(innerWidth, innerHeight, innerWidth * 0.18, 0, innerWidth, innerHeight); else cam.clearViewOffset(); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }

  // ------------------------------------------------------------ names in the world, advice
  private names(dt: number) {
    const ac = this.ac, box = $('tags'); this.tagT -= dt;
    if (this.tagT < 0) {
      this.tagT = 0.8; const u = ac.frame.u, list: { t: string; s: { u: V3; e: V3; n: V3 }; y: number; to: number; dest?: boolean }[] = []; if (!ac.anyWheel && !this.landing) list.push({ t: `${this.to.code} ${town(this.to)}`, s: this.to.site, y: this.to.elev + 90, to: 1e9, dest: true });
      for (const m of this.world.marks()) if (distance(m.site.u, u) < 11000) list.push({ t: m.name, s: m.site, y: m.h + 12, to: 11000 }); if (!ac.anyWheel) for (const c of this.data.citiesNear(u, 24000).sort((a, b) => b.pop - a.pop).slice(0, 6)) if (town(this.to) !== c.name) list.push({ t: c.name, s: c.site, y: this.world.hs.height(c.site.u) + 210, to: 24000 });
      while (this.tags.length > list.length) this.tags.pop()!.el.remove(); list.forEach((l, i) => { let g = this.tags[i]; if (!g) { const el = document.createElement('span'), t = document.createElement('i'), k = document.createElement('small'); t.style.fontStyle = 'normal'; el.append(t, k); box.append(el); g = this.tags[i] = { el, km: k, site: l.s, y: 0, to: 0 }; } g.site = l.s; g.y = l.y; g.to = l.to; g.el.className = l.dest ? 'dest' : ''; if (g.el.firstChild!.textContent !== l.t) g.el.firstChild!.textContent = l.t; const d = (l.dest ? this.left() : distance(l.s.u, u)) * 15 / 1000; g.km.textContent = l.dest || d > 40 ? `${Math.round(d)} km` : ''; });
    }
    const used: [number, number][] = []; for (const g of this.tags) { place(ac.frame, g.site, this.pm, g.y); v.setFromMatrixPosition(this.pm); const d = Math.hypot(v.x, v.z); v.project(this.cam); const x = (v.x * 0.5 + 0.5) * innerWidth, y = (0.5 - v.y * 0.5) * innerHeight, ok = v.z < 1 && x > 40 && x < innerWidth - 60 && y > 70 && y < innerHeight - 60 && !used.some(q => Math.abs(q[0] - x) < 120 && Math.abs(q[1] - y) < 28); if (ok) used.push([x, y]); g.el.style.opacity = ok ? String(g.to > 1e8 ? 1 : 0.92 * smooth(g.to, g.to * 0.7, d) || 0) : '0'; if (ok) g.el.style.transform = `translate(${x.toFixed(1)}px,${(y - 24).toFixed(1)}px)`; }
  }
  private pm: Matrix4 = new Group().matrix;
  private advise(dt: number) {
    const ac = this.ac, s = ac.spec, c = ac.c, L = this.left(), app = this.target ? onApproach(this.target, ac.frame.u) : { before: 1e9, off: 0 }, near = L < 16000 && !this.wasGround, sink = -ac.vs, kt = (m: number) => Math.round(m / KT / 5) * 5; void dt;
    // warnings
    let warn = '', soft = false; if (!ac.crashed && !ac.anyWheel && !ac.onGround) { const own = this.data.airportsNear(ac.frame.u, 9000).some(a => a.rw.some(r => { const l = local(a.site, ac.frame.u), q = (l[0] - r.x1) * r.ux + (l[1] - r.y1) * r.uy, z = Math.abs(-(l[0] - r.x1) * r.uy + (l[1] - r.y1) * r.ux); return q > -7000 && q < r.len + 7000 && z < 900; })); const f = offset(ac.frame, ac.vel.x * 7, -ac.vel.z * 7), ahead = ac.alt + ac.vel.y * 7 - this.world.hs.height(f) - ac.standing();
      if (ac.stalled) warn = 'STALL'; else if (ac.saving) warn = 'TOO SLOW'; else if (!own && (ahead < 25 && sink > 3 || ac.agl < 320 && sink > 13) || own && ac.agl < 260 && sink > 9 + ac.agl * 0.03) warn = 'PULL UP'; else if (s.retract && ac.agl < 190 && sink > 1 && !c.gear && ac.ias < s.vapp * 1.6) warn = 'GEAR IS UP'; else if (ac.overspeed) { warn = 'TOO FAST'; soft = true; } else if (ac.ias > s.flaps[c.flap].max * 1.04) { warn = 'FLAPS: SLOW DOWN'; soft = true; } else if (s.retract && c.gear && ac.ias > s.gearMax * 1.05) { warn = 'GEAR: SLOW DOWN'; soft = true; } } this.hud.warn(warn, soft);
    // one tip at a time
    const T = touch, k = (a: string, b: string) => T ? b : a; let tip = '';
    if (ac.crashed || this.landing && ac.speed < 2) tip = ''; else if (this.landing) tip = this.ap.on ? '' : c.reverse || !s.reverse || ac.speed < 30 ? (ac.speed > 4 ? k('Hold [B] to brake', 'Hold Brakes to stop') : '') : k('[R] for reverse thrust, hold [B] to brake', 'Reverse, then hold Brakes');
    else if (this.ap.on) tip = this.apT < 7 ? k('The autopilot is flying. Touch the arrow keys any time to take over', 'The autopilot is flying. Move the yoke to take over') : ac.agl > 500 && this.warp === 1 && this.calm() && this.apT < 40 ? this.party.room ? k('[C] changes the view, [M] opens the map', '') : k('[T] speeds up time, [C] changes the view, [M] opens the map', 'Tap Time to speed things up') : '';
    else if (ac.anyWheel && !near) tip = c.throttle < 0.75 ? k('Hold [W] for full power', 'Slide Thrust to the top') : ac.ias < s.vr * 0.97 ? (ac.speed < 8 ? k('Power is building. Steer with [A] [D]', 'Power is building') : `Lift off at ${kt(s.vr)} knots`) : ac.assist ? k('Now hold [↓] to lift the nose', 'Now pull the yoke down to lift the nose') : k('Tap [↓] to lift the nose gently, and mind the tail', 'Ease the yoke down to lift the nose gently');
    else if (!near && this.elapsed < 240 && s.retract && c.gear && ac.agl > 18 && ac.vs > 0) tip = k('Wheels up: press [G]', 'Wheels up: tap Gear'); else if (!near && c.flap > 0 && ac.agl > 120 && ac.ias > s.vr * 1.25) tip = k('Flaps up: press [V]', 'Flaps up: slide Flaps to the top');
    else if (!near && ac.agl > 260 && this.elapsed < 150) tip = k(`Follow the orange mark on the compass. [P] hands over to the autopilot${this.party.room ? '' : ', [T] speeds up time'}`, 'Follow the orange mark, or tap Autopilot');
    else if (near && app.before < 14000) { const want = s.vapp * (app.before > 5000 ? 1.35 : 1.06); tip = ac.agl < clamp(ac.speed * 0.16, 5, 14) ? k('Power off [S] and ease the nose up [↓]', 'Power off and ease the nose up') : ac.ias > want * 1.2 ? k(`Slow down to ${kt(want)} knots: less power [S]${s.spoilers ? ', air brakes [X]' : ''}`, `Slow down to ${kt(want)} knots`) : c.flap < s.landFlap && ac.ias < s.flaps[Math.min(c.flap + 1, s.flaps.length - 1)].max ? k('More flaps: press [F]', 'More flaps') : s.retract && !c.gear && ac.ias < s.gearMax ? k('Wheels down: press [G]', 'Wheels down: tap Gear') : app.before > 0 ? `Fly through the gates to runway ${this.target!.name}` : ''; }
    else if (near && !this.gates.on) tip = k('[L] shows the way down', ''); this.hud.coach(tip);
    // keep the gates pointing at the sensible end while far away
    if (!this.ap.on && !this.landing && !ac.anyWheel && L > 17000) { const p = bestApproach(this.to, ac.frame.u); if (p.name !== this.target?.name) { this.target = p; this.gates.aim(p, ac.standing(), s.b); } }
  }

  // ------------------------------------------------------------ pictures for the hangar shelf
  private thumb(id: string) {
    const W = 184, H = 88, rt = new WebGLRenderTarget(W, H, { samples: 4 }), sp = specById(id), own = this.model.spec.id === id, m = own ? this.model : new PlaneModel(sp), sc = new Scene(), sun = new DirectionalLight(0xfff2dc, 3.4), c = new PerspectiveCamera(20, W / H, 1, 2000); if (!own) m.pose(null, 0.01, 0, { gear: 0, n: 0 }); const par = m.root.parent, p = m.root.position.clone(), q = m.root.quaternion.clone(); m.root.position.set(0, 0, 0); m.root.quaternion.identity(); sun.position.set(-2, 3, -1.5); sc.add(sun, new HemisphereLight(0xe4f0ff, 0x8a8f94, 1.9), m.root); const r = Math.max(sp.b * 0.92, sp.L) * 2.35; c.position.set(-0.72 * r, 0.42 * r, -0.72 * r); c.lookAt(0, 0, 0); const g = this.gl, fog = U.uFog.value.x; U.uFog.value.x = 0; const sh = g.shadowMap.enabled; g.shadowMap.enabled = false; const cc = g.getClearColor(new Color()), ca = g.getClearAlpha(); g.setClearColor(0, 0); g.setRenderTarget(rt); g.clear(); g.render(sc, c); const px = new Uint8Array(W * H * 4); g.readRenderTargetPixels(rt, 0, 0, W, H, px); g.setRenderTarget(null); g.setClearColor(cc, ca); g.shadowMap.enabled = sh; U.uFog.value.x = fog; rt.dispose();
    const im = new ImageData(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = ((H - 1 - y) * W + x) * 4, b = (y * W + x) * 4; for (let i = 0; i < 3; i++) im.data[b + i] = Math.pow(px[a + i] / 255, 1 / 2.2) * 255; im.data[b + 3] = px[a + 3]; } this.menu.thumb(id, im); if (own) { m.root.position.copy(p); m.root.quaternion.copy(q); par?.add(m.root); } else m.dispose();
  }
}
const game = new Game(); (window as unknown as { game: Game }).game = game; void site;
game.boot().then(() => { (window as unknown as { done: boolean }).done = true; }).catch(e => { console.error(e); $('veilT').textContent = 'The simulator could not start. Please reload the page; it needs a browser with WebGL 2.'; });

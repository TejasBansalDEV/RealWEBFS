/** Flying with friends: joins the room to the game. Draws the others, keeps everyone inside the area and shares the sky. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Game } from '../main';
import { type V3, bearing, clamp, distance, latOf, local, lonOf, offset, place, site, smooth, wrap } from '../geo';
import { PlaneModel, LIVERIES, type Moves } from '../planes/model';
import { SPECS } from '../planes/specs';
import { APRON, SIZES, fromHash, makeCode, pretty, readCode, tidy, type Area } from '../net/code';
import { NoRoom, hosted, open, type Why } from '../net/link';
import type { Mate } from '../net/mate';
import { Room } from '../net/room';
import { COLOURS, cleanName, type Doing } from '../net/state';
import type { Airport } from '../world/data';
import { $, narrow } from '../ui/hud';
import { el, place as town, save } from '../ui/menu';
import { closeRoom, css, joinSheet, roomSheet, strip, type Row } from '../ui/room';

const SEEN = 9000, LOST = 11000, UP = new Vector3(0, 1, 0), TIME = 2; // the room's clock runs at twice the real one
const WHY: Record<Why, string> = { full: 'That room is full. Eight can fly together.', blocked: 'Could not get online. Check your connection, or try another network.', closed: 'Rooms do not work in this view. Sign in to Claude and open the page from the link you were sent.', lost: 'The room has closed.' };
const qt = new Quaternion(), v = new Vector3(), m4 = new Matrix4();

/** What is on screen for one other player */
interface Body { model: PlaneModel | null; look: string; moves: Moves; tag: HTMLElement; km: HTMLElement; pin: HTMLElement; d: number; scene: Vector3; boom: boolean; agl: number }

export class Party {
  room: Room | null = null; area: { mid: Airport; size: number; wall: number; ring: V3[] } | null = null; size = 1; private turning = false;
  private bodies = new Map<string, Body>(); private solo: { from: string; to: string; hour: number; weather: Game['set']['weather'] } | null = null; private slow = 0; private near = false; private fresh = false; private busy = false; private rows = new Map<string, HTMLElement>(); private made = 0;
  constructor(private g: Game) {
    strip(null, () => this.sheet()); addEventListener('hashchange', () => this.invited()); $('crew').onclick = () => { g.key('Escape'); this.sheet(); };
    addEventListener('pagehide', () => this.room?.leave()); addEventListener('pageshow', e => { if (e.persisted && this.room) { const c = this.room.code; this.close(); this.sheet(c); } }); // back from another page: the room has to be joined again
  }

  // ------------------------------------------------------------ areas
  private zone(a: Area) { const mid = this.g.data.airports[a.at], wall = SIZES[a.size].wall, ring: V3[] = []; if (wall < Infinity) for (let i = 0; i < 180; i++) ring.push(offset(mid.site, Math.sin(i * Math.PI / 90) * wall, Math.cos(i * Math.PI / 90) * wall)); return { mid, size: a.size, wall, ring }; }
  private inside(z: { mid: Airport; wall: number }, a: Airport) { return distance(z.mid.site.u, a.site.u) <= z.wall - APRON; }
  /** Airports you may fly between */
  allows = (a: Airport) => !this.area || this.inside(this.area, a);
  private where(a: Area) { const z = this.zone(a), c = this.g.data.countries[z.mid.country]?.name ?? ''; return a.size === 3 ? 'The whole world is open to fly in.' : `Around ${town(z.mid)}, ${c}: ${this.count(a)} airports to fly between.`; }
  private count(a: Area) { const z = this.zone(a); return this.g.data.airports.filter(x => this.inside(z, x)).length; }
  /** While choosing an area on the globe: its outline, and what is in it */
  preview(mid: Airport) { const a = { at: mid.i, size: this.size }, z = this.zone(a), n = this.count(a); this.g.globe?.ring(z.ring); const c = this.g.data.countries[mid.country]?.name ?? ''; return { text: n < 2 ? `${town(mid)}, ${c}. This is the only airport here, so choose a bigger area.` : `${town(mid)}, ${c}. ${n.toLocaleString('en')} airports to fly between.`, ok: n > 1 }; }

  // ------------------------------------------------------------ joining and leaving
  /** A link with a code in it was opened */
  invited() { const c = tidy(fromHash(location.hash)); if (!c || this.room || !readCode(c, this.g.data.airports.length)) return; if (this.g.screen === 'flight') this.g.key('Escape'); this.sheet(c); }
  sheet(code = '') {
    const g = this.g; if (this.room) { this.list(); return; } const s = g.set; s.name ||= `Pilot ${10 + Math.floor(Math.random() * 90)}`;
    joinSheet({ name: s.name, code, own: s.made.includes(code), airports: g.data.airports.length, direct: !hosted(), where: a => this.where(a), join: async (c, name) => { if (name) s.name = name; save(s); return this.enter(c, s.made.includes(c)); }, make: name => { if (name) s.name = name; save(s); closeRoom(); if (g.screen !== 'menu') g.hangar(); g.openGlobe('area'); } });
  }
  async make(mid: Airport) { const c = makeCode({ at: mid.i, size: this.size }), s = this.g.set; s.made = [c, ...s.made].slice(0, 12); save(s); this.fresh = true; await this.g.veil('Opening your room', async () => { const why = await this.enter(c, true); if (why) { this.sheet(); const n = $('room').querySelector('.note')!; n.textContent = why; n.classList.add('bad'); } }); }
  private async enter(code: string, host: boolean): Promise<string> {
    const g = this.g, s = g.set, a = readCode(code, g.data.airports.length); if (!a || this.busy) return ''; this.busy = true; this.missed = '';
    const room = new Room(code, a, host, { hour: s.hour, weather: s.weather }, () => this.me(), SPECS.length, g.data.airports.length);
    const live = () => this.room === room; // messages can arrive while the room is still opening
    room.onJoin = m => { if (!live()) return; this.arrive(m); if (g.screen === 'flight') g.hud.toast(`${m.name} joined`, '', 2.4); g.sound.click(); }; room.onLeave = m => { if (!live()) return; this.drop(m.id); if (g.screen === 'flight') g.hud.toast(`${m.name} left`, '', 2.4); };
    room.onChange = () => { if (live()) this.draw(); }; room.onSky = () => { if (live()) this.sky(); }; room.onColour = () => { if (live()) { this.repaint(); this.draw(); } }; room.onEnd = why => { if (!live()) return; this.close(); g.hud.toast(WHY[why]); if (g.screen === 'menu') { this.sheet(); $('room').querySelector('.note')!.textContent = WHY[why]; } };
    room.onMissed = () => { const t = 'Someone could not connect'; if (live() && g.screen === 'flight') g.hud.toast(t, 'One of the two networks blocks direct connections'); this.missed = `${t}. One of the two networks blocks direct connections; another Wi-Fi or mobile data may work.`; if (live()) this.draw(); };
    try { await room.open(open); } catch (e) { room.leave(); this.busy = false; this.fresh = false; return WHY[e instanceof NoRoom ? e.why : 'blocked']; }
    this.busy = false; this.room = room; this.area = this.zone(a); this.solo = { from: s.from, to: s.to, hour: s.hour, weather: s.weather }; g.warp = 1; $('warpBtn').hidden = true; this.near = false;
    if (!hosted()) history.replaceState(null, '', '#room-' + code.toLowerCase()); if (g.screen !== 'menu' && g.screen !== 'globe') g.hangar();
    this.route(); for (const m of room.mates.values()) this.arrive(m); this.repaint(); this.sky(); g.menu.draw(); this.draw(); this.list(); void g.stage(); return '';
  }
  private missed = '';
  /** Moves the trip inside the area */
  private route() {
    const g = this.g, s = g.set, z = this.area!, from = g.data.byCode.get(s.from)!, to = g.data.byCode.get(s.to)!; if (z.size === 3 || this.allows(from) && this.allows(to)) return; if (!this.allows(from)) s.from = z.mid.code; const a = g.data.byCode.get(s.from)!;
    if (!this.allows(to) || to === a) { const big = (x: Airport) => Math.max(...x.rw.map(r => r.len)), far = (x: Airport) => distance(x.site.u, a.site.u), good = g.data.airports.filter(x => x !== a && this.allows(x)).sort((x, y) => Math.min(big(y), 2600) * smooth(0, 16000, far(y)) - Math.min(big(x), 2600) * smooth(0, 16000, far(x))); s.to = (good[0] ?? a).code; }
  }
  leave() { const g = this.g; this.room?.leave(); this.close(); closeRoom(); if (g.screen === 'menu') void g.stage(); }
  private close() {
    const g = this.g, s = g.set; if (!this.room) return; const hour = this.hour(g.lon0); this.room = null; this.area = null; for (const id of [...this.bodies.keys()]) this.drop(id); $('warpBtn').hidden = false; $('crew').hidden = true; if (!hosted()) history.replaceState(null, '', location.pathname + location.search);
    if (this.solo && g.screen === 'menu') Object.assign(s, this.solo); else s.hour = (hour - g.elapsed * 6 / 3600 + 48) % 24; this.solo = null; save(s); this.repaint(); g.menu.sync(false); g.menu.draw(); g.sky(); this.draw();
  }

  // ------------------------------------------------------------ what we tell the others
  private doing(): Doing { const g = this.g, s = g.screen; return s === 'menu' || s === 'load' || s === 'globe' && g.hot !== 'map' ? 'hangar' : g.ac.crashed ? 'crashed' : s === 'pause' || s === 'globe' ? 'paused' : 'flying'; }
  private me() {
    const g = this.g, ac = g.ac, tw = ac.frame.twist, doing = this.doing(), still = doing === 'hangar' || doing === 'paused'; qt.setFromAxisAngle(UP, -tw).multiply(ac.q); v.copy(ac.vel).applyAxisAngle(UP, -tw); if (still) v.set(0, 0, 0); let n = 0; for (const x of ac.n) n += x / ac.n.length;
    return { name: cleanName(g.set.name) || 'Pilot', plane: SPECS.indexOf(ac.spec), doing, to: g.to.i, pose: { lat: latOf(ac.frame.u), lon: lonOf(ac.frame.u), alt: ac.alt, q: [qt.x, qt.y, qt.z, qt.w] as [number, number, number, number], vel: [v.x, v.y, v.z] as [number, number, number], gear: ac.gear, flap: ac.flap, spoiler: ac.spoiler, reverser: ac.reverser, droop: ac.droop, burner: ac.burner, n, surf: [ac.surf.pitch, ac.surf.roll, ac.surf.yaw] as [number, number, number], wheels: ac.anyWheel, collapsed: ac.collapsed, load: ac.load } };
  }
  /** My own tail takes my colour too */
  tint() { return this.room ? this.paint(SPECS.indexOf(this.g.spec()), this.room.colour) : null; }
  private paint(plane: number, colour: number) { const l = LIVERIES[SPECS[plane].livery], c = COLOURS[colour]; return { ...l, tail: c, accent: c }; }
  private repaint() { if (this.g.ac) this.g.dress(); }

  // ------------------------------------------------------------ shared sky
  /** Local time at a longitude */
  hour(lon: number) { const s = this.room!.sky; return (s.hour + (Date.now() - s.since) / 3.6e6 * TIME + wrap((lon - lonOf(this.area!.mid.site.u)) / 57.2958) * 57.2958 / 15 + 48) % 24; }
  private sky() { const g = this.g, k = this.room!.sky; g.set.hour = Math.round(k.hour * 4) / 4; g.set.weather = k.weather; g.menu.sync(!this.room!.mine); g.sky(); }
  /** The sliders in the hangar moved */
  setSky() { const r = this.room, s = this.g.set; if (r?.mine) r.setSky({ hour: Math.min(s.hour, 23.99), weather: s.weather }); }

  // ------------------------------------------------------------ parking and meeting
  /** How far apart two parked aircraft should be, nose to tail */
  private room4(m: Mate) { return (SPECS[m.said.plane].L + this.g.spec().L) * 0.5; }
  /** The first free place along the runway, in metres from the usual one */
  spot(at: (along: number) => V3, len: number): number {
    const parked = [...this.room?.mates.values() ?? []].filter(m => m.said.pose.wheels); let x = 0; if (parked.length) for (; x < len * 0.3; x += 12) { const u = at(x); if (!parked.some(m => distance(m.u, u) < this.room4(m) + 14)) break; } return x;
  }
  private beside(id: string) { const m = this.room?.mates.get(id); if (!m || m.said.doing !== 'flying' || m.said.pose.wheels) return; closeRoom(); void this.g.start(m); }

  // ------------------------------------------------------------ lists
  private what(m: Mate) { const s = m.said, a = this.g.data.airports[s.to]; return m.away(performance.now()) ? 'Away' : s.doing === 'hangar' ? 'In the hangar' : s.doing === 'paused' ? 'Paused' : s.doing === 'crashed' ? 'Crashed' : s.pose.wheels ? 'On the ground' : `Flying to ${town(a)}`; }
  private people(): Row[] { const r = this.room!, d = this.doing(); return [{ id: '', name: this.g.set.name, colour: COLOURS[r.colour], you: true, what: d === 'hangar' ? 'In the hangar' : d === 'paused' ? 'Paused' : d === 'crashed' ? 'Crashed' : 'Flying' }, ...[...r.mates.values()].map(m => ({ id: m.id, name: m.name, colour: COLOURS[m.said.colour], what: `${SPECS[m.said.plane].name}. ${this.what(m)}`, beside: m.said.doing === 'flying' && !m.said.pose.wheels }))]; }
  private get invite() { const c = this.room!.code; return hosted() ? `Fly with me in RealWEBFS. Room code: ${pretty(c)}` : `${location.origin}${location.pathname}#room-${c.toLowerCase()}`; }
  private list() { const r = this.room!, fresh = this.fresh; const alone = !r.mates.size; roomSheet({ code: r.code, where: this.where(r.area), fresh, rows: this.people(), invite: this.invite, note: this.missed || (!r.online ? 'Reconnecting.' : alone ? r.host ? 'Send the code to your friends. The room stays open while someone is in it.' : 'Nobody else is here yet. If your friend is, check that the code is the same.' : r.mine ? '' : 'The room’s maker sets the time and weather.'), beside: id => this.beside(id), leave: () => this.leave() }); }
  /** Something changed in the room */
  private draw() { const r = this.room; strip(r ? { code: r.code, rows: this.people(), ok: r.online } : null, () => { this.fresh = false; this.sheet(); }); if (r) { this.g.menu.sync(!r.mine); if (!$('room').hidden && $('room').querySelector('.code')) this.list(); } }

  // ------------------------------------------------------------ the others, on screen
  private arrive(m: Mate) {
    if (this.bodies.has(m.id)) return; const mk = (box: string) => { const km = el('small'), tag = el('span', {}, el('b'), km); $(box).append(tag); tag.style.opacity = '0'; return [tag, km] as const; }, [tag, km] = mk('mates'), [pin] = mk('gTags');
    this.bodies.set(m.id, { model: null, look: '', moves: { gear: 1, flap: 0, spoiler: 0, reverser: 0, droop: 0, burner: 0, load: 1, agl: 0, steer: 0, spin: 0, n: [], squash: [], surf: { pitch: 0, roll: 0, yaw: 0 }, anyWheel: true, collapsed: false, crashed: false }, tag, km, pin, d: 1e9, scene: new Vector3(), boom: m.said.doing === 'crashed', agl: 0 });
  }
  private undress(b: Body) { const g = this.g; if (!b.model) return; g.scene.remove(b.model.root); g.light.envUsers = g.light.envUsers.filter(x => x !== b.model!.paint as never && x !== b.model!.glass as never); b.model.dispose(); b.model = null; b.look = ''; }
  private drop(id: string) { const b = this.bodies.get(id); if (!b) return; this.undress(b); b.tag.remove(); b.pin.remove(); this.bodies.delete(id); this.rows.get(id)?.remove(); this.rows.delete(id); }

  /** Once per picture, after our own aircraft has moved */
  frame(dt: number) {
    const r = this.room, g = this.g, ac = g.ac; if (!r) return; const now = performance.now(); let built = false;
    for (const m of r.mates.values()) {
      const b = this.bodies.get(m.id); if (!b) continue; m.step(dt, now); const s = m.said, p = s.pose, sp = SPECS[s.plane]; b.d = place(ac.frame, site(m.u), m4, m.y); b.scene.setFromMatrixPosition(m4); const look = `${s.plane}/${s.colour}`;
      if (b.model && (b.d > LOST || b.look !== look)) this.undress(b); if (!b.model && b.d < SEEN && !built) { built = true; const x = b.model = new PlaneModel(sp, this.paint(s.plane, s.colour)); b.look = look; g.light.envUsers.push(x.paint as never, x.glass as never); x.paint.envMap = x.glass.envMap = g.light.env; g.scene.add(x.root); }
      if (!b.model) continue; const e = m4.elements; b.model.root.position.copy(b.scene); b.model.root.quaternion.setFromAxisAngle(UP, Math.atan2(e[8], e[10])).multiply(m.q);
      const o = b.moves, k = 1 - Math.exp(-dt * 9), to = (a: number, z: number) => a + (z - a) * k; o.gear = to(o.gear, p.gear); o.flap = to(o.flap, p.flap); o.spoiler = to(o.spoiler, p.spoiler); o.reverser = to(o.reverser, p.reverser); o.droop = to(o.droop, p.droop); o.burner = to(o.burner, p.burner); o.load = to(o.load, p.load); o.surf.pitch = to(o.surf.pitch, p.surf[0]); o.surf.roll = to(o.surf.roll, p.surf[1]); o.surf.yaw = to(o.surf.yaw, p.surf[2]);
      o.n = sp.engines.map(() => p.n); if (o.squash.length !== sp.wheels.length) o.squash = sp.wheels.map(() => 0); const sq = p.wheels ? 0.1 : 0; for (let i = 0; i < o.squash.length; i++) o.squash[i] = to(o.squash[i], sq); o.anyWheel = p.wheels; o.collapsed = p.collapsed; o.crashed = s.doing === 'crashed'; if (p.wheels) o.spin += m.speed * dt; o.agl = p.wheels ? 0 : b.agl;
      b.model.pose(o, s.doing === 'paused' || g.screen === 'pause' ? 0 : dt, g.light.night); if (o.crashed && !b.boom) { g.fx.boom(b.scene, clamp(sp.L * 0.5, 6, 34), g.world.hs.coast(m.u) < 0); g.sound.boom(clamp(1 - b.d / 6000, 0, 1)); } b.boom = o.crashed;
    }
    this.slow -= dt; if (this.slow < 0) { this.slow = 0.2; if (++this.made % 5 === 0) this.second(); if (g.screen === 'flight') this.crew(); } if (g.screen === 'flight') this.tags(); if (g.screen === 'flight') this.fence();
  }
  /** Slower jobs, once a second */
  private second() {
    const r = this.room!, g = this.g; for (const m of r.mates.values()) { const b = this.bodies.get(m.id); if (b?.model) b.agl = m.y - g.world.hs.height(m.u); }
    if (g.screen === 'menu' && g.ac.anyWheel && r.id && [...r.mates.values()].some(m => m.id < r.id && m.said.pose.wheels && distance(m.u, g.ac.frame.u) < this.room4(m))) void g.stage(); // two took the same spot at once
    if (!$('room').hidden && $('room').querySelector('.code')) { const t = this.people().map(x => x.what).join(); if (t !== this.told) { this.told = t; this.list(); } }
  }
  private told = '';
  private tags() {
    const g = this.g, w = innerWidth, h = innerHeight; for (const m of this.room!.mates.values()) {
      const b = this.bodies.get(m.id); if (!b) continue; v.copy(b.scene); v.y += SPECS[m.said.plane].b * 0.24 + 2 + b.d * 0.004; v.project(g.cam); const x = (v.x * 0.5 + 0.5) * w, y = (0.5 - v.y * 0.5) * h, on = v.z < 1 && x > 20 && x < w - 40 && y > 56 && y < h - 40 && b.d < 60000; b.tag.style.opacity = on ? '1' : '0'; if (!on) continue;
      b.tag.style.transform = `translate(${x.toFixed(1)}px,${(y - 20).toFixed(1)}px)`; const t = b.tag.firstChild as HTMLElement; if (t.textContent !== m.name) t.textContent = m.name; b.tag.style.setProperty('--c', css(COLOURS[m.said.colour])); const far = b.d * 15 / 1000, k = m.said.doing === 'paused' ? 'paused' : m.away(performance.now()) ? 'away' : far < 2 ? '' : `${far < 10 ? far.toFixed(1) : Math.round(far)} km`; if (b.km.textContent !== k) b.km.textContent = k;
    }
  }
  /** Who is where: an arrow to each friend, nearest first */
  private crew() {
    const g = this.g, box = $('crew'), max = narrow() ? 3 : 7, all = [...this.room!.mates.values()].filter(m => this.bodies.has(m.id)).sort((a, b) => this.bodies.get(a.id)!.d - this.bodies.get(b.id)!.d); box.hidden = !all.length;
    all.forEach((m, i) => {
      let e = this.rows.get(m.id); if (!e) { e = el('span'); e.innerHTML = '<svg viewBox="-8 -8 16 16"><path d="M0-7L5.500 6 0 3-5.500 6z"/></svg><b></b><small></small>'; this.rows.set(m.id, e); } e.hidden = i >= max; if (box.children[i] !== e) box.insertBefore(e, box.children[i] ?? null); if (i >= max) return;
      const l = local(g.ac.frame, m.u), s = m.said, a = Math.atan2(l[0], l[1]) - g.ac.heading, far = this.bodies.get(m.id)!.d * 15 / 1000; (e.children[0] as SVGElement).style.cssText = `transform:rotate(${(a * 57.2958).toFixed(0)}deg);fill:${css(COLOURS[s.colour])}`;
      const t = s.doing === 'hangar' ? 'in the hangar' : s.doing === 'paused' ? 'paused' : s.doing === 'crashed' ? 'crashed' : m.away(performance.now()) ? 'away' : far < 2 ? 'beside you' : `${far < 10 ? far.toFixed(1) : Math.round(far).toLocaleString('en')} km`; if (e.children[1].textContent !== m.name) e.children[1].textContent = m.name; if (e.children[2].textContent !== t) e.children[2].textContent = t;
    });
  }
  /** Names over the globe */
  globe() {
    const g = this.g, used: [number, number][] = []; for (const m of this.room?.mates.values() ?? []) { const b = this.bodies.get(m.id); if (!b) continue; m.step(0, performance.now()); const p = g.globe?.project(m.u, innerWidth, innerHeight), on = !!p && (narrow() || p[0] > 380); b.pin.style.opacity = on ? '1' : '0'; if (!on) continue; while (used.some(q => Math.abs(q[0] - p[0]) < 70 && Math.abs(q[1] - p[1]) < 17)) p[1] += 18; used.push(p); b.pin.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`; b.pin.style.setProperty('--c', css(COLOURS[m.said.colour])); const t = b.pin.firstChild as HTMLElement; if (t.textContent !== m.name) t.textContent = m.name; }
  }
  /** Dots for the small map */
  dots() { return [...this.room?.mates.values() ?? []].filter(m => m.said.doing !== 'hangar').map(m => ({ u: m.u, colour: css(COLOURS[m.said.colour]) })); }

  // ------------------------------------------------------------ the edge of the area
  private fence() {
    const g = this.g, z = this.area!, ac = g.ac; if (z.wall === Infinity || this.turning || ac.crashed || ac.anyWheel || g.ap.on) return; const l = local(ac.frame, z.mid.site.u), d = distance(ac.frame.u, z.mid.site.u), out = -(ac.vel.x * l[0] - ac.vel.z * l[1]) / (Math.hypot(l[0], l[1]) || 1); // speed away from the middle
    if (d > z.wall) { void this.turn(); return; } const close = d + Math.max(0, out) * 20 > z.wall; if (close && !this.near) g.hud.toast('The room ends just ahead', `Turn back towards ${town(z.mid)}`); this.near = close;
  }
  /** Past the edge: turned round on the spot, same height and speed */
  private async turn() {
    const g = this.g; this.turning = true; g.sound.chime(); await g.veil('The room ends here. Turning you around', async () => {
      const ac = g.ac, z = this.area; if (!z || ac.crashed) return; const c = z.mid.site, l = local(c, ac.frame.u), k = (z.wall - 500) / Math.hypot(l[0], l[1]), u = offset(c, l[0] * k, l[1] * k), v = clamp(ac.speed, ac.spec.vapp * 1.3, Math.max(ac.spec.cruise, ac.speed)), alt = Math.max(ac.alt, g.world.hs.height(u) + 250);
      ac.put(u, alt, bearing(u, c.u), v, 0, ac.balance(v)); g.rig.copy(ac.q); this.near = false;
    }); this.turning = false; if (this.area) g.hud.toast('Turned around', `${town(this.area.mid)} is ahead`);
  }
}

/** Hangar, globe, pause and landing report. */
import { SPECS, specById, KT, type PlaneSpec } from '../planes/specs';
import { distance } from '../geo';
import type { Airport, WorldData } from '../world/data';
import type { Weather } from '../world/light';
import { tripMinutes, type Landing } from '../game/route';
import { AIM } from '../sim/autopilot';
import { KEYS } from '../game/input';
import { SIZES } from '../net/code';
import { $ } from './hud';

export interface Settings { plane: string; from: string; to: string; hour: number; weather: Weather; mode: 'easy' | 'real'; start: 'runway' | 'final'; sound: boolean; invert: boolean; gates: boolean; talk: boolean; gfx: 'auto' | 'light' | 'full'; visited: string[]; /** Shown to others in a room */ name: string; /** Codes of rooms made here */ made: string[] }
const DEFAULTS: Settings = { plane: 'b737', from: 'DEL', to: 'BOM', hour: 16.75, weather: 'clear', mode: 'easy', start: 'runway', sound: true, invert: false, gates: true, talk: true, gfx: 'auto', visited: [], name: '', made: [] };
export function load(): Settings { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('realwebfs') ?? '{}') }; } catch { return { ...DEFAULTS }; } }
export function save(s: Settings) { try { localStorage.setItem('realwebfs', JSON.stringify(s)); } catch { /* private window */ } }

export const el = <K extends keyof HTMLElementTagNameMap>(t: K, props: Partial<HTMLElementTagNameMap[K]> & { [k: string]: unknown } = {}, ...kids: (Node | string)[]) => { const e = document.createElement(t); for (const k in props) if (k.includes('-') || k === 'role') e.setAttribute(k, String(props[k])); else (e as unknown as Record<string, unknown>)[k] = props[k]; e.append(...kids); return e; };
const km = (m: number) => Math.round(m * 15 / 1000).toLocaleString('en') + ' km';
export const place = (a: Airport) => a.city || a.name;

/** Row of choices that behaves like radio buttons */
function seg(name: string, opts: [string, string][], value: string, on: (v: string) => void) { return el('div', { className: 'seg' }, ...opts.map(([v, t]) => el('label', {}, el('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => on(v) }), el('span', {}, t)))); }

export class Menu {
  onPlane = () => {}; onRoute = () => {}; onSky = () => {}; onGo = () => {}; onGlobe = (_: 'from' | 'to') => {}; onSound = () => {};
  constructor(private d: WorldData, public s: Settings) {
    const change = () => save(this.s);
    $('fStart').append(seg('start', [['runway', 'Runway'], ['final', 'Final approach']], s.start, v => { s.start = v as Settings['start']; change(); this.draw(); }));
    $('fMode').append(seg('mode', [['easy', 'Easy'], ['real', 'Real']], s.mode, v => { s.mode = v as Settings['mode']; change(); }));
    $('fSky').append(seg('sky', [['clear', 'Clear'], ['cloudy', 'Cloudy'], ['hazy', 'Hazy'], ['storm', 'Storm']], s.weather, v => { s.weather = v as Weather; change(); this.onSky(); }));
    const h = $<HTMLInputElement>('hour'); h.value = String(s.hour); h.oninput = () => { s.hour = +h.value; change(); this.draw(); this.onSky(); };
    $('from').onclick = () => this.onGlobe('from'); $('to').onclick = () => this.onGlobe('to'); $('swap').onclick = () => { [s.from, s.to] = [s.to, s.from]; change(); this.draw(); this.onRoute(); };
    $('go').onclick = () => this.onGo(); $('sndBtn').onclick = () => { s.sound = !s.sound; change(); this.draw(); this.onSound(); };
    for (const p of SPECS) { const c = el('canvas', { width: 184, height: 88 }); const b = el('button', { type: 'button', role: 'radio', title: p.name, onclick: () => { s.plane = p.id; change(); this.draw(); this.onPlane(); } }, c, p.name.replace(/^(Boeing|Airbus|Cessna) (?=\w)/, m => m[0] === 'C' ? 'Cessna ' : '')); b.dataset.id = p.id; $('fleet').append(b); }
    this.draw();
  }
  /** Shows time and weather that came from the room; locked when someone else sets them */
  sync(locked: boolean) { const s = this.s; $<HTMLInputElement>('hour').value = String(s.hour); $<HTMLInputElement>('hour').disabled = locked; $<HTMLFieldSetElement>('fSky').disabled = locked; for (const i of $('fSky').querySelectorAll('input')) i.checked = i.value === s.weather; $('pass').classList.toggle('locked', locked); this.draw(); }
  thumb(id: string, im: ImageData) { const c = $('fleet').querySelector<HTMLCanvasElement>(`[data-id=${id}] canvas`)!; c.getContext('2d')!.putImageData(im, 0, 0); }
  draw() {
    const s = this.s, p: PlaneSpec = specById(s.plane), a = this.d.byCode.get(s.from)!, b = this.d.byCode.get(s.to)!; $('pRole').textContent = p.role; $('pName').textContent = p.name; $('pBlurb').textContent = p.blurb;
    const kt = (v: number) => Math.round(v / KT) + ' kt'; $('pCr').textContent = kt(p.cruise); $('pVr').textContent = kt(p.vr); $('pVa').textContent = kt(p.vapp); $('pSp').textContent = p.b.toFixed(0) + ' m';
    for (const q of $('fleet').children) q.setAttribute('aria-checked', String((q as HTMLElement).dataset.id === s.plane));
    for (const [id, q] of [['from', a], ['to', b]] as const) { $(id).querySelector('b')!.textContent = q.code; $(id).querySelector('span')!.textContent = place(q); }
    const D = distance(a.site.u, b.site.u); $('dist').replaceChildren(el('span', {}, km(D)), el('span', {}, `about ${Math.max(3, Math.round(tripMinutes(D, p)))} min in the air`));
    const h = Math.floor(s.hour), m = Math.round((s.hour % 1) * 60); $('clock').querySelector('output')!.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; $('go').textContent = s.start === 'final' ? 'Fly the landing' : 'Take off'; $('sndBtn').textContent = s.sound ? 'Sound on' : 'Sound off';
  }
}

const PICKS: [string, string[]][] = [['Good first trips', ['DEL', 'BOM', 'GOI', 'BLR', 'JAI', 'CCU']], ['Mountains', ['IXL', 'KTM', 'INN', 'SXR', 'ZRH']], ['Skylines and landmarks', ['DXB', 'JFK', 'LHR', 'CDG', 'SIN', 'HND', 'SYD', 'GIG', 'SFO', 'AGR']], ['Islands', ['MLE', 'HNL', 'DPS', 'IXZ']]];
/** Search and choose on the globe screen */
export class Picker {
  sel: Airport | null = null; /** Airports on offer, and the middle of the room they are in */ only = (_: Airport) => true; mid: Airport | null = null; /** Says something else about the chosen place */ about: ((a: Airport) => { text: string; ok: boolean }) | null = null; onSize = (_: number) => {}; onSelect = (_: Airport) => {}; onOk = (_: Airport) => {}; onBack = () => {}; private from: Airport | null = null; private verb = '';
  constructor(private d: WorldData) { const f = $<HTMLInputElement>('gFind'); f.oninput = () => this.list(f.value); f.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('gList').querySelector('button')?.click(); $('gOk').focus(); } }; $('gOk').onclick = () => this.sel && this.onOk(this.sel); $('gBack').onclick = () => this.onBack(); }
  /** Shows the choice of room sizes, or hides it with -1 */
  size(i: number) { const b = $('gSize'); b.hidden = i < 0; if (i >= 0) b.replaceChildren(seg('size', SIZES.map((s, k) => [String(k), s.name]), String(i), v => { this.onSize(+v); if (this.sel) this.choose(this.sel); })); }
  open(title: string, verb: string, from: Airport | null, sel: Airport | null) { this.verb = verb; this.from = from; $('gTitle').textContent = title; $<HTMLInputElement>('gFind').value = ''; this.list(''); this.choose(sel, false); }
  choose(a: Airport | null, tell = true) {
    this.sel = a; $('gCard').hidden = !a; if (!a) return; const c = this.d.countries[a.country], len = Math.max(...a.rw.map(r => r.len)); $('gCard').querySelector('b')!.textContent = a.name;
    $('gCard').querySelector('span')!.textContent = `${place(a)}, ${c?.name ?? ''}. ${a.rw.length === 1 ? 'One runway' : a.rw.length + ' runways'}, longest ${Math.round(len).toLocaleString('en')} m.${this.from && this.from !== a ? ' ' + km(distance(this.from.site.u, a.site.u)) + ' away.' : ''}`; const say = this.about?.(a); if (say) $('gCard').querySelector('span')!.textContent = say.text; $<HTMLButtonElement>('gOk').disabled = say?.ok === false; $('gOk').textContent = `${this.verb} ${place(a)}`; if (tell) this.onSelect(a);
  }
  private row(a: Airport) { return el('button', { type: 'button', onclick: () => this.choose(a) }, el('b', {}, a.code), el('span', {}, place(a)), el('small', {}, this.d.countries[a.country]?.name ?? '')); }
  private list(q: string) {
    const L = $('gList'); q = q.trim().toLowerCase(); if (!q) { const near = this.d.airports.filter(this.only); if (near.length < this.d.airports.length) { L.replaceChildren(el('h3', {}, 'In this room'), ...near.map(a => [this.mid ? distance(this.mid.site.u, a.site.u) * (a.rw.some(r => r.len > 2400) ? 1 : 2.5) : 0, a] as const).sort((a, b) => a[0] - b[0]).slice(0, 60).map(a => this.row(a[1]))); return; } L.replaceChildren(...PICKS.flatMap(([t, c]) => { const r = c.map(x => this.d.byCode.get(x)).filter(x => !!x); return r.length ? [el('h3', {}, t), ...r.map(a => this.row(a))] : []; })); return; }
    const score = (a: Airport) => { const c = place(a).toLowerCase(), n = a.name.toLowerCase(), k = (this.d.countries[a.country]?.name ?? '').toLowerCase(), big = Math.max(...a.rw.map(r => r.len)) / 5000 + a.rw.length * 0.2; return a.code.toLowerCase() === q ? 9 : (c === q ? 10 : c.startsWith(q) ? 5 : c.includes(q) ? 3.5 : n.includes(q) ? 3 : k.startsWith(q) ? 1.5 : 0) + big * (c.startsWith(q) || c.includes(q) || n.includes(q) || k.startsWith(q) ? 1 : 0); };
    const r = this.d.airports.filter(this.only).map(a => [score(a), a] as const).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, 40); L.replaceChildren(...(r.length ? r.map(x => this.row(x[1])) : [el('h3', {}, this.d.airports.every(this.only) ? 'No airport matches. Try a city, a country or a three-letter code.' : 'No airport in this room’s area matches.')]));
  }
}

export function keysCard(close: () => void) { $('keys').replaceChildren(el('h2', {}, 'Controls'), el('p', {}, 'Drag the yoke and the levers with a mouse or finger, plug in a gamepad, or use the keyboard.'), el('dl', {}, ...KEYS.map(([k, t]) => el('div', {}, el('dt', {}, ...k.split(' ').map(x => el('kbd', {}, x))), el('dd', {}, t)))), el('div', { className: 'row' }, el('button', { className: 'main', type: 'button', onclick: close }, 'Got it')), el('p', { className: 'fine' }, 'Map data: Natural Earth, OurAirports, NASA Blue Marble, and Mapzen terrain tiles on AWS (SRTM, GMTED2010, ETOPO1 and others). Not affiliated with any airline or manufacturer.')); }

export function pauseCard(s: Settings, act: { resume(): void; again(): void; final(): void; hangar(): void; keys(): void; changed(): void; room: string; friends(): void }) {
  const tick = (t: string, k: 'sound' | 'talk' | 'gates' | 'invert') => el('label', { className: 'tick' }, t, el('input', { type: 'checkbox', checked: s[k], onchange: (e: Event) => { s[k] = (e.target as HTMLInputElement).checked; save(s); act.changed(); } }));
  $('pause').replaceChildren(el('h2', {}, 'Paused'), tick('Sound', 'sound'), tick('Height call-outs', 'talk'), tick('Orange gates to the runway', 'gates'), tick('Up arrow raises the nose', 'invert'), el('div', { className: 'tick' }, 'Graphics', seg('gfx', [['light', 'Light'], ['auto', 'Auto'], ['full', 'Full']], s.gfx, v => { s.gfx = v as Settings['gfx']; save(s); act.changed(); })),
    el('div', { className: 'row' }, el('button', { className: 'main', type: 'button', onclick: act.resume }, 'Keep flying'), el('button', { className: 'alt', type: 'button', onclick: act.keys }, 'Controls'), el('button', { className: 'alt', type: 'button', onclick: act.friends }, act.room), el('button', { className: 'alt', type: 'button', onclick: act.again }, 'Start again'), el('button', { className: 'alt', type: 'button', onclick: act.final }, 'Practise the landing'), el('button', { className: 'alt', type: 'button', onclick: act.hangar }, 'Back to hangar')));
}

/** Runway drawn from above with the touchdown marked on it */
function runway(l: Landing) {
  const W = 504, H = 92, x = (m: number) => 20 + (m + l.len * 0.04) / (l.len * 1.08) * (W - 40), k = 46 / Math.max(l.width, 30), cy = H / 2, y = (o: number) => cy + Math.max(-40, Math.min(40, o * k)), px = Math.max(8, Math.min(W - 8, x(l.past)));
  let s = `<rect width="${W}" height="${H}" fill="#8fb36a"/><rect x="${x(0)}" y="${cy - 23}" width="${x(l.len) - x(0)}" height="46" fill="#4d565c"/>`; for (let i = 0; i < 6; i++) s += `<rect x="${x(0) + 4}" y="${cy - 19 + i * 6.6}" width="13" height="4" fill="#fff"/>`; for (let m = 0.14; m < 0.97; m += 0.05) s += `<rect x="${x(l.len * m)}" y="${cy - 0.8}" width="13" height="1.600" fill="#fff"/>`; for (const o of [-12, 8]) s += `<rect x="${x(AIM) - 8}" y="${cy + o}" width="18" height="4.500" fill="#fff"/>`;
  s += `<circle cx="${px}" cy="${y(l.off)}" r="7" fill="#ff6a3d" stroke="#fff" stroke-width="2.500"/>`;
  const d = document.createElement('div'); d.innerHTML = `<svg id="rwy" viewBox="0 0 ${W} ${H}" role="img" aria-label="Where you touched down">${s}</svg>`; return d.firstElementChild!;
}
export function reportCard(l: Landing, s: Settings, act: { on(a: Airport): void; again(): void; hangar(): void }) {
  const bar = (v: number, m: number) => { const i = el('i'); i.style.width = v / m * 100 + '%'; return el('div', { className: 'bar' }, i); }, row = (t: string, v: string, b: Node) => el('tr', {}, el('td', {}, t), el('td', {}, b), el('td', {}, v)); const a = l.airport;
  if (a && l.onRunway && !s.visited.includes(a.code)) { s.visited.push(a.code); save(s); }
  $('report').replaceChildren(el('div', { className: 'big' }, String(l.score)), el('h2', {}, l.word), el('p', {}, a ? `Welcome to ${place(a)}${l.onRunway ? `, runway ${l.runway}` : ''}. ` : 'Down in open country. ', l.note), ...(l.onRunway ? [runway(l)] : []),
    el('table', {}, row('Touchdown', `${l.fpm} fpm`, bar(l.smooth, 50)), ...(l.onRunway ? [row('Off the centreline', `${Math.abs(l.off).toFixed(1)} m`, bar(l.centre, 25)), row('Past the threshold', `${l.past} m`, bar(l.place, 25))] : []), ...(l.bounces ? [row('Bounces', String(l.bounces), el('span'))] : []), row('Speed', `${l.kt} kt`, el('span')), row('Airports landed at', String(s.visited.length), el('span'))),
    el('div', { className: 'row' }, ...(a ? [el('button', { className: 'main', type: 'button', onclick: () => act.on(a) }, `Fly on from ${place(a)}`)] : []), el('button', { className: 'alt', type: 'button', onclick: act.again }, 'Land here again'), el('button', { className: 'alt', type: 'button', onclick: act.hangar }, 'Back to hangar')));
}
export function crashCard(why: string, act: { again(): void; final(): void; hangar(): void }) {
  $('report').replaceChildren(el('h2', {}, 'That was the end of that flight'), el('p', {}, why + '. Nobody was hurt: it is a simulator.'), el('div', { className: 'row' }, el('button', { className: 'main', type: 'button', onclick: act.again }, 'Start again'), el('button', { className: 'alt', type: 'button', onclick: act.final }, 'Practise the landing'), el('button', { className: 'alt', type: 'button', onclick: act.hangar }, 'Back to hangar')));
}

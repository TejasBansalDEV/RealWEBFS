/** Where flights begin, and how a landing is judged. */
import { Frame, type V3, bearing, clamp, distance, hash, lerp, local, offset, smooth, wrap } from '../geo';
import type { Airport, WorldData } from '../world/data';
import type { Aircraft } from '../sim/flight';
import { AIM, GLIDE, type Approach, approaches, bestApproach, onApproach } from '../sim/autopilot';
import type { PlaneSpec } from '../planes/specs';

/** The runway end that points best towards the destination */
export function departure(from: Airport, to: V3): Approach {
  const out = bearing(from.site.u, to), longest = Math.max(...from.rw.map(r => r.len));
  return approaches(from).filter(p => p.len > longest * 0.7).sort((p, q) => Math.abs(wrap(p.course - out)) - Math.abs(wrap(q.course - out)))[0];
}
const spot = (p: Approach, along: number): V3 => offset(p.airport.site, p.x + p.ux * along, p.y + p.uy * along);
/** Runway direction as seen from a frame at u */
function courseAt(p: Approach, along: number) { const f = new Frame(spot(p, along)), q = local(f, spot(p, along + 800)); return { u: f.u, h: Math.atan2(q[0], q[1]) }; }

export function lineUp(ac: Aircraft, p: Approach, along = 0) {
  const { u, h } = courseAt(p, ac.spec.L * 0.5 + 45 + along); ac.put(u, p.airport.elev + ac.settle(), h, 0, 0, ac.restPitch()); ac.balance(ac.spec.vr * 1.6);
}
/** Already flying, on the glidepath, ready to land */
export function onFinal(ac: Aircraft, p: Approach, before: number) {
  const s = ac.spec, { u, h } = courseAt(p, -before), v = s.vapp * 1.12;
  ac.c.flap = Math.max(1, s.landFlap - 1); ac.flap = ac.c.flap / (s.flaps.length - 1); ac.alt = p.airport.elev + ac.standing() + (before + AIM) * GLIDE; const tilt = ac.balance(v) - GLIDE;
  ac.put(u, ac.alt, h, v, -GLIDE, tilt); ac.c.gear = true; ac.gear = 1; ac.c.throttle = 0.4; ac.n.fill(0.55); ac.c.parking = false;
}
/** In the air just behind and to the right of someone, going the same way */
export function alongside(ac: Aircraft, m: { u: V3; y: number; heading: number; speed: number }) {
  const s = ac.spec, h = m.heading, out = s.b * 0.5 + 42, back = s.L * 0.5 + 38, u = offset(new Frame(m.u), Math.cos(h) * out - Math.sin(h) * back, -Math.sin(h) * out - Math.cos(h) * back), v = clamp(m.speed, s.vapp * 1.25, s.cruise);
  ac.c.flap = 0; ac.flap = 0; ac.alt = clamp(m.y, ac.world.height(u) + 160, s.ceiling * 0.95); const tilt = ac.balance(v); ac.put(u, ac.alt, h, v, 0, tilt); ac.c.gear = !s.retract; ac.gear = s.retract ? 0 : 1; ac.c.throttle = 0.6; ac.n.fill(0.7); ac.c.parking = false;
}
export const finalDistance = (s: PlaneSpec) => clamp(s.vapp * 100, 3600, 9500);

/** Direction the wind blows towards: mostly against the landing, up to 30 degrees across it */
export const windFor = (p: Approach, from: Airport) => Math.atan2(p.ux, p.uy) + Math.PI + (hash(p.airport.i, from.i) - 0.5) * 1.1;
export const WIND = { clear: 2, cloudy: 5, hazy: 1, storm: 9 }, ROUGH = { clear: 0.04, cloudy: 0.22, hazy: 0.03, storm: 0.75 };
/** Stronger higher up */
export const windAt = (v: number, agl: number) => v * lerp(0.6, 1.4, smooth(0, 900, agl));

/** Minutes a trip takes in the game */
export const tripMinutes = (d: number, s: PlaneSpec) => d / s.cruise / 60 + 3 + 1.5 * smooth(10000, 60000, d);

export interface Landing { airport: Airport | null; runway: string; vs: number; fpm: number; off: number; past: number; len: number; width: number; pitch: number; bank: number; kt: number; bounces: number; smooth: number; centre: number; place: number; score: number; word: string; note: string; onRunway: boolean; broken: string[] }

/** Judges a touchdown at point u */
export function judge(d: WorldData, u: V3, track: number, twist: number, t: { vs: number; pitch: number; bank: number; speed: number }): Landing {
  let best: Approach | null = null, bs = 1e9;
  for (const a of d.airportsNear(u, 9000)) for (const p of approaches(a)) {
    const o = onApproach(p, u), miss = Math.max(0, o.before, -o.before - p.len) + Math.max(0, Math.abs(o.off) - p.w / 2) + Math.abs(wrap(track + twist - p.course)) * 200; if (miss < bs) { bs = miss; best = p; }
  }
  const o = best ? onApproach(best, u) : { before: 0, off: 0 }, on = !!best && o.before < 5 && -o.before < best.len && Math.abs(o.off) < best.w / 2 + 6, near = !!best && distance(best.airport.site.u, u) < best.airport.rad + 2500;
  const fpm = Math.round(Math.abs(t.vs) * 196.85), past = Math.round(-o.before), sm = Math.round(50 * (1 - smooth(90, 760, fpm))), ce = on ? Math.round(25 * (1 - smooth(1.5, best!.w * 0.42, Math.abs(o.off)))) : 0;
  const long = on ? Math.abs(past - AIM) : 1e9, pl = on ? Math.round(25 * (1 - smooth(110, Math.min(1100, best!.len * 0.42), long))) : 0;
  return { airport: near ? best!.airport : null, runway: best?.name ?? '', vs: t.vs, fpm, off: o.off, past, len: best?.len ?? 0, width: best?.w ?? 45, pitch: t.pitch, bank: t.bank, kt: Math.round(t.speed / 0.5144), bounces: 0, smooth: sm, centre: ce, place: pl, score: 0, word: '', note: '', onRunway: on, broken: [] };
}
export function finish(l: Landing) {
  l.score = clamp(l.smooth + l.centre + l.place - l.bounces * 8 - l.broken.length * 25, 0, 100); if (!l.onRunway) l.score = Math.min(l.score, 30);
  l.word = l.broken.length ? 'Any landing you walk away from' : !l.onRunway ? 'Down safely, off the runway' : l.score >= 93 ? 'Like butter' : l.score >= 80 ? 'Lovely landing' : l.score >= 62 ? 'Good landing' : l.score >= 42 ? 'Firm but fine' : 'That was a thump';
  const weak = [[l.smooth / 50, l.fpm > 420 ? 'Start the flare a little earlier: ease the nose up at about 30 feet.' : 'A touch more flare would make it even softer.'], [l.centre / 25, `You were ${Math.abs(Math.round(l.off))} m ${l.off > 0 ? 'right' : 'left'} of the centreline. Small corrections, early.`], [l.place / 25, l.past > AIM ? 'You floated past the markers. Bring the power back sooner.' : 'You landed short of the markers. Carry a little more power on final.']] as [number, string][];
  weak.sort((a, b) => a[0] - b[0]); l.note = l.broken[0] ?? (!l.onRunway ? 'Line up with the runway lights and follow the orange gates down.' : l.bounces ? `It bounced ${l.bounces === 1 ? 'once' : l.bounces + ' times'}. Hold the nose steady and let it settle.` : weak[0][0] > 0.93 ? 'Nothing to improve there. Do it again somewhere harder.' : weak[0][1]);
  return l;
}
export { bestApproach };

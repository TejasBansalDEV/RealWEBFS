/** Flies a whole trip: take-off, climb, cruise, descent, landing and roll-out. */
import { type V3, clamp, distance, lerp, local, offset, smooth, wrap, R } from '../geo';
import type { Airport, Runway } from '../world/data';
import type { Aircraft } from './flight';
import { G } from './flight';

/** One end of a runway: where to touch down and which way to point */
export interface Approach { airport: Airport; rw: Runway; name: string; x: number; y: number; ux: number; uy: number; len: number; course: number; w: number }
export function approaches(a: Airport): Approach[] {
  return a.rw.flatMap(r => [
    { airport: a, rw: r, name: r.a, x: r.x1, y: r.y1, ux: r.ux, uy: r.uy, len: r.len, course: Math.atan2(r.ux, r.uy), w: r.w },
    { airport: a, rw: r, name: r.b, x: r.x2, y: r.y2, ux: -r.ux, uy: -r.uy, len: r.len, course: Math.atan2(-r.ux, -r.uy), w: r.w },
  ]);
}
/** The runway end that needs the least turning when arriving from a point */
export function bestApproach(a: Airport, from: V3): Approach {
  const [x, y] = local(a.site, from), inbound = Math.atan2(-x, -y), longest = Math.max(...a.rw.map(r => r.len));
  return approaches(a).filter(p => p.len > longest * 0.7).sort((p, q) => Math.abs(wrap(p.course - inbound)) - Math.abs(wrap(q.course - inbound)))[0];
}
/** Where the aircraft is against an approach: before = metres to the threshold, off = metres right of the line */
export function onApproach(p: Approach, u: V3) {
  const [x, y] = local(p.airport.site, u), dx = x - p.x, dy = y - p.y;
  return { before: -(dx * p.ux + dy * p.uy), off: dx * p.uy - dy * p.ux };
}
export const GLIDE = 0.0524 * 1.05; // about 3.1 degrees
export const AIM = 320;             // touchdown point, metres past the threshold

export type Phase = 'hold' | 'takeoff' | 'climb' | 'cruise' | 'descent' | 'approach' | 'flare' | 'rollout' | 'stopped';

export class Autopilot {
  on = false; phase: Phase = 'cruise'; target: Approach | null = null; cruiseAlt = 2500; private legs: V3[] = []; private side = 0; private lined = false; rounds = 0; private top = 0; private surveyed = false; private escape = false;
  constructor(public ac: Aircraft, private peak: (u: V3) => number) {}

  engage(to: Airport | null, from?: V3) {
    const ac = this.ac; this.on = true; ac.c.pitch = ac.c.roll = ac.c.yaw = 0;
    this.phase = ac.anyWheel ? 'takeoff' : 'climb';
    this.top = this.rounds = 0; this.surveyed = false; if (to) this.plan(bestApproach(to, from ?? ac.frame.u)); else this.target = null;
    if (ac.anyWheel) { ac.c.flap = ac.spec.takeoffFlap; ac.c.parking = false; ac.c.brake = 0; ac.c.spoiler = false; ac.c.reverse = false; }
    if (!to) this.cruiseAlt = Math.max(ac.alt, 900);
  }
  /** Close enough to see the ground: notes how high the hills stand and picks the runway end with the clearer way in */
  private survey(t: Approach) {
    this.surveyed = true; const a = t.airport, e = a.elev, u = this.ac.frame.u; let top = e;
    for (const r of [2500, 4500, 6500, 8500]) for (let i = 0; i < 16; i++) top = Math.max(top, this.peak(offset(a.site, Math.sin(i * Math.PI / 8) * r, Math.cos(i * Math.PI / 8) * r)));
    if (top < e + 260) return; this.top = top; const longest = Math.max(...a.rw.map(r => r.len)), [x, y] = local(a.site, u), inbound = Math.atan2(-x, -y);
    const cost = (p: Approach) => { let up = 0; for (let k = 1000; k < 13000; k += 1000) up = Math.max(up, this.peak(offset(a.site, p.x - p.ux * k, p.y - p.uy * k)) + 60 - e - k * 0.075); return Math.abs(wrap(p.course - inbound)) + up / 220; };
    const best = approaches(a).filter(p => p.len > longest * 0.7).sort((p, q) => cost(p) - cost(q))[0]; this.plan(best);
  }
  /** Highest ground under the next stretch of the approach */
  private under(before: number) { let h = 0; for (const d of [0, 500, 1100, 1800, 2600, 3500]) if (before - d > 800) h = Math.max(h, this.peak(this.spot(before - d, 0)) + 75); return h; }
  plan(p: Approach) {
    this.target = p; const ac = this.ac, d = distance(ac.frame.u, p.airport.site.u), s = ac.spec;
    this.cruiseAlt = Math.min(s.ceiling, Math.max(600, p.airport.elev + 450, ac.ground + 450) + Math.max(0, d - 14000) * (s.kind === 'light' ? 0.02 : 0.045));
    const fin = this.finalLength * (this.top ? 1.45 : 1); this.side = 0; this.legs = []; this.lined = this.escape = false;
    const { before, off } = onApproach(p, ac.frame.u);
    if (before < fin * 1.15 && !(before > fin * 0.45 && Math.abs(off) < (before) * 0.2)) { // passing the field: fly a circuit
      this.side = off >= 0 ? 1 : -1; const wide = Math.max(2600, this.turnR * 2.4);
      if (before < 0) this.legs.push(this.spot(-p.len * 0.5, this.side * wide));
      this.legs.push(this.spot(fin * 1.15, this.side * wide));
    }
    this.legs.push(this.spot(fin, 0));
  }
  private get turnR() { const v = this.ac.spec.vapp * 1.35; return v * v / (G * 0.45); }
  private get finalLength() { return Math.max(4200, this.ac.spec.vapp * 95); }
  private spot(before: number, off: number): V3 { const p = this.target!; return offset(p.airport.site, p.x - p.ux * before + p.uy * off, p.y - p.uy * before - p.ux * off); }

  disengage() { this.on = false; this.ac.guide = null; }

  update(dt: number) {
    const ac = this.ac, s = ac.spec, c = ac.c, t = this.target; if (!this.on) return;
    const g = ac.guide ?? (ac.guide = { bank: 0, climb: 0, yaw: 0, flare: false }); g.flare = false;
    this.air += (ac.tas - this.air) * Math.min(1, dt * 0.9); if (Math.abs(this.air - ac.tas) > 25) this.air = ac.tas; const head = clamp(this.air - ac.speed, -25, 25); // headwind, + when it slows us down
    const V = Math.max(ac.speed, 20); let speed = s.cruise, alt = this.cruiseAlt, course = ac.track, climb: number | null = null;
    const togo = t ? this.remaining() : 1e9;

    if (ac.anyWheel && this.phase !== 'takeoff' && this.phase !== 'rollout' && this.phase !== 'stopped') this.phase = 'rollout';
    if (this.phase === 'takeoff') {
      c.throttle = 1; c.parking = false; c.brake = 0; g.bank = 0; g.climb = ac.ias > s.vr ? 0.12 : 0;
      this.yawHold(ac.heading); if (this.line === null) this.line = ac.trueHeading;
      g.yaw = clamp(wrap(this.line - ac.trueHeading) * 6, -1, 1);
      if (!ac.anyWheel && ac.agl > 12) { this.phase = 'climb'; this.line = null; }
      if (!ac.anyWheel && ac.agl > 6) c.gear = false;
      return;
    }
    if (this.phase === 'rollout' || this.phase === 'stopped') {
      const o = t ? onApproach(t, ac.frame.u) : { before: 0, off: 0 };
      const want = t ? t.course - this.skew(t) - clamp(o.off * 0.012, -0.12, 0.12) : ac.heading;
      c.throttle = 0; c.spoiler = s.spoilers; c.reverse = s.reverse && ac.speed > 28; g.climb = 0; g.bank = 0; g.flare = true;
      g.yaw = clamp(wrap(want - ac.heading) * 5 - (-ac.omega.y) * 2, -1, 1);
      c.brake = ac.airTime > 0 || Math.abs(ac.pitch - ac.restPitch()) > 0.035 && ac.speed > 25 ? 0 : 0.7;
      if (ac.speed < 1) { this.phase = 'stopped'; c.brake = 1; c.parking = true; c.reverse = false; }
      return;
    }
    // ---------------------------------------------- where to point
    let final = false, off = 0, before = 1e9;
    if (t) {
      if (!this.surveyed && distance(ac.frame.u, t.airport.site.u) < 16500 && ac.agl > 150) { this.survey(t); if (this.target !== t) return; }
      ({ before, off } = onApproach(t, ac.frame.u));
      while (this.legs.length > 1 && distance(ac.frame.u, this.legs[0]) < Math.max(900, V * V / (G * 0.4) * 0.8)) this.legs.shift();
      const lead = Math.max(700, V * V / (G * 0.42));
      if (this.legs.length === 1) {
        const rel = Math.abs(wrap(ac.track + this.skew(t) - t.course));
        // lined up: close enough to the centreline to slide onto it in the distance that is left
        const wide = Math.abs(off), catchable = wide < lead * (1 - Math.cos(Math.min(rel, 1.57))) + 120 + Math.max(0, before - 2500) * 0.3;
        if (this.escape) { if (ac.alt > this.top + 60) this.plan(t); } else if (!this.lined) this.lined = before > 1200 && before < this.finalLength * 2.2 && rel < 1.75 && catchable;
        else if (before > 0 && before < 2200 && wide > 45 + before * 0.09 || before > 0 && wide > 400 + before * 0.75) { this.lined = false; this.rounds++; if (this.top) this.escape = true; else this.plan(t); }
        final = this.lined;
        if (!final && !this.escape && before < this.finalLength * 0.8) this.plan(t); // slipped past the turn: fly round again
      }
      if (final) {
        const cut = clamp(off / Math.max(500, V * 11), -0.75, 0.75);
        course = t.course - this.skew(t) - cut;
      } else if (this.escape) course = t.course - this.skew(t) - clamp(off / (V * 14), -0.5, 0.5); // straight up the valley first
      else { const l = local(ac.frame, this.legs[0]); course = Math.atan2(l[0], l[1]); }
    }
    const err = wrap(course - ac.track), max = final && before < 3000 ? 0.36 : 0.5;
    const rate = clamp(err * (final ? 0.3 : 0.22), -0.12, 0.12);
    g.bank = clamp(Math.atan(rate * V / G), -max, max) * (final ? 1 : smooth(45, 170, ac.agl)); g.yaw = 0; // wings level until safely up

    // ---------------------------------------------- how high
    const elev = t ? t.airport.elev : 0, stand = ac.standing(), path = t ? elev + stand + Math.max(0, before + AIM) * GLIDE : 0;
    if (t) {
      const gate = elev + stand + (this.finalLength + AIM) * GLIDE;
      alt = Math.min(this.cruiseAlt, gate + Math.max(0, togo - this.finalLength * 1.35) * (s.kind === 'light' ? 0.07 : 0.062));
      if (!final) alt = Math.max(alt, this.clear(V), this.top && togo < 26000 ? this.top + 150 : 0); else if (this.top) alt = Math.max(alt, this.under(before));
      this.phase = final && before < this.finalLength * 1.05 ? 'approach' : alt < this.cruiseAlt - 20 ? 'descent' : ac.alt < this.cruiseAlt - 80 ? 'climb' : 'cruise';
    } else { alt = Math.max(alt, this.clear(V)); this.phase = Math.abs(ac.alt - alt) > 80 ? (ac.alt < alt ? 'climb' : 'descent') : 'cruise'; }

    // ---------------------------------------------- how fast
    if (t) { const d = Math.max(0, togo - this.finalLength * 0.75); speed = Math.min(s.cruise, head + Math.sqrt((s.vapp - head) ** 2 + 2 * (s.kind === 'light' ? 0.25 : s.kind === 'fighter' && !s.prop ? 1.15 : s.cruise > 300 ? 0.75 : 0.62) * d)); }
    const vmax = s.vmo * 0.96 * Math.sqrt(1.225 / (1.225 * Math.exp(-Math.max(0, ac.alt) / 2975))); speed = Math.min(speed, vmax);
    const rhoK = Math.sqrt(Math.exp(-Math.max(0, elev) / 2975)); speed = Math.max(speed, s.vapp / (final ? rhoK : 1) + Math.min(4, ac.wind.length() * 0.25)); // thin air at high airports, and a little extra in wind
    this.configure(speed, final || togo < this.finalLength * 1.5, before);
    this.throttle(dt, speed);

    const err2 = alt - ac.alt;
    if (final && before < this.finalLength * 1.05) { climb = -GLIDE + clamp((path - ac.alt) * 0.0032, -0.05, 0.05); if (ac.alt < path - 25 && before > 2500) climb = Math.max(climb, 0); else if (this.top && before > 1200) { const u = this.under(before); climb = Math.max(ac.alt > path + 25 ? Math.max(-0.15, climb - (ac.alt - path - 25) * 0.0018) : climb, clamp((u - ac.alt) / (V * 5), -0.15, 0.1)); }
      if (Math.abs(off) > 220 + before * 0.06 && before > 2200) climb = Math.max(climb, clamp((this.clear(V) - ac.alt) / (V * 7), -0.13, this.maxClimb())); } // still sliding across: stay clear of the hills
    else climb = clamp(err2 / (V * 7), -0.13, this.maxClimb());
    if (final && before < 1200) { // flare
      const hgt = ac.alt - elev - stand, start = clamp(V * GLIDE * 4.4, 6, 24);
      if (hgt < start) {
        this.phase = 'flare'; g.flare = true; climb = -(Math.max(0, hgt / start - 0.12) * GLIDE * 0.95 + (s.kind === 'light' ? 0.013 : 0.0075));
        if (hgt < start * 0.6) c.throttle = Math.max(0, c.throttle - dt * 0.45);
        g.bank = clamp(g.bank, -0.09, 0.09);
        g.yaw = clamp(wrap(t!.course - this.skew(t!) - ac.heading) * 4, -1, 1);
      }
    }
    g.climb = climb;
  }
  private line: number | null = null; private yawHold(_: number) {}
  /** Angle between the airport's compass and the aircraft's frame */
  private skew(p: Approach) {
    const f = this.ac.frame, a = local(f, offset(p.airport.site, p.x, p.y)), b = local(f, offset(p.airport.site, p.x + p.ux * 1000, p.y + p.uy * 1000));
    return wrap(p.course - Math.atan2(b[0] - a[0], b[1] - a[1]));
  }
  remaining() { const u = this.ac.frame.u; let d = 0, p = u; for (const l of this.legs) { d += distance(p, l); p = l; } if (this.lined) { const o = onApproach(this.target!, u); if (o.before < this.finalLength) return Math.max(0, o.before); } return d + this.finalLength; }
  private maxClimb() { const s = this.ac.spec, spare = this.ac.ias / (s.vr * 1.12) - 1; return clamp(0.05 + spare * 0.32, 0.02, s.kind === 'fighter' ? 0.42 : 0.23); }
  /** Safe height over the ground ahead */
  private clear(V: number) {
    const ac = this.ac, tx = ac.vel.x / V, ty = -ac.vel.z / V; let need = 0;
    for (const sec of [0, 6, 13, 21, 30, 42, 56]) { const d = Math.min(V * sec, 13000), h = this.peak(offset(ac.frame, tx * d, ty * d)); need = Math.max(need, h + 260 - Math.max(0, d - 2500) * 0.02); }
    return need;
  }
  private throttle(dt: number, want: number) {
    const ac = this.ac, c = ac.c, now = this.air, acc = (now - this.last) / Math.max(dt, 1e-3); this.last = now; this.acc += (acc - this.acc) * Math.min(1, dt * 2);
    c.throttle = clamp(c.throttle + clamp((want - now) * 0.035 - this.acc * 0.16, -0.35, 0.35) * dt, 0, ac.spec.burner && ac.spec.cruise < 400 ? 0.9 : 1);
    c.spoiler = ac.spec.spoilers && now > want + 14 && c.throttle < 0.02 && ac.agl > 300;
  }
  private last = 0; private acc = 0; private air = 0;
  private configure(want: number, landing: boolean, before: number) {
    const ac = this.ac, s = ac.spec, c = ac.c, slow = ac.ias; let f = c.flap;
    if (landing && want < s.cruise * 0.9) {
      const top = before < this.finalLength * 0.8 ? s.landFlap : Math.max(1, s.landFlap - 1);
      while (f < top && slow < s.flaps[f + 1].max * 0.97 && slow < s.vapp * lerp(1.9, 1.32, f / s.landFlap)) f++;
      if (before < this.finalLength * 1.25 && slow < s.gearMax * 0.98) c.gear = true;
    } else if (ac.agl > 60) {
      while (f > 0 && slow > s.vr * lerp(1.55, 1.2, f / s.flaps.length)) f--;
      if (ac.agl > 40) c.gear = false;
    }
    c.flap = f;
  }
}
export { R, smooth };

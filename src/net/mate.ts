/** Another player: turns ten messages a second into smooth flight. */
import { Quaternion } from 'three';
import { type V3, clamp, hyp, local, offset, site, siteAt } from '../geo';
import type { Said } from './state';

const goal = new Quaternion(), GUESS = 1.2; // seconds to carry on in a straight line when messages stop
export class Mate {
  u: V3; y: number; q = new Quaternion(); heard = 0;
  private from; private err: [number, number, number] = [0, 0, 0]; private lag = Infinity;
  constructor(public id: string, public said: Said, now: number) { const p = said.pose; this.from = siteAt(p.lat, p.lon); this.u = this.from.u; this.y = p.alt; this.q.set(...p.q); this.take(said, now); }
  get name() { return this.said.name; }
  /** Metres per second over the ground */
  get speed() { const v = this.said.pose.vel; return this.said.doing === 'paused' ? 0 : hyp(v[0], v[2]); }
  /** Heading from true north */
  get heading() { const [x, y, z, w] = this.said.pose.q; return Math.atan2(-2 * (x * z + w * y), 1 - 2 * (x * x + y * y)); }
  /** Nothing heard for a while: a sleeping tab or a lost connection */
  away(now: number) { return now - this.heard > 9000; }

  take(s: Said, now: number) {
    const p = s.pose; if (this.heard) { this.guess(now); this.u = offset(site(this.u), this.err[0], this.err[1]); this.y += this.err[2]; } const old = this.u, y = this.y; // where it would be drawn right now
    // clocks differ and messages arrive unevenly, so trust the quickest trip seen lately
    const lag = now - s.at; this.lag = lag < this.lag || lag - this.lag > 4000 ? lag : this.lag + (lag - this.lag) * 0.01; this.said = s; this.heard = now || 1; this.from = siteAt(p.lat, p.lon); this.guess(now);
    const l = local(site(this.u), old), e = this.err; e[0] = l[0]; e[1] = l[1]; e[2] = y - this.y; if (hyp(e[0], e[1], e[2]) > 700) e.fill(0); // a new flight, not a wobble
  }
  private guess(now: number) {
    const p = this.said.pose, t = this.said.doing === 'paused' ? 0 : clamp((now - this.lag - this.said.at) / 1000, 0, GUESS); this.u = offset(this.from, p.vel[0] * t, -p.vel[2] * t); this.y = p.alt + p.vel[1] * t;
  }
  /** Moves on to this moment; leftover error fades instead of jumping */
  step(dt: number, now: number) {
    this.guess(now); const e = this.err, k = Math.exp(-dt * 5); e[0] *= k; e[1] *= k; e[2] *= k; this.u = offset(site(this.u), e[0], e[1]); this.y += e[2];
    this.q.slerp(goal.set(...this.said.pose.q), 1 - Math.exp(-dt * 11));
  }
}

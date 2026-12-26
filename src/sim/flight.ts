/** Six-degree-of-freedom flight model: lift, drag, thrust, moments, wheels. */
import { Quaternion, Vector3 } from 'three';
import { Frame, type V3, clamp, lerp, offset, smooth } from '../geo';
import type { PlaneSpec } from '../planes/specs';

export interface Controls {
  pitch: number; roll: number; yaw: number; // -1..1, + is nose up, right wing down, nose right
  throttle: number; brake: number; trim: number;
  gear: boolean; flap: number; spoiler: boolean; reverse: boolean; parking: boolean;
}
/** What the autopilot asks for, in place of the yoke */
export interface Guide { bank: number; climb: number; yaw: number; flare: boolean }
export interface GroundWorld { height(u: V3): number; coast(u: V3): number }
export type FlightEvent =
  | { type: 'touch'; vs: number; pitch: number; bank: number; speed: number }
  | { type: 'liftoff' } | { type: 'crash'; why: string } | { type: 'collapse' } | { type: 'scrape' } | { type: 'gearDamage' } | { type: 'splash' };

export const G = 9.81;
/** The air thins faster than in reality because the mountains and cruise levels are lower too */
export const density = (h: number) => 1.225 * Math.exp(-Math.max(0, h) / 2975);
export const soundSpeed = (h: number) => 340 - 45 * clamp(h / 3300, 0, 1);

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), arm = new Vector3(), qi = new Quaternion(), dq = new Quaternion();

export class Aircraft {
  frame: Frame; alt = 0;
  q = new Quaternion(); vel = new Vector3(); omega = new Vector3();
  force = new Vector3(); moment = new Vector3();
  c: Controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, trim: 0, gear: true, flap: 0, spoiler: false, reverse: false, parking: true };
  assist = true; guide: Guide | null = null;
  wind = new Vector3(); gust = new Vector3(); turbulence = 0;
  // moving parts, 0..1
  gear = 1; flap = 0; spoiler = 0; reverser = 0; droop = 0;
  n: number[]; thrust = 0; burner = 0;
  surf = { pitch: 0, roll: 0, yaw: 0 };
  squash: number[]; spin = 0; steer = 0;
  // read-outs
  tas = 0; ias = 0; mach = 0; alpha = 0; beta = 0; load = 1; agl = 0; ground = 0; vs = 0;
  onGround = false; anyWheel = false; stalled = false; crashed = false; collapsed = false; gearBroken = false; overspeed = false; water = false;
  airTime = 0; time = 0;
  events: FlightEvent[] = [];
  private hold: number | null = null; private ix: number; private iy: number; private iz: number; private scrape = 0; private lowCall = 0;

  constructor(public spec: PlaneSpec, public world: GroundWorld, start: V3) {
    this.frame = new Frame(start);
    const m = spec.mass, slim = spec.kind === 'fighter' ? 0.8 : 1;
    this.iz = m * (spec.b * 0.13) ** 2 * slim;            // roll
    this.ix = m * (spec.L * 0.19) ** 2;                    // pitch
    this.iy = m * ((spec.b + spec.L) * 0.5 * 0.2) ** 2;    // yaw
    this.n = spec.engines.map(() => 0.2);
    this.squash = spec.wheels.map(() => 0);
    this.tail = this.restPitch() > 0.05; const main = spec.wheels.find(w => !w.steer)!, nose = spec.wheels.find(w => w.steer)!, end = spec.points[1];
    this.base = Math.abs(nose.p[2] - main.p[2]); this.strike = this.tail ? 0.24 : Math.atan2(end[1] - main.p[1], end[2] - main.p[2]) - 0.03;
  }

  /** Puts the aircraft somewhere. heading is measured from the frame's north, clockwise. */
  put(u: V3, alt: number, heading: number, speed: number, climb = 0, pitch = 0) {
    this.frame = new Frame(u); this.alt = alt;
    this.q.setFromAxisAngle(v1.set(0, 1, 0), -heading).multiply(dq.setFromAxisAngle(v1.set(1, 0, 0), pitch));
    this.vel.set(Math.sin(heading) * speed * Math.cos(climb), Math.sin(climb) * speed, -Math.cos(heading) * speed * Math.cos(climb));
    this.omega.set(0, 0, 0); this.hold = null; this.lastA = NaN; this.lowCall = 0; this.squash.fill(0); this.airTime = speed > 10 ? 10 : 0; this.wasDown = this.anyWheel = this.onGround = speed <= 10;
    this.refresh();
  }
  /** Sets the trim so the aircraft flies level by itself at this speed, and says at what angle to the air it will sit */
  balance(speed: number) {
    const s = this.spec, fs = s.flaps, at = this.flap * (fs.length - 1), k = Math.floor(at + 1e-6), dcl = lerp(fs[k].cl, fs[Math.min(fs.length - 1, k + 1)].cl, at - k);
    const a = clamp((s.mass * G / (0.5 * density(this.alt) * speed * speed * s.S) - s.cl0 - dcl) / s.cla, -0.05, (s.stall - dcl * 1.6) * Math.PI / 180 * 0.85);
    this.c.trim = ((a - 0.03) / 0.72 - 0.02) / 0.35; return a;
  }
  /** Height of the origin above the ground when standing on its wheels */
  standing() { const w = this.spec.wheels; return -Math.min(...w.map(x => x.p[1])) - 0.12; }
  /** Nose-up angle when parked (tail-draggers sit nose high) */
  restPitch() { const s = this.spec.wheels.find(w => w.steer)!, m = this.spec.wheels.find(w => !w.steer)!; return Math.atan((s.p[1] - m.p[1]) / (s.p[2] - m.p[2])); }
  settle() { const w = this.spec.wheels, p = this.restPitch(), m = w.find(x => !x.steer)!; return -(m.p[1] * Math.cos(p) - m.p[2] * Math.sin(p)) - 0.1; }

  get fwd() { return v3.set(0, 0, -1).applyQuaternion(this.q); }
  /** Heading from the frame's north, radians clockwise */
  get heading() { const f = this.fwd; return Math.atan2(f.x, -f.z); }
  get trueHeading() { const h = (this.heading + this.frame.twist) % (2 * Math.PI); return h < 0 ? h + 2 * Math.PI : h; }
  get track() { return Math.atan2(this.vel.x, -this.vel.z); }
  get pitch() { return Math.asin(clamp(this.fwd.y, -1, 1)); }
  get bank() { v1.set(1, 0, 0).applyQuaternion(this.q); v2.set(0, 1, 0).applyQuaternion(this.q); return Math.atan2(-v1.y, v2.y); }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get path() { return Math.atan2(this.vel.y, Math.max(1, this.speed)); }
  get gearDown() { return this.gear > 0.97 && !this.collapsed; }
  private refresh() { this.ground = this.world.height(this.frame.u); this.agl = this.alt - this.ground - this.standing(); this.vs = this.vel.y; }

  step(dt: number) {
    const s = this.spec, c = this.c; this.time += dt;
    // ------------------------------------------------ slow-moving systems
    const wantGear = !s.retract || c.gear ? 1 : 0;
    if (!(wantGear === 0 && this.anyWheel) && !this.gearBroken) this.gear = clamp(this.gear + Math.sign(wantGear - this.gear) * dt / s.gearTime, 0, 1);
    const fs = s.flaps, fi = clamp(c.flap, 0, fs.length - 1), ft = fi / Math.max(1, fs.length - 1);
    this.flap += clamp(ft - this.flap, -dt * 0.11, dt * 0.11);
    this.droop += clamp((s.id === 'concorde' ? fi / 2 : 0) - this.droop, -dt * 0.2, dt * 0.2);
    this.spoiler += clamp((c.spoiler && s.spoilers ? 1 : 0) - this.spoiler, -dt * 1.4, dt * 1.4);
    const rev = c.reverse && s.reverse && this.anyWheel;
    this.reverser += clamp((rev ? 1 : 0) - this.reverser, -dt, dt);

    // ------------------------------------------------ air data
    qi.copy(this.q).invert();
    if (this.turbulence > 0) {
      const t = this.time, k = this.turbulence * smooth(0, 200, this.agl + 60);
      this.gust.set(Math.sin(t * 0.9) + Math.sin(t * 2.3 + 1), Math.sin(t * 1.3 + 2) + Math.sin(t * 3.1), Math.sin(t * 1.1 + 4) + Math.sin(t * 2.7)).multiplyScalar(k);
    }
    const air = v1.copy(this.vel).sub(this.wind).sub(this.gust).applyQuaternion(qi);
    const V = air.length(), rho = density(this.alt), qbar = 0.5 * rho * V * V, slow = V < 3;
    this.tas = V; this.ias = V * Math.sqrt(rho / 1.225); this.mach = V / soundSpeed(this.alt);
    const a = slow ? 0 : Math.atan2(-air.y, -air.z), b = slow ? 0 : Math.asin(clamp(air.x / V, -1, 1));
    this.alpha = a; this.beta = b;
    const F = this.force.set(0, 0, 0), M = this.moment.set(0, 0, 0);

    // ------------------------------------------------ engines
    let total = 0; const thrustAt: number[] = [];
    const thr = clamp(this.saving && this.assist ? Math.max(c.throttle, 0.95) : c.throttle, 0, 1); // the rescue borrows the engines, the lever stays where it was
    this.burner = s.burner ? smooth(0.9, 1, this.n[0]) : 0;
    s.engines.forEach((e, i) => {
      const want = this.crashed ? 0 : 0.2 + 0.8 * (this.reverser > 0.5 && rev ? Math.max(thr, 0.85) : rev ? 0 : thr), n = this.n[i];
      const rate = want > n ? s.spool * lerp(0.45, 1.25, smooth(0.2, 0.75, n)) : s.spool * 1.15;
      this.n[i] = n + clamp(want - n, -rate * dt, rate * dt);
      const x = Math.max(0, (this.n[i] - 0.2) / 0.8), lapse = Math.pow(rho / 1.225, 0.72);
      let T: number;
      if (e.power) { const P = e.power * (0.03 + 0.97 * Math.pow(x, 1.4)); T = Math.min(P * 0.82 / Math.max(V, 1), P / (e.power > 1e6 ? 48 : 27)) * lapse * (x < 0.02 && V > 25 ? 0.2 : 1); }
      else { const dry = e.thrust! * (0.04 + 0.96 * Math.pow(x, 1.6)); T = (dry + (s.burner ? (s.burner - e.thrust!) * this.burner : 0)) * lapse * (1 - 0.28 * Math.min(this.mach, 0.9) + (s.burner && this.mach > 0.9 ? (this.mach - 0.9) * (s.id === 'f16' ? 0.45 : 0.85) : 0)); }
      if (this.crashed) T = 0;
      if (this.reverser > 0.5) T *= -0.42;
      thrustAt[i] = T; total += T;
      F.z -= T; arm.set(...e.p); M.y += -T * arm.x * 0.35; M.x += T * arm.y * 0.12;
    });
    this.thrust = total;

    // ------------------------------------------------ wings
    const k0 = Math.floor(this.flap * (fs.length - 1) + 1e-6), k1 = Math.min(fs.length - 1, k0 + 1), kt = this.flap * (fs.length - 1) - k0;
    const dcl = lerp(fs[k0].cl, fs[k1].cl, kt), dcd = lerp(fs[k0].cd, fs[k1].cd, kt);
    const stall = (s.stall - (dcl * 1.6)) * Math.PI / 180;
    const span = clamp((this.agl + 2) / s.b, 0.05, 1.5), ge = 1 - 0.32 * Math.exp(-span * 3.2);
    const sig = 1 / (1 + Math.exp(-(Math.abs(a) - stall) * 42));
    const sa = Math.sin(a), lin = s.cl0 + s.cla * a;
    const plate = 2 * Math.sign(a) * sa * sa * Math.cos(a) * 0.9;
    let CL = (1 - sig) * lin + sig * plate + dcl * (1 - sig * 0.6);
    CL *= 1 + (1 - ge) * 0.22; CL *= 1 - 0.55 * this.spoiler * (this.anyWheel ? 1.5 : 0.45);
    const wave = s.burner ? (s.id === 'f16' ? 0.022 : 0.009) * smooth(0.9, 1.08, this.mach) + 0.03 * Math.max(0, this.mach - (s.id === 'f16' ? 1.45 : 1.95)) : 26 * Math.pow(Math.max(0, this.mach - s.mdd), 3) + 0.05 * Math.max(0, this.mach - s.mdd);
    const cdGear = s.retract ? this.gear * 0.02 : 0;
    const CD = s.cd0 + s.k * CL * CL * ge + dcd + cdGear + this.spoiler * 0.055 + wave + sig * 2.1 * sa * sa + 0.4 * b * b;
    this.stalled = sig > 0.45 && !this.anyWheel && V > 5;
    if (!slow) {
      const L = qbar * s.S * CL, D = qbar * s.S * CD;
      v2.copy(air).multiplyScalar(-1 / V); F.addScaledVector(v2, D);
      v2.set(0, -air.z, air.y).normalize(); F.addScaledVector(v2, L); // across the flow, in the plane of symmetry
      F.x -= qbar * s.S * 0.85 * b;
    }

    // ------------------------------------------------ moments and control surfaces
    const p = -this.omega.z, r = -this.omega.y, q = this.omega.x, hv = 1 / (2 * Math.max(V, 12));
    const cm0 = -1.0 * (a - (this.hold === null && !this.assist ? 0 : 0) - 0.03) * (1 - sig * 0.35) - 24 * q * s.c * hv * (s.id === 'concorde' ? 0.12 : 1);
    const cr0 = -0.09 * b - 0.48 * p * s.b * hv + 0.08 * r * s.b * hv;
    const cy0 = 0.13 * b - 0.24 * r * s.b * hv - 0.02 * p * s.b * hv;
    const E = 0.72, A = 0.085 + 0.05 * s.roll, U = 0.085; // full-deflection power
    const qS = qbar * s.S, rx = this.ix / Math.max(qS * s.c * E, 1), rz = this.iz / Math.max(qS * s.b * A, 1), ry = this.iy / Math.max(qS * s.b * U, 1);
    let de: number, da: number, dr: number;
    if (this.assist || this.guide || s.fbw) {
      // fly-by-wire: work out the surfaces that give the turn rates we want
      const w = this.fly(dt, a, b, stall, V, q);
      de = (rx * (w.q - q) * 3.2 * qS * s.c * E / this.ix * this.ix / Math.max(qS * s.c, 1) - cm0) / E;
      da = (rz * (w.p - p) * 3.6 * A - cr0) / A;
      dr = (ry * (w.r - r) * 2.4 * U - cy0) / U;
    } else {
      if (!this.anyWheel) c.trim = clamp(c.trim + c.pitch * dt * 0.12, -0.6, 1.2); // the trim wheel slowly takes over what the pilot is holding
      const wash = clamp(140 / Math.max(this.ias, 60), 0.25, 1.4) ** (s.kind === 'light' ? 0.5 : 1);
      de = c.pitch * Math.min(1, wash) + c.trim * 0.35 + 0.02; da = c.roll * Math.min(1, wash); dr = c.yaw;
      this.hold = null;
    }
    const lag = 1 - Math.exp(-dt * 14), sf = this.surf;
    sf.pitch += (clamp(de, -1, 1) - sf.pitch) * lag; sf.roll += (clamp(da, -1, 1) - sf.roll) * lag; sf.yaw += (clamp(dr, -1, 1) - sf.yaw) * lag;
    if (!slow) {
      const wash = 1 - sig * 0.5;
      M.x += qS * s.c * (cm0 + E * sf.pitch * wash);
      M.z -= qS * s.b * (cr0 + A * sf.roll * wash + (sig > 0.3 ? 0.02 * Math.sin(this.time * 2.1) * sig : 0));
      M.y -= qS * s.b * (cy0 + U * sf.yaw);
    }

    // ------------------------------------------------ wheels and hull on the ground
    const wasAny = this.anyWheel, vsBefore = this.vel.y;
    this.ground = this.world.height(this.frame.u);
    this.agl = this.alt - this.ground - this.standing();
    let wheels = 0, hull = false;
    F.applyQuaternion(this.q);                                    // to frame axes
    if (this.agl < 40) {
      const kk = s.mass * G / (0.16 * Math.max(0.5, s.wheels[1].travel / 0.3)) / Math.max(1, s.wheels.length - 0.6), dd = 1.05 * Math.sqrt(kk * s.mass / s.wheels.length);
      if (this.gear > 0.9 && !this.collapsed) for (let i = 0; i < s.wheels.length; i++) {
        const w = s.wheels[i], P = v1.set(...w.p).applyQuaternion(this.q);
        const depth = this.ground - (this.alt + P.y);
        if (depth <= 0) { this.squash[i] += -this.squash[i] * Math.min(1, dt * 8); continue; }
        wheels++; this.squash[i] = Math.min(depth, w.travel * 1.3);
        arm.copy(P); v2.copy(this.omega).applyQuaternion(this.q).cross(arm).add(this.vel); // speed of the contact point
        const N = Math.max(0, kk * depth + (depth > w.travel ? kk * 6 * (depth - w.travel) : 0) - dd * v2.y);
        const f = this.fwd; let hx = f.x, hz = f.z; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
        if (w.steer) { const cs = Math.cos(this.steer), sn = Math.sin(this.steer) * (w.p[2] > 0 ? -1 : 1); const nx = hx * cs - hz * sn; hz = hx * sn + hz * cs; hx = nx; }
        const vf = v2.x * hx + v2.z * hz, vsd = -v2.x * hz + v2.z * hx; // along and across the wheel
        const share = s.mass / s.wheels.length, bite = 0.35 / dt * share * 0.12;
        const brake = w.brake ? Math.max(c.brake * (this.tail ? 0.35 : 1), c.parking ? 1 : 0) : 0;
        const fl = -clamp(vf * bite, -1, 1) * Math.min(Math.abs(vf) * bite, N * (0.018 + 0.42 * brake)), fs2 = -clamp(vsd * bite, -N * 0.8, N * 0.8);
        v2.set(hx * fl - hz * fs2, N, hz * fl + hx * fs2);
        F.add(v2); M.add(v3.copy(arm).cross(v2).applyQuaternion(qi));
      } else this.squash.fill(0);
      for (const pt of s.points) {
        const P = v1.set(...pt).applyQuaternion(this.q), depth = this.ground - (this.alt + P.y);
        if (depth <= 0) continue;
        hull = true; arm.copy(P); v2.copy(this.omega).applyQuaternion(this.q).cross(arm).add(this.vel);
        const N = Math.max(0, s.mass * G * 2.2 * depth - Math.sqrt(s.mass * G * 2.2 * s.mass) * 0.7 * v2.y), sp = Math.hypot(v2.x, v2.z) || 1, fr = Math.min(N * 0.38, sp * s.mass * 1.2);
        v2.set(-v2.x / sp * fr, N, -v2.z / sp * fr); F.add(v2); M.add(v3.copy(arm).cross(v2).applyQuaternion(qi));
      }
    } else this.squash.fill(0);
    this.anyWheel = wheels > 0; this.onGround = wheels > 1 || hull;
    this.water = false;
    if ((wheels || hull) && !this.crashed) {
      this.water = this.world.coast(this.frame.u) < 0;
      const steep = Math.abs(this.bank) > 0.75 || this.pitch < -0.3;
      if (this.water) this.crash('You came down in the water', 'splash');
      else if (hull && (vsBefore < -5 || steep)) this.crash('You hit the ground too hard');
      else if (vsBefore < -9.5) this.crash('You hit the ground too hard');
      else if (hull && this.scrape <= 0) { this.events.push({ type: 'scrape' }); this.scrape = 3; }
      if (!this.crashed && wheels && !wasAny && vsBefore < -5.8 && !this.collapsed) { this.collapsed = true; this.events.push({ type: 'collapse' }); }
    }
    this.scrape -= dt;
    const touching = wheels > 0 || hull;
    if (touching && !this.wasDown && this.airTime > 2.5) { this.events.push({ type: 'touch', vs: vsBefore, pitch: this.pitch, bank: this.bank, speed: this.speed }); this.wasDown = true; }
    if (touching) { if (this.airTime > 0 && this.airTime < 2.5) this.airTime = 0; this.airTime = 0; this.wasDown = true; }
    else { this.airTime += dt; if (this.wasDown && this.airTime > 1.2) { this.wasDown = false; this.events.push({ type: 'liftoff' }); } }

    // ------------------------------------------------ add it all up
    this.load += (F.dot(v2.set(0, 1, 0).applyQuaternion(this.q)) / (s.mass * G) - this.load) * Math.min(1, dt * 8);
    F.y -= s.mass * G;
    this.vel.addScaledVector(F, dt / s.mass);
    if (this.crashed) { this.vel.multiplyScalar(Math.exp(-dt * 1.6)); this.omega.multiplyScalar(Math.exp(-dt * 3)); }
    const o = this.omega, gx = (this.iz - this.iy) * o.y * o.z, gy = (this.ix - this.iz) * o.z * o.x, gz = (this.iy - this.ix) * o.x * o.y;
    o.x += (M.x - gx) / this.ix * dt; o.y += (M.y - gy) / this.iy * dt; o.z += (M.z - gz) / this.iz * dt;
    if (wheels > 1 && !this.assist && !this.guide) o.y *= Math.exp(-dt * 1.6); // tyres resist being swung round
    if (this.anyWheel && this.speed < 0.4 && (c.parking || c.brake > 0.5) && this.n[0] < 0.35) { this.vel.x *= 0.9; this.vel.z *= 0.9; o.y *= 0.9; }
    const w = o.length(); if (w > 1e-9) this.q.multiply(dq.setFromAxisAngle(v1.copy(o).multiplyScalar(1 / w), w * dt)).normalize();
    this.frame.move(this.vel.x * dt, -this.vel.z * dt); this.alt += this.vel.y * dt; this.vs = this.vel.y;
    if (this.alt < this.ground + 0.2) { this.alt = this.ground + 0.2; if (this.vel.y < 0) this.vel.y = 0; }
    const st = this.guide ? this.guide.yaw : c.yaw + (this.assist && Math.abs(c.yaw) < 0.1 ? c.roll * 0.8 : 0);
    this.steer += (clamp(st, -1, 1) * clamp(this.base * 3.2 / Math.max(4, this.speed * this.speed), 0.001, 1.05) - this.steer) * Math.min(1, dt * 5);
    this.spin += this.anyWheel ? this.speed * dt : 0;

    // ------------------------------------------------ limits
    this.overspeed = this.ias > s.vmo * 1.03;
    if (s.retract && this.gear > 0.15 && this.ias > s.gearMax * 1.22 && !this.gearBroken && !this.anyWheel) { this.gearBroken = true; this.collapsed = true; this.events.push({ type: 'gearDamage' }); }
  }
  private wasDown = true;
  /** Sits on a tail wheel, so hard braking would tip it over */
  readonly tail: boolean;
  /** Distance between nose and main wheels, and the nose-up angle at which the tail meets the runway */
  readonly base: number; readonly strike: number;
  crash(why: string, type: 'crash' | 'splash' = 'crash') { if (this.crashed) return; this.crashed = true; if (type === 'splash') this.events.push({ type: 'splash' }); this.events.push({ type: 'crash', why }); }

  /** Turns yoke or autopilot requests into the turn rates we want (roll p, pitch q, yaw r) */
  private fly(dt: number, a: number, b: number, stall: number, V: number, q: number) {
    const s = this.spec, c = this.c, g = this.guide, bank = this.bank, pitch = this.pitch, vv = Math.max(V, s.vr * 0.8);
    let p: number, qc: number, r: number;
    const fighter = s.bank > 90, lim = s.bank * Math.PI / 180;
    if (this.anyWheel) {
      p = -bank * 2; this.hold = null; this.lastA = NaN; this.lowCall = 0;
      const tail = this.tail, want = g ? (g.flare ? 0 : g.climb > 0.05 ? 0.16 : 0) : 0;
      if (tail) qc = c.pitch > 0.05 || want ? clamp(0.2 - pitch, -0.12, 0.15) : V > s.vr * 0.55 && c.throttle > 0.4 ? clamp(0.02 - pitch, -0.15, 0.15) : clamp(this.restPitch() - pitch, -0.05, 0.05);
      else if (want) qc = clamp(want - pitch, -0.05, 0.06);
      else if (c.pitch > 0.05) qc = Math.min(c.pitch * 0.09, (Math.min(0.2, this.strike) - pitch) * 1.2);
      else qc = clamp((this.restPitch() - pitch) * 0.7, -0.05, 0.03);
      const st = g ? g.yaw : c.yaw + c.roll * 0.4;
      r = st * lerp(0.35, 0.09, smooth(5, 50, this.speed));
      return { p, q: qc, r };
    }
    if (g) p = clamp((g.bank - bank) * 1.1, -s.roll * 0.6, s.roll * 0.6);
    else if (Math.abs(c.roll) > 0.03) {
      p = c.roll * s.roll;
      if (!fighter) { const room = lim - Math.sign(p) * bank; p = Math.sign(p) * Math.min(Math.abs(p), Math.max(-0.3, room * 2.2)); }
    } else p = Math.abs(bank) < 0.11 ? -bank * 0.9 : fighter ? 0 : -Math.sign(bank) * (Math.abs(bank) > 0.6 ? 0.2 : 0.13); // let go and the wings come level
    const cb = Math.cos(bank), turn = Math.abs(cb) > 0.35 ? clamp(G / vv * Math.sin(bank) * Math.sin(bank) / Math.max(0.35, cb), 0, 0.5) : 0;
    const top = Math.min(fighter ? lerp(0.75, 0.2, this.gear) : 0.16, (s.g - 1) * G / vv); // calmer controls with the wheels down
    const path = this.path;
    if (g) this.hold = g.climb;
    if (!g && this.assist && !(fighter && this.agl > 400)) { // the stick bends the flight path itself, so letting go always settles
      if (this.hold === null) this.hold = clamp(path, -0.35, 0.35); const slack = Math.abs(c.pitch) > 0.03 ? lerp(0.045, 0.085, smooth(30, 250, this.agl)) : 0.03, bend = fighter ? 0.22 : clamp(9 / vv, 0.07, 0.2);
      this.hold = clamp(this.hold + c.pitch * bend * dt, path - slack, path + slack); this.hold = clamp(this.hold, -0.3, fighter ? 0.6 : 0.36);
      if (this.gear > 0.9 && this.agl < 30 && this.ias < s.vapp * 1.5) this.hold = Math.max(this.hold, -(1.5 + Math.max(0, this.agl) * 0.26) / vv); // a cushion for the last few metres
      const rate = (this.load * cb - Math.cos(path)) * G / vv; qc = turn + clamp((this.hold - path) * 3.2 + c.pitch * bend * 0.6 - rate * 1.8, -top, top);
    } else if (!g && Math.abs(c.pitch) > 0.03) {
      this.hold = null; qc = turn + (c.pitch > 0 ? c.pitch * top : c.pitch * top * 0.75);
      if (!fighter) { const up = 0.42 - pitch, dn = pitch + 0.3; qc = clamp(qc, -Math.max(-0.02, dn * 0.7), Math.max(-0.02, up * 0.7) + turn); }
    } else {
      if (this.hold === null) this.hold = clamp(path + q * 0.5, fighter ? -1.2 : -0.25, fighter ? 1.2 : 0.3);
      const nz = this.vel.y; void nz;
      const rate = (this.load * cb - Math.cos(path)) * G / vv; // how fast the path is bending now
      qc = turn + clamp((this.hold - path) * 1.15 - rate * 0.55, -top, top);
    }
    if (!g?.flare && (this.assist || g)) { // keep off the stall
      if (!Number.isFinite(this.lastA)) { this.lastA = a; this.da = 0; } // just started or just left the ground
      this.da += ((a - this.lastA) / dt - this.da) * Math.min(1, dt * 10); this.lastA = a; const lead = stall - (s.kind === 'light' ? 0.075 : 0.05) - a - clamp(this.da, 0, 0.5) * 0.35; qc = Math.min(qc, lead * 2.2);
      if (lead < 0.012 && this.agl > 15) { this.lowCall = 1.5; }
    }
    this.lowCall -= dt;
    qc = Math.max(qc, (-0.1 - a) * 1.8); if (this.agl < 9 && (this.assist || g)) qc = Math.min(qc, (this.strike - pitch) * 2.5); // mind the tail
    r = G / vv * Math.sin(bank) * 0.95 + b * 0.9 + (g ? g.yaw : c.yaw) * 0.16;
    return { p, q: qc, r };
  }
  private da = 0; private lastA = NaN;
  /** True while the assist is adding power to stop a stall */
  get saving() { return this.lowCall > 0; }
  /** World position of a point given in body axes, as [ground position, height] */
  pointAt(p: [number, number, number]): [V3, number] { v1.set(...p).applyQuaternion(this.q); return [offset(this.frame, v1.x, -v1.z), this.alt + v1.y]; }
}

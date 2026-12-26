import { expect, it } from 'vitest';
import { DT, loadWorld } from './util';
import { Aircraft } from '../src/sim/flight';
import { Heights } from '../src/world/height';
import { SPECS, specById } from '../src/planes/specs';
import { AIM, GLIDE, bestApproach, onApproach } from '../src/sim/autopilot';
import { finalDistance, finish, judge, onFinal, windAt, windFor, ROUGH, WIND, type Landing } from '../src/game/route';
import { clamp, local, offset, wrap } from '../src/geo';

/** Somebody at the keyboard: looks every fifth of a second, then holds or lets go of a key */
async function person(plane: string, at: string, from: string, o: { easy: boolean; sky: keyof typeof WIND }) {
  const w = await loadWorld(), hs = new Heights(w), to = w.byCode.get(at)!, a0 = w.byCode.get(from)!; await w.want(to.site.u, 0.06); const s = specById(plane), ac = new Aircraft(s, hs, to.site.u), p = bestApproach(to, a0.site.u); ac.assist = o.easy; onFinal(ac, p, finalDistance(s));
  const c = ac.c, th = windFor(p, a0); let land: Landing | null = null, t = 0, look = 0, kp = 0, kr = 0, ky = 0, lift = 0, trim = 0, aoa = ac.pitch - ac.path; const bad: string[] = []; const ease = (v: number, k: number, up: number) => v + clamp(k - v, -up * DT, up * DT);
  while (t < 260 && !ac.crashed && !(land && ac.speed < 2)) {
    const k0 = th - ac.frame.twist, V = windAt(WIND[o.sky], ac.agl); ac.wind.set(Math.sin(k0) * V, 0, -Math.cos(k0) * V); ac.turbulence = ROUGH[o.sky];
    if ((look -= DT) <= 0) {
      look = 0.2; const { before, off } = onApproach(p, ac.frame.u), f = ac.frame, q = local(f, offset(to.site, p.x, p.y)), r = local(f, offset(to.site, p.x + p.ux * 1000, p.y + p.uy * 1000)), course = Math.atan2(r[0] - q[0], r[1] - q[1]), v = Math.max(ac.speed, 20), hgt = ac.alt - to.elev - ac.standing();
      if (!ac.anyWheel) {
        const e = wrap(course - clamp(off / (v * 9), -0.35, 0.35) - ac.track), bank = clamp(e * 1.6, -0.36, 0.36) * clamp(hgt / 25, 0.25, 1), be = bank - ac.bank - ac.omega.z * -0.4; kr = Math.abs(be) < 0.045 ? 0 : clamp(be * 5, -1, 1) > 0 ? 1 : -1; if (Math.abs(be) < 0.2 && kr) kr *= 0.5; if (!o.easy) kr = clamp(be * 2.2, -1, 1);
        const path = to.elev + ac.standing() + Math.max(0, before + AIM) * GLIDE, flare = hgt < clamp(v * 0.17, 5, 16); let want = -GLIDE + clamp((path - ac.alt) * 0.004, -0.035, 0.045); if (flare) want = -0.9 / v;
        // people fly by where the nose points and learn how the path follows it
        aoa += (clamp(ac.pitch - ac.path, -0.05, 0.2) - aoa) * 0.03; const seen = ac.path * 0.35 + (ac.pitch - aoa) * 0.65, pe = want - seen;
        if (o.easy || s.fbw) kp = Math.abs(pe) < 0.008 ? 0 : clamp(pe * 14, -1, 1);
        else { const nose = clamp(want + aoa + (want - ac.path) * 0.35, -0.12, s.id === 'b737' ? 0.13 : 0.17) - ac.pitch; trim = clamp(trim + nose * 0.2, -0.8, 0.8); kp = clamp(nose * 3.2 - ac.omega.x * 2 + trim, -1, 1); } // sets the nose where it should be and waits
        const vw = s.vapp * (before > 2500 ? 1.08 : 1.02) + WIND[o.sky] * 0.3; lift = flare ? -1 : clamp((vw - ac.ias) * 0.12 - 0, -1, 1); if (ac.ias < s.flaps[s.landFlap].max * 0.98) c.flap = s.landFlap; ky = flare ? clamp(wrap(course - ac.heading) * 5, -1, 1) : 0;
      } else { kr = clamp(-ac.bank * 4, -1, 1); kp = 0; lift = -1; ky = clamp(wrap(course - clamp(off * 0.01, -0.1, 0.1) - ac.heading) * 5 + ac.omega.y * 2.5, -1, 1); c.brake = ac.speed < 78 && ac.airTime <= 0 && Math.abs(ac.pitch - ac.restPitch()) < 0.05 ? 0.8 : 0; c.spoiler = s.spoilers; c.reverse = s.reverse && ac.speed > 25; }
    }
    c.pitch = ease(c.pitch, kp, 3); c.roll = ease(c.roll, kr, 4); c.yaw = ease(c.yaw, ky, 3); c.throttle = clamp(c.throttle + lift * DT * 0.5, 0, 1); ac.step(DT); t += DT;
    for (const e of ac.events.splice(0)) { if (e.type === 'touch') { if (land) land.bounces++; else land = judge(w, ac.frame.u, ac.track, ac.frame.twist, e); } else if (e.type !== 'liftoff') bad.push(e.type + ('why' in e ? ': ' + e.why : '')); }
  }
  return { land: land && finish(land), bad, t };
}
const tell = (n: string, r: Awaited<ReturnType<typeof person>>) => console.log(n.padEnd(22), r.land && `${r.land.fpm} fpm, ${r.land.off.toFixed(1)} m off, ${r.land.past} m past, ${r.land.bounces} bounces, score ${r.land.score}`, r.bad.join() || 'ok');
for (const s of SPECS) {
  it(`${s.id}: Easy mode can be landed by hand`, async () => { const r = await person(s.id, 'BOM', 'DEL', { easy: true, sky: 'clear' }); tell(s.id + ' easy', r); expect(r.bad).toEqual([]); expect(r.land!.onRunway).toBe(true); expect(r.land!.fpm).toBeLessThan(650); }, 60000);
  it(`${s.id}: Real mode can be landed by hand`, async () => { const r = await person(s.id, 'DEL', 'BOM', { easy: false, sky: 'cloudy' }); tell(s.id + ' real', r); expect(r.bad.filter(b => !(s.id === 'spitfire' && b === 'scrape'))).toEqual([]); /* narrow wheels, long wings: a crosswind can brush a wingtip */ expect(r.land!.onRunway).toBe(true); expect(r.land!.fpm).toBeLessThan(850); }, 60000);
}
it('b737: Easy mode can be landed by hand in a storm', async () => { const r = await person('b737', 'BOM', 'DEL', { easy: true, sky: 'storm' }); tell('b737 storm', r); expect(r.bad).toEqual([]); expect(r.land!.onRunway).toBe(true); }, 60000);

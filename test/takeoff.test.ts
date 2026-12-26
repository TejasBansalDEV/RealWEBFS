import { describe, expect, it } from 'vitest';
import { SPECS } from '../src/planes/specs';
import { lineUp } from '../src/game/route';
import { departure } from '../src/game/route';
import { clamp } from '../src/geo';
import { loadWorld, parked } from './util';

// Full power, pull at the lift-off speed the hangar shows, then hold a gentle climb. In Easy the player just holds the key; in Real they mind the tail.
describe('Taking off by hand', () => {
  for (const s of SPECS) for (const assist of [true, false]) it(`${s.id} ${assist ? 'Easy' : 'Real'}`, async () => {
    const w = await loadWorld(), { ac } = await parked(s.id, 'DEL', 'BOM'), p = departure(w.byCode.get('DEL')!, w.byCode.get('BOM')!.site.u); ac.c.flap = s.takeoffFlap; ac.flap = s.takeoffFlap / (s.flaps.length - 1); lineUp(ac, p); ac.assist = assist; const c = ac.c; // as the game sets it up
    c.throttle = 1; c.parking = false; c.brake = 0; let off = 0, early = 0, most = 0, run = 0; const bad: string[] = [];
    for (let i = 0; i < 120 * 75; i++) {
      const up = ac.agl > 3, nose = up ? 0.14 : Math.min(0.14, ac.strike * 0.7);
      const want = !up && ac.ias < s.vr ? 0 : assist && !up ? 1 : clamp((nose - ac.pitch) * 4 - ac.omega.x * 2, -0.6, 0.6); c.pitch += clamp(want - c.pitch, -3 / 120, 3 / 120); c.roll = up ? clamp(-ac.bank * 2, -1, 1) : 0; c.yaw = 0;
      ac.step(1 / 120); if (ac.agl < 1.5) { off = ac.ias / s.vr; run += ac.speed / 120; } if (!up) most = Math.max(most, ac.pitch); if (!early && ac.ias < s.vr * 0.9 && ac.pitch > ac.restPitch() + 0.05) early = ac.ias / s.vr;
      for (const e of ac.events.splice(0)) if (['scrape', 'crash', 'collapse'].includes(e.type)) bad.push(e.type); if (ac.agl > 120) break;
    }
    console.log(`TO ${s.id.padEnd(9)} ${assist ? 'easy' : 'real'} off at ${off.toFixed(2)} vr after ${run.toFixed(0)} of ${p.len.toFixed(0)} m, height ${ac.agl.toFixed(0)}, nose up early ${early.toFixed(2)}, nose ${(most * 57.3).toFixed(1)} of ${(ac.strike * 57.3).toFixed(1)}, ${bad.join() || 'ok'}`);
    expect(bad).toEqual([]); expect(early).toBe(0); expect(ac.agl).toBeGreaterThan(110); expect(run).toBeLessThan(p.len * 0.8);
  });
});

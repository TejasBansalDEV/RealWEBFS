import { describe, expect, it } from 'vitest';
import { SPECS } from '../src/planes/specs';
import { finalDistance, onFinal } from '../src/game/route';
import { bestApproach } from '../src/sim/autopilot';
import { loadWorld, parked } from './util';

// "Practise the landing" puts you in the air: nothing may move the thrust lever, and the speed has to stay near landing speed.
describe('Starting on final approach', () => {
  for (const s of SPECS) for (const assist of [true, false]) it(`${s.id} ${assist ? 'Easy' : 'Real'}`, async () => {
    const w = await loadWorld(), { ac } = await parked(s.id, 'BOM', 'DEL'), to = w.byCode.get('BOM')!;
    ac.assist = assist; onFinal(ac, bestApproach(to, w.byCode.get('DEL')!.site.u), finalDistance(s)); const lever = ac.c.throttle, want = s.vapp * 1.12;
    let lo = 9, hi = 0, saved = false; for (let i = 0; i < 120 * 12; i++) { ac.step(1 / 120); if (i) { lo = Math.min(lo, ac.ias / want); hi = Math.max(hi, ac.ias / want); saved ||= ac.saving; } }
    console.log(`FINAL ${s.id.padEnd(9)} ${assist ? 'easy' : 'real'} speed ${lo.toFixed(2)} to ${hi.toFixed(2)} of target, saved ${saved}, sink ${(-ac.vs * 197).toFixed(0)} fpm`);
    expect(saved && assist).toBe(false); expect(ac.c.throttle).toBe(lever); expect(lo).toBeGreaterThan(0.8); expect(hi).toBeLessThan(1.2); expect(ac.vs * 197).toBeGreaterThan(-2000); expect(ac.crashed).toBe(false);
  });
});

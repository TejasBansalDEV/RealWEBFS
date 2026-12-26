import { describe, expect, it } from 'vitest';
import { SPECS } from '../src/planes/specs';
import { DT, parked } from './util';
import { clamp, offset } from '../src/geo';
import type { Aircraft } from '../src/sim/flight';

/** Puts an aircraft in level cruise near Delhi */
async function flying(id: string, assist: boolean, k = 1.5) { const { ac, hs, w } = await parked(id, 'DEL', 'BOM'); ac.assist = assist; ac.put(offset(ac.frame, -9000, 0), hs.height(offset(ac.frame, -9000, 0)) + 700, 3.1, ac.spec.vapp * k, 0, 0.05); ac.c.gear = false; ac.gear = ac.spec.retract ? 0 : 1; ac.c.parking = false; ac.c.throttle = 0.5; ac.n.fill(0.6); await w.want(ac.frame.u, 0.06); return ac; }
const run = (ac: Aircraft, s: number, f: (t: number) => void) => { for (let t = 0; t < s && !ac.crashed; t += DT) { f(t); ac.step(DT); } };

describe.each(SPECS.map(s => s.id))('%s', id => {
  it('Easy: hands off, it stays level and never stalls when pulled hard', async () => {
    const ac = await flying(id, true), a0 = ac.alt; run(ac, 20, () => { ac.c.throttle = clamp(0.5 + (ac.spec.vapp * 1.5 - ac.speed) * 0.05, 0, 1); }); expect(Math.abs(ac.alt - a0)).toBeLessThan(90); expect(Math.abs(ac.bank)).toBeLessThan(0.12);
    let st = false; ac.c.pitch = 1; ac.c.throttle = 0; run(ac, 12, () => { st ||= ac.stalled; }); expect(st).toBe(false); expect(ac.crashed).toBe(false);
  });
  it('Easy: banks left and right as asked', async () => { const ac = await flying(id, true); run(ac, 6, () => { ac.c.roll = ac.bank < 0.5 ? 1 : 0; }); expect(ac.bank).toBeGreaterThan(0.3); ac.c.roll = 0; const h = ac.heading; run(ac, 5, () => {}); expect(Math.sin(ac.heading - h)).toBeGreaterThan(0); });
  it('Real: a careful pilot can hold it level', async () => {
    const ac = await flying(id, false), a0 = ac.alt; let trim = 0; run(ac, 40, () => { const want = clamp((a0 - ac.alt) * 0.004 - ac.vs * 0.012, -0.12, 0.12), e = want - (ac.pitch - 0.05); trim = clamp(trim + e * DT * 0.35, -1, 1); ac.c.pitch = clamp(e * 2.2 - ac.omega.x * 1.6 + trim, -1, 1); ac.c.roll = clamp(-ac.bank * 1.4 + ac.omega.z * 0.5, -1, 1); ac.c.throttle = clamp(0.5 + (ac.spec.vapp * 1.5 - ac.speed) * 0.05, 0, 1); });
    expect(ac.crashed).toBe(false); expect(Math.abs(ac.alt - a0)).toBeLessThan(160); expect(Math.abs(ac.bank)).toBeLessThan(0.2);
  });
  it('Real: pulling up with no power ends in a stall', async () => { const ac = await flying(id, false); let st = false; run(ac, 45, () => { ac.c.throttle = 0; ac.c.pitch = 1; ac.c.roll = clamp(-ac.bank * 1.2, -1, 1); st ||= ac.stalled; }); expect(st).toBe(true); });
});
it('Hitting the ground nose first is a crash', async () => { const ac = await flying('b737', false); run(ac, 40, () => { ac.c.pitch = -1; ac.c.throttle = 1; }); expect(ac.crashed).toBe(true); });
it('Engines start from cold without upsetting anything', async () => { const { ac } = await parked('b737', 'DEL', 'BOM'); ac.n.fill(0); run(ac, 3, () => {}); expect(Number.isFinite(ac.alt)).toBe(true); expect(ac.speed).toBeLessThan(0.5); });

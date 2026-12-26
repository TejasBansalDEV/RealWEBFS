import { test } from 'vitest';
import { loadWorld, lineUp } from './util';
import { Heights } from '../src/world/height'; import { Aircraft } from '../src/sim/flight'; import { Autopilot, onApproach } from '../src/sim/autopilot'; import { specById } from '../src/planes/specs';
test('dbg', async () => {
  const w = await loadWorld(), hs = new Heights(w), [P, A, B, T0, T1, DT] = process.env.D!.split(':'), a = w.byCode.get(A)!, b = w.byCode.get(B)!;
  await w.want(a.site.u, .06); const ac = new Aircraft(specById(P), hs, a.site.u); lineUp(ac, a, b); const ap = new Autopilot(ac, u => hs.height(u)); ap.engage(b, a.site.u);
  for (let i = 0; i < +T1 * 120; i++) { if (i % 240 === 0) await w.want(ac.frame.u, .045); ap.update(1 / 120); ac.step(1 / 120);
    if (i >= +T0 * 120 && i % (+DT * 120) === 0) { const o = onApproach(ap.target!, ac.frame.u); console.log((i / 120).toFixed(0), ap.phase, 'V', ac.speed.toFixed(0), 'ias', ac.ias.toFixed(0), 'alt', ac.alt.toFixed(0), 'vs', ac.vs.toFixed(1), 'thr', ac.c.throttle.toFixed(2), 'T', (ac.thrust / 1000).toFixed(0), 'a', (ac.alpha * 57.3).toFixed(1), 'pit', (ac.pitch * 57.3).toFixed(1), 'bank', (ac.bank * 57.3).toFixed(0), 'de', ac.surf.pitch.toFixed(2), 'yaw', ac.surf.yaw.toFixed(2), 'flap', ac.c.flap, 'gear', ac.gear.toFixed(1), 'save', ac.saving, 'before', o.before.toFixed(0), 'off', o.off.toFixed(0), 'hdg', (ac.heading * 57.3).toFixed(0)); } }
}, 100000);

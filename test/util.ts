import { readFileSync } from 'node:fs';
import { WorldData } from '../src/world/data';
import { Heights } from '../src/world/height';
import { Aircraft } from '../src/sim/flight';
import { Autopilot, bestApproach, onApproach } from '../src/sim/autopilot';
import { specById } from '../src/planes/specs';
import { distance, offset, bearing } from '../src/geo';

let world: Promise<WorldData> | null = null;
export const loadWorld = () => world ??= (async () => { const w = new WorldData(); await w.open(new Uint8Array(readFileSync('public/data/world.bin'))); return w; })();

/** Lines an aircraft up for departure towards another airport */
export function lineUp(ac: Aircraft, from: ReturnType<WorldData['byCode']['get']> & object, to: { site: { u: any } }) {
  const out = bearing(from.site.u, to.site.u);
  const back = offset(from.site, -Math.sin(out) * 20000, -Math.cos(out) * 20000);
  const p = bestApproach(from, back);
  const u = offset(from.site, p.x + p.ux * 60, p.y + p.uy * 60);
  ac.put(u, from.elev + ac.settle(), p.course, 0, 0, ac.restPitch());
  return p;
}
export async function fly(plane: string, a: string, b: string, log = false, limit = 60) {
  const w = await loadWorld(), hs = new Heights(w), from = w.byCode.get(a)!, to = w.byCode.get(b)!;
  if (!from || !to) throw new Error(`no airport ${a} or ${b}`);
  await w.want(from.site.u, 0.06);
  const ac = new Aircraft(specById(plane), hs, from.site.u); lineUp(ac, from, to);
  const ap = new Autopilot(ac, u => hs.height(u)); const dt = 1 / 120;
  for (let i = 0; i < 120; i++) ac.step(dt);
  ap.engage(to, from.site.u);
  let t = 0, touch: any = null, phase = '', maxAlt = 0, maxV = 0, off = 0, past = 0, bounces = 0, minAgl = 1e9;
  const crashes: string[] = [];
  while (t < limit * 60) {
    if (Math.round(t * 120) % 240 === 0) await w.want(ac.frame.u, 0.045);
    ap.update(dt); ac.step(dt); t += dt;
    maxAlt = Math.max(maxAlt, ac.alt); maxV = Math.max(maxV, ac.speed);
    if (ap.phase === 'cruise') minAgl = Math.min(minAgl, ac.agl);
    if (log && phase !== ap.phase) { phase = ap.phase; console.log(plane, t.toFixed(0) + 's', phase, 'alt', ac.alt.toFixed(0), 'agl', ac.agl.toFixed(0), 'v', ac.speed.toFixed(0), 'ias', ac.ias.toFixed(0), 'togo', ap.remaining().toFixed(0)); }
    for (const e of ac.events.splice(0)) {
      if (e.type === 'touch') { if (!touch) { touch = e; const o = onApproach(ap.target!, ac.frame.u); off = o.off; past = -o.before; } else bounces++; }
      else if (e.type !== 'liftoff') crashes.push(e.type + ('why' in e ? ':' + e.why : ''));
    }
    if (ap.phase === 'stopped' || ac.crashed) break;
  }
  const o = onApproach(ap.target!, ac.frame.u);
  return { plane, route: `${a}-${b}`, min: +(t / 60).toFixed(1), touch: touch && { fpm: Math.round(touch.vs * 197), pitch: +(touch.pitch * 57.3).toFixed(1), bank: +(touch.bank * 57.3).toFixed(1), kt: Math.round(touch.speed / 0.5144) }, off: +off.toFixed(1), past: Math.round(past), endOff: +o.off.toFixed(1), leftOver: Math.round(ap.target!.len + o.before), bounces, maxAlt: Math.round(maxAlt), maxV: Math.round(maxV), minAgl: Math.round(minAgl), crashes, phase: ap.phase, dist: Math.round(distance(from.site.u, to.site.u) / 1000) };
}

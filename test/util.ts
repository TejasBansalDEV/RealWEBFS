import { readFileSync } from 'node:fs';
import { WorldData } from '../src/world/data';
import { Heights } from '../src/world/height';
import { Aircraft } from '../src/sim/flight';
import { Autopilot, onApproach } from '../src/sim/autopilot';
import { departure, finish, judge, lineUp, windAt, windFor, ROUGH, WIND, type Landing } from '../src/game/route';
import { specById } from '../src/planes/specs';

let world: Promise<WorldData> | null = null;
export const loadWorld = () => world ??= (async () => { const w = new WorldData(); await w.open(new Uint8Array(readFileSync('public/data/world.bin'))); return w; })();
export const DT = 1 / 120;

/** An aircraft sitting on the runway at one airport, facing another */
export async function parked(plane: string, a: string, b: string) {
  const w = await loadWorld(), hs = new Heights(w), from = w.byCode.get(a)!, to = w.byCode.get(b)!; if (!from || !to) throw new Error(`no airport ${a} or ${b}`);
  await w.want(from.site.u, 0.06); const ac = new Aircraft(specById(plane), hs, from.site.u); lineUp(ac, departure(from, to.site.u)); return { w, hs, from, to, ac };
}
/** Flies a whole trip on autopilot, exactly as the game does */
export async function fly(plane: string, a: string, b: string, o: { sky?: keyof typeof WIND; across?: number } = {}) {
  const { w, hs, from, to, ac } = await parked(plane, a, b), ap = new Autopilot(ac, u => hs.height(u)); for (let i = 0; i < 120; i++) ac.step(DT);
  ap.engage(to, from.site.u); let t = 0, land: Landing | null = null, top = 0, fast = 0; const bad: string[] = []; const sky = o.sky ?? 'clear', th = windFor(ap.target!, from) + (o.across ?? 0) * Math.PI / 180;
  while (t < 35 * 60) {
    if (Math.round(t * 120) % 240 === 0) await w.want(ac.frame.u, 0.045); const k = th - ac.frame.twist, V = windAt(WIND[sky], ac.agl); ac.wind.set(Math.sin(k) * V, 0, -Math.cos(k) * V); ac.turbulence = ROUGH[sky];
    ap.update(DT); ac.step(DT); t += DT; top = Math.max(top, ac.alt); fast = Math.max(fast, ac.speed);
    for (const e of ac.events.splice(0)) { if (e.type === 'touch') { if (land) land.bounces++; else land = judge(w, ac.frame.u, ac.track, ac.frame.twist, e); } else if (e.type !== 'liftoff') bad.push(e.type + ('why' in e ? ': ' + e.why : '')); }
    if (ap.phase === 'stopped' || ac.crashed) break;
  }
  const end = onApproach(ap.target!, ac.frame.u); return { min: t / 60, bad, land: land && finish(land), stopped: ap.phase === 'stopped', spare: ap.target!.len + end.before, top, fast };
}

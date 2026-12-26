import { expect, it } from 'vitest';
import { fly } from './util';
type Trip = [string, string, string, Parameters<typeof fly>[3]?];
/** Each trip must take off, land on the runway at the right airport and stop, with nothing broken */
export function trips(list: Trip[]) {
  for (const [p, a, b, o] of list) it(`${p} ${a} to ${b}${o ? ` in a ${o.sky}${o.across ? `, wind turned ${o.across} degrees` : ''}` : ''}`, async () => {
    const r = await fly(p, a, b, o); console.log(p, a, b, `${r.min.toFixed(1)} min`, r.land && `${r.land.fpm} fpm, ${r.land.off.toFixed(1)} m off, ${r.land.past} m past, score ${r.land.score}, spare ${r.spare.toFixed(0)}`, r.bad.join());
    expect(r.bad).toEqual([]); expect(r.stopped).toBe(true); expect(r.land!.onRunway).toBe(true); expect(r.land!.airport!.code).toBe(b); expect(r.land!.fpm).toBeLessThan(o ? 480 : 330); expect(r.spare).toBeGreaterThan(0);
  }, 60000);
}

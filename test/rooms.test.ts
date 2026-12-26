import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { distance, latOf, lonOf, offset, siteAt } from '../src/geo';
import { APRON, SIZES, fromHash, makeCode, pretty, readCode, tidy } from '../src/net/code';
import { Mate } from '../src/net/mate';
import { Room } from '../src/net/room';
import { cleanName, pack, unpack, type Pose, type Said } from '../src/net/state';
import type { Ear, Open } from '../src/net/link';

const pose = (o: Partial<Pose> = {}): Pose => ({ lat: 19.09, lon: 72.87, alt: 950.25, q: [0, 0, 0, 1], vel: [0, 0, -200], gear: 0, flap: 0.5, spoiler: 0, reverser: 0, droop: 0, burner: 0, n: 0.8, surf: [0.1, -0.2, 0], wheels: false, collapsed: false, load: 1.02, ...o });
const said = (o: Partial<Said> = {}): Said => ({ name: 'Asha', host: true, colour: 2, plane: 1, doing: 'flying', to: 40, at: 1000, pose: pose(), sky: { rev: 3, hour: 17.25, weather: 'cloudy', since: Date.now() }, ...o });

describe('invite codes', () => {
  it('hold the area and survive a round trip', () => { for (let i = 0; i < 4000; i++) { const a = { at: i % 2555, size: i % 4 }, c = makeCode(a); expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/); expect(readCode(c, 2555)).toEqual(a); } });
  it('are different every time', () => { const s = new Set<string>(); for (let i = 0; i < 500; i++) s.add(makeCode({ at: 7, size: 1 })); expect(s.size).toBeGreaterThan(495); });
  it('forgive how people type', () => { const c = makeCode({ at: 100, size: 2 }, 12345); for (const t of [c.toLowerCase(), pretty(c), ` ${c.slice(0, 4)} ${c.slice(4)} `, c.replace(/0/g, 'o').replace(/1/g, 'l')]) expect(tidy(t)).toBe(c); });
  it('catch every wrong letter and every swap of neighbours', () => {
    const abc = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let wrong = 0, missed = 0, swaps = 0, slipped = 0;
    for (let i = 0; i < 40; i++) { const c = makeCode({ at: i * 60, size: i % 4 }); for (let k = 0; k < 8; k++) for (const x of abc) if (x !== c[k]) { wrong++; if (readCode(c.slice(0, k) + x + c.slice(k + 1), 4096)) missed++; } for (let k = 0; k < 7; k++) if (c[k] !== c[k + 1]) { swaps++; if (readCode(c.slice(0, k) + c[k + 1] + c[k] + c.slice(k + 2), 4096)) slipped++; } }
    expect(wrong).toBeGreaterThan(9000); expect(missed).toBe(0); expect(swaps).toBeGreaterThan(200); expect(slipped).toBe(0);
  });
  it('refuse nonsense', () => { for (const t of ['', 'hello', '12345678901', '????????']) expect(readCode(t, 2555)).toBeNull(); expect(readCode(makeCode({ at: 3000, size: 0 }), 2555)).toBeNull(); });
  it('are found in links', () => { expect(fromHash('#room-7k2m9qxt')).toBe('7k2m9qxt'); expect(fromHash('#room-7K2M-9QXT')).toBe('7K2M-9QXT'); expect(fromHash('#other')).toBe(''); expect(fromHash('#room-<b>')).toBe(''); });
  it('leave room for an approach inside every area', () => { for (const s of SIZES) expect(s.wall - APRON).toBeGreaterThan(14000); });
});

describe('messages', () => {
  it('survive a round trip through JSON', () => { const a = said(), b = unpack(JSON.parse(JSON.stringify(pack(a))), 10, 2555)!; expect(b.name).toBe('Asha'); expect(b.sky).toEqual(a.sky); expect(b.pose.lat).toBeCloseTo(a.pose.lat, 6); expect(b.pose.vel).toEqual(a.pose.vel); expect(b.pose.flap).toBeCloseTo(0.5); expect({ ...b, pose: 0 }).toEqual({ ...a, pose: 0 }); expect(JSON.stringify(pack(a)).length).toBeLessThan(400); });
  it('are thrown away when any part is wrong', () => {
    const good = pack(said()); expect(unpack(good, 10, 2555)).not.toBeNull(); for (const bad of [null, 5, 'x', {}, [], [1], good.slice(1), [...good, 1], [2, ...good.slice(1)]]) expect(unpack(bad, 10, 2555)).toBeNull();
    for (let k = 2; k < good.length; k++) for (const x of [NaN, Infinity, 'a', null, {}, 1.5, undefined]) { const m = [...good]; m[k] = x as never; expect(unpack(m, 10, 2555)).toBeNull(); }
    const put = (k: number, x: number) => { const m = [...good]; m[k] = x; return unpack(m, 10, 2555); }; expect(put(4, 10)).toBeNull(); expect(put(3, 8)).toBeNull(); expect(put(6, 2555)).toBeNull(); expect(put(8, 91e6)).toBeNull(); expect(put(33, 4)).toBeNull(); expect(put(14, 0)).toBeNull(); expect(put(17, 1e12)!.pose.vel[2]).toBe(900);
  });
  it('have plain names only', () => { expect(cleanName('  Zoë  O’Neil ')).toBe('Zoë O’Neil'); expect(cleanName('<img src=x>')).toBe('img src x'); expect(cleanName('a\u202eb\u0000c')).toBe('a b c'); expect(cleanName('x'.repeat(99))).toHaveLength(16); expect(cleanName(7)).toBe(''); expect(cleanName('आशा')).toBe('आशा'); });
});

describe('another player', () => {
  /** Flies a circle, sends ten messages a second with uneven delays, and compares what is drawn with the truth */
  const chase = (speed: number, turn: number, late: () => number) => {
    let u = siteAt(28.5, 77.1).u, h = 0.4, t = 5000; const clock = 123456, mail: { at: number; s: Said }[] = []; let m: Mate | null = null, worst = 0, jump = 0, last: Mate['u'] | null = null, truth: { t: number; u: Mate['u'] }[] = [];
    for (let i = 0; i < 1800; i++) {
      const dt = 1 / 60; t += dt * 1000; h += turn * dt; u = offset(siteAt(latOf(u), lonOf(u)), Math.sin(h) * speed * dt, Math.cos(h) * speed * dt); truth.push({ t, u });
      if (i % 6 === 0) { const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -h); mail.push({ at: t + late(), s: unpack(pack(said({ at: t + clock, pose: pose({ lat: latOf(u), lon: lonOf(u), vel: [Math.sin(h) * speed, 0, -Math.cos(h) * speed], q: [q.x, q.y, q.z, q.w] }) })), 10, 2555)! }); }
      while (mail.length && mail[0].at <= t) { const x = mail.shift()!; if (m) m.take(x.s, t); else m = new Mate('a', x.s, t); } if (!m) continue; m.step(dt, t);
      if (i > 240) { worst = Math.max(worst, Math.min(...truth.slice(-40).map(p => distance(p.u, m!.u)))); if (last) jump = Math.max(jump, Math.abs(distance(last, m.u) - speed * dt)); } last = m.u;
    } return { worst, jump, m: m!, h };
  };
  it('is drawn on the path it really flew, smoothly', () => { let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647; const a = chase(230, 0.06, () => 40 + rnd() * 90); expect(a.worst).toBeLessThan(2.5); expect(a.jump).toBeLessThan(1.2); const b = chase(60, 0.25, () => 90 + rnd() * 60); expect(b.worst).toBeLessThan(2); expect(b.jump).toBeLessThan(0.5); });
  it('knows its heading and speed', () => { const a = chase(150, 0, () => 50); expect(a.m.speed).toBeCloseTo(150, 0); expect(a.m.heading).toBeCloseTo(0.4, 2); });
  it('stops guessing when messages stop, and goes grey', () => { const m = new Mate('a', said({ at: 0 }), 0), u0 = m.u; for (let t = 0; t < 20000; t += 50) m.step(0.05, t); expect(distance(u0, m.u)).toBeLessThan(260); expect(m.away(20000)).toBe(true); });
  it('jumps straight to a new flight', () => { const m = new Mate('a', said({ at: 0 }), 0); m.take(said({ at: 100, pose: pose({ lat: 28, lon: 77 }) }), 100); m.step(0.016, 100); expect(distance(m.u, siteAt(28, 77).u)).toBeLessThan(1); });
  it('stays put when paused', () => { const m = new Mate('a', said({ at: 0, doing: 'paused' }), 0), u = m.u; m.step(0.5, 900); expect(distance(u, m.u)).toBeLessThan(0.01); });
});

describe('a room', () => {
  /** Rooms joined by an imaginary wire */
  const wire = () => { const ears = new Map<string, Ear>(); let n = 0; const open: Open = async (_c, ear) => { const id = 'p' + n++; ears.set(id, ear); return { id, send: m => { for (const [k, e] of ears) if (k !== id) e.hear(id, JSON.parse(JSON.stringify(m))); }, leave: () => { ears.delete(id); for (const e of ears.values()) e.gone(id); } }; }; return { open, ears }; };
  const make = (host: boolean, name: string, hour = 12) => new Room('AAAA0000', { at: 1, size: 1 }, host, { hour, weather: 'clear' }, () => { const { host: _h, colour: _c, sky: _s, at: _a, ...rest } = said({ name }); return rest; }, 10, 2555);
  const g = globalThis as unknown as { window: unknown }; g.window ??= globalThis; const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
  it('brings everyone together, with their own colours and one sky', async () => {
    const w = wire(), a = make(true, 'Asha', 18), b = make(false, 'Ben', 7), c = make(false, 'Chen', 3); await a.open(w.open); await b.open(w.open); await c.open(w.open); await pause(450);
    for (const r of [a, b, c]) { expect(r.mates.size).toBe(2); expect(r.sky.hour).toBe(18); } expect(new Set([a.colour, b.colour, c.colour]).size).toBe(3); expect(a.mine).toBe(true); expect(b.mine).toBe(false);
    a.setSky({ hour: 21, weather: 'storm' }); await pause(200); expect(b.sky.weather).toBe('storm'); expect(c.sky.hour).toBe(21); const gone: string[] = []; b.onLeave = m => gone.push(m.name); a.leave(); expect(gone).toEqual(['Asha']); expect(b.mine).toBe(true); b.leave(); c.leave();
  });
  it('holds eight and no more', async () => { const w = wire(), a = make(true, 'Asha'); await a.open(w.open); for (let i = 0; i < 12; i++) w.ears.get('p0')!.hear('z' + i, pack(said({ name: 'N' + i }))); expect(a.mates.size).toBe(7); a.leave(); });
  it('ignores rubbish from strangers', async () => { const w = wire(), a = make(true, 'Asha'); await a.open(w.open); for (const x of [null, 'hi', [1, 2], { fly: 1 }, Array(35).fill(1e99)]) w.ears.get('p0')!.hear('x', x); expect(a.mates.size).toBe(0); a.leave(); });
});

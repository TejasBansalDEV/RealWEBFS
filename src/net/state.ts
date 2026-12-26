/**
 * What players tell each other, ten times a second: one short list of whole
 * numbers and a name. Everything that arrives is checked before use, because
 * anyone with the code can send anything.
 */
import { clamp } from '../geo';
import type { Weather } from '../world/light';

export const MATES = 7, COLOURS = [0xff6a3d, 0x3fb8ff, 0x38d27f, 0xf5c02e, 0xe35bd0, 0x9a7bff, 0xf2f5f7, 0x14c4b8];
const WEATHER: Weather[] = ['clear', 'cloudy', 'hazy', 'storm'];
export type Doing = 'hangar' | 'flying' | 'paused' | 'crashed';
const DOING: Doing[] = ['hangar', 'flying', 'paused', 'crashed'];

/** Where an aircraft is and how it looks. Angles and speeds are against true north, so everyone reads them the same way. */
export interface Pose {
  lat: number; lon: number; alt: number; q: [number, number, number, number]; vel: [number, number, number]; // east, up, south
  gear: number; flap: number; spoiler: number; reverser: number; droop: number; burner: number; n: number; surf: [number, number, number];
  wheels: boolean; collapsed: boolean; load: number;
}
/** Time and weather belong to the room. The highest rev wins; since is when the hour was set. */
export interface Sky { rev: number; hour: number; weather: Weather; since: number }
export interface Said { name: string; host: boolean; colour: number; plane: number; doing: Doing; to: number; at: number; pose: Pose; sky: Sky }
export type Wire = (number | string)[];

const VERSION = 1, i = Math.round;
export function pack(s: Said): Wire {
  const p = s.pose; return [VERSION, s.name, +s.host, s.colour, s.plane, DOING.indexOf(s.doing), s.to, i(s.at),
    i(p.lat * 1e6), i(p.lon * 1e6), i(p.alt * 100), ...p.q.map(v => i(v * 1e4)), ...p.vel.map(v => i(v * 100)),
    i(p.gear * 100), i(p.flap * 100), i(p.spoiler * 100), i(p.reverser * 100), i(p.droop * 100), i(p.burner * 100), i(p.n * 100), ...p.surf.map(v => i(v * 100)), +p.wheels, +p.collapsed, i(p.load * 100),
    s.sky.rev, i(s.sky.hour * 100), WEATHER.indexOf(s.sky.weather), i(s.sky.since)];
}
const LENGTH = 35;

/** Letters, marks, digits, spaces and plain punctuation only, 16 at most */
export function cleanName(s: unknown): string {
  if (typeof s !== 'string') return ''; return [...s.slice(0, 200).normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._'’-]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 16).join('').trim();
}
/** Reads a message; null when any part of it makes no sense */
export function unpack(m: unknown, planes: number, airports: number, now = Date.now()): Said | null {
  if (!Array.isArray(m) || m.length !== LENGTH || m[0] !== VERSION) return null; for (let k = 2; k < LENGTH; k++) if (!Number.isSafeInteger(m[k])) return null;
  const a = m as number[], part = (k: number, lo = 0, hi = 1) => clamp(a[k] / 100, lo, hi), [host, colour, plane, doing, to, at, lat, lon] = a.slice(2);
  if (colour < 0 || colour >= COLOURS.length || plane < 0 || plane >= planes || !DOING[doing] || to < 0 || to >= airports || Math.abs(lat) > 9e7 || Math.abs(lon) > 1.8e8 || !WEATHER[a[33]] || a[31] < 0 || a[31] > 1e9) return null;
  const q = a.slice(11, 15).map(v => v / 1e4), l = Math.hypot(...q); if (l < 0.9 || l > 1.1) return null;
  return {
    name: cleanName(m[1]) || 'Pilot', host: host === 1, colour, plane, doing: DOING[doing], to, at,
    pose: { lat: lat / 1e6, lon: lon / 1e6, alt: part(10, -500, 30000), q: q.map(v => v / l) as Pose['q'], vel: [part(15, -900, 900), part(16, -900, 900), part(17, -900, 900)], gear: part(18), flap: part(19), spoiler: part(20), reverser: part(21), droop: part(22), burner: part(23), n: part(24), surf: [part(25, -1, 1), part(26, -1, 1), part(27, -1, 1)], wheels: a[28] === 1, collapsed: a[29] === 1, load: part(30, -4, 12) },
    sky: { rev: a[31], hour: clamp(a[32] / 100, 0, 23.99), weather: WEATHER[a[33]], since: Math.abs(a[34] - now) < 864e5 ? a[34] : now },
  };
}

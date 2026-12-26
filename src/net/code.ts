/**
 * Invite codes. A code is the room: eight letters and digits that hold the
 * middle of the area, its size and a random part, so no server has to remember
 * anything. 40 bits: 12 airport, 2 size, 21 random, 5 to catch typing mistakes.
 */
import { SCALE } from '../geo';

const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', SPARE = 1 << 21;
/** wall: how far from the middle you can fly. Airports stop a little before it, to leave room for an approach. In game metres. */
export const SIZES = [{ name: 'City', wall: 450e3 / SCALE }, { name: 'Region', wall: 1000e3 / SCALE }, { name: 'Country', wall: 2200e3 / SCALE }, { name: 'World', wall: Infinity }];
export const APRON = 180e3 / SCALE;
/** at: the airport in the middle, by its place in the list */
export interface Area { at: number; size: number }

/** Doubles in the field of 32 elements, so each place in the code weighs differently: catches any one wrong letter and any two swapped */
const twice = (v: number) => (v << 1 ^ (v & 16 ? 37 : 0)) & 31;
const check = (n: bigint) => { let h = 0; for (let i = 30n; i >= 0n; i -= 5n) h = twice(h ^ Number(n >> i & 31n)); return BigInt(h ^ 21); };
/** Makes a new code; spare is the random part */
export function makeCode(a: Area, spare = crypto.getRandomValues(new Uint32Array(1))[0] % SPARE): string {
  const body = BigInt(a.at) << 23n | BigInt(a.size) << 21n | BigInt(spare), n = body << 5n | check(body); let s = '';
  for (let i = 35n; i >= 0n; i -= 5n) s += ABC[Number(n >> i & 31n)]; return s;
}
/** Forgives lower case, spaces, dashes and look-alike letters */
export const tidy = (s: string) => s.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V').replace(/[^0-9A-Z]/g, '').slice(0, 8);
/** The area a code stands for, or null when it was mistyped */
export function readCode(s: string, airports: number): Area | null {
  const t = tidy(s); if (t.length !== 8) return null; let n = 0n; for (const c of t) { const v = ABC.indexOf(c); if (v < 0) return null; n = n << 5n | BigInt(v); }
  const body = n >> 5n, at = Number(body >> 23n); if ((n & 31n) !== check(body) || at >= airports) return null; return { at, size: Number(body >> 21n & 3n) };
}
/** How a code is shown: two groups of four */
export const pretty = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
/** Finds a code in a link such as #room-7k2m9qxt */
export const fromHash = (h: string) => /^#?room-([0-9a-z-]{8,9})$/i.exec(h)?.[1] ?? '';

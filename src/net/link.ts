/**
 * Two ways for players to reach each other, behind one small interface.
 *
 * On an ordinary website the browsers connect straight to each other (WebRTC).
 * Trystero introduces them through public Nostr relays, which only ever see
 * scrambled text. Shown as a Claude artifact, where such connections are not
 * allowed, the page uses the live room that Claude gives it instead.
 */
import { MATES } from './state';

/** full: eight are in there. blocked: could not get online. closed: this page may not use rooms. lost: it ended while playing */
export type Why = 'full' | 'blocked' | 'closed' | 'lost';
export class NoRoom extends Error { constructor(public why: Why) { super(why); } }
export interface Link { id: string; send(m: unknown): void; leave(): void }
export interface Ear { hear(from: string, m: unknown): void; here(id: string): void; gone(id: string): void; online(on: boolean): void; /** Someone is there, but the two networks refuse to connect */ missed(): void; end(why: Why): void }
export type Open = (code: string, ear: Ear) => Promise<Link>;

interface HostPeer { peer: string; sameTab: boolean; kind: string; presence: Readonly<Record<string, unknown>> }
interface HostRoom { presence(p: Record<string, unknown>): Promise<void>; peers(): readonly HostPeer[]; onPeers(f: (c: { peers: readonly HostPeer[]; joined: readonly HostPeer[]; left: readonly HostPeer[]; updated: readonly HostPeer[] }) => void, err?: (e: { code: string }) => void): () => void; onConnection(f: (on: boolean) => void): () => void }
type Use = (name: string) => Promise<HostRoom | null>;
const claude = () => (globalThis as { claude?: { use?: Use } }).claude?.use;
/** True when the page is shown by Claude, where links with a code in them do not work */
export const hosted = () => typeof claude() === 'function';
const wait = (ms: number) => new Promise<null>(r => setTimeout(() => r(null), ms));

/** Everyone with the page open shares one live room, so the code travels with each message and tells who belongs together */
const viaClaude: Open = async (code, ear) => {
  const room = await Promise.race([claude()!('room'), wait(25000)]); if (!room) throw new NoRoom('closed');
  const here = new Set<string>(), ours = (p: HostPeer) => !p.sameTab && p.kind === 'viewer' && p.presence.code === code && !!p.presence.fly; let over = false, t = 0; const offs: (() => void)[] = [];
  const link: Link = { id: '', send: m => { room.presence({ code, fly: m }).catch(() => {}); }, leave: () => { over = true; clearTimeout(t); for (const f of offs) f(); room.presence({ code: null, fly: null }).catch(() => {}); } };
  const lost = (id: string) => { if (here.delete(id)) ear.gone(id); };
  await new Promise<void>((ok, no) => {
    offs.push(room.onPeers(c => { link.id = c.peers.find(p => p.sameTab)?.peer ?? link.id; for (const p of c.left) lost(p.peer); for (const p of [...c.joined, ...c.updated]) if (ours(p)) { here.add(p.peer); ear.hear(p.peer, p.presence.fly); } else lost(p.peer); if (link.id) ok(); }, () => { no(new NoRoom('closed')); if (!over) { over = true; ear.end('lost'); } }));
    offs.push(room.onConnection(on => { clearTimeout(t); if (on) ear.online(true); else t = window.setTimeout(() => ear.online(false), 2500); })); // short gaps are normal
    setTimeout(() => no(new NoRoom('blocked')), 15000);
  }).catch(e => { link.leave(); throw e; });
  await wait(1200); if (here.size > MATES) { link.leave(); throw new NoRoom('full'); } return link;
};

const direct: Open = async (code, ear) => {
  if (!('RTCPeerConnection' in globalThis)) throw new NoRoom('blocked');
  const { joinRoom, getRelaySockets } = await import('trystero'), own = document.documentElement.dataset.relays?.split(/\s+/).filter(Boolean);
  const room = joinRoom({ appId: 'realwebfs', password: code, identity: 'none', maxUsers: MATES + 1, ...(own?.length ? { relayConfig: { urls: own } } : {}) }, code), said = room.makeAction<never>('fly'); let over = false, met = false, t = 0;
  said.onMessage((m, { peerId }) => { met = true; ear.hear(peerId, m); }); room.onPeerJoin(({ peerId }) => { met = true; ear.here(peerId); }); room.onPeerLeave(({ peerId }) => ear.gone(peerId));
  const stop = () => { over = true; clearInterval(t); void room.leave(); }, up = () => met || Object.values(getRelaySockets()).some(s => s.readyState === 1);
  const link: Link = { id: (await room.getSelf()).peerId, send: m => { said.send(m as never).catch(() => {}); }, leave: stop };
  let refuse: ((e: NoRoom) => void) | null = null; const refused = new Promise<never>((_, no) => { refuse = no; }); refused.catch(() => {});
  room.onError(e => { if (over) return; if (e.code === 'peer-connect-failed') ear.missed(); if (e.code !== 'room-full') return; stop(); if (refuse) refuse(new NoRoom('full')); else ear.end('full'); });
  t = window.setInterval(() => { met = met && Object.keys(room.getPeers()).length > 0; ear.online(up()); }, 3000);
  const start = performance.now(); while (!up()) { if (performance.now() - start > 15000) { stop(); throw new NoRoom('blocked'); } await Promise.race([wait(150), refused]); }
  await Promise.race([wait(600), refused]); refuse = null; return link;
};
export const open: Open = (code, ear) => (hosted() ? viaClaude : direct)(code, ear);

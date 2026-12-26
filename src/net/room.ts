/** A room: who is in it, what they last said, and the time and weather they share. */
import type { Area } from './code';
import { type Link, type Open, type Why } from './link';
import { Mate } from './mate';
import { COLOURS, MATES, pack, unpack, type Said, type Sky } from './state';

export class Room {
  mates = new Map<string, Mate>(); colour = 0; online = true; sky: Sky;
  onJoin = (_: Mate) => {}; onLeave = (_: Mate) => {}; onSky = () => {}; onColour = () => {}; onChange = () => {}; onEnd = (_: Why) => {}; onMissed = () => {};
  private link: Link | null = null; private timer = 0; private sent = 0;
  constructor(public code: string, public area: Area, public host: boolean, sky: Omit<Sky, 'rev' | 'since'>, private me: () => Omit<Said, 'host' | 'colour' | 'sky' | 'at'>, private planes: number, private airports: number) {
    this.colour = host ? 0 : Math.floor(Math.random() * COLOURS.length); this.sky = { ...sky, rev: host ? 1 : 0, since: Date.now() };
  }
  async open(how: Open) {
    this.link = await how(this.code, { hear: (id, m) => this.hear(id, m), here: () => { this.sent = 0; }, gone: id => this.gone(id), online: on => { if (on !== this.online) { this.online = on; this.sent = 0; this.onChange(); } }, missed: () => this.onMissed(), end: why => { this.leave(); this.onEnd(why); } });
    this.timer = window.setInterval(() => this.pump(), 100); this.pump(); // a timer, not the drawing loop, so a hidden tab still says it is here
  }
  leave() { clearInterval(this.timer); const l = this.link; this.link = null; this.mates.clear(); l?.leave(); }
  /** Only the maker sets the time and weather, or anyone once the maker has gone */
  get mine() { return this.host || ![...this.mates.values()].some(m => m.said.host); }
  setSky(s: Omit<Sky, 'rev' | 'since'>) { this.sky = { ...s, rev: this.sky.rev + 1, since: Date.now() }; this.sent = 0; }
  get id() { return this.link?.id ?? ''; }
  /** Say it again right now */
  nudge() { this.sent = 0; }

  private said(): Said { return { ...this.me(), host: this.host, colour: this.colour, sky: this.sky, at: performance.now() }; }
  private pump() { const l = this.link, now = performance.now(); if (!l) return; const s = this.said(); if (now - this.sent < (s.doing === 'flying' ? 90 : 900)) return; this.sent = now; l.send(pack(s)); }
  private hear(id: string, m: unknown) {
    const s = unpack(m, this.planes, this.airports); if (!s) return; const now = performance.now(), old = this.mates.get(id);
    if (!old) { if (this.mates.size >= MATES) return; const x = new Mate(id, s, now); this.mates.set(id, x); this.sent = 0; this.colours(id, s); this.onJoin(x); this.onChange(); }
    else { const b = old.said, changed = b.doing !== s.doing || b.name !== s.name || b.colour !== s.colour || b.to !== s.to || b.plane !== s.plane || b.host !== s.host; old.take(s, now); if (changed) { this.colours(id, s); this.onChange(); } }
    if (s.sky.rev > this.sky.rev || s.sky.rev === this.sky.rev && !this.host && id < (this.link?.id ?? '') && (s.sky.hour !== this.sky.hour || s.sky.weather !== this.sky.weather)) { this.sky = s.sky; this.onSky(); }
  }
  /** Two players with one colour: the later name in the alphabet of ids picks another */
  private colours(id: string, s: Said) {
    if (s.colour !== this.colour || !(id < (this.link?.id ?? ''))) return; const used = new Set([...this.mates.values()].map(m => m.said.colour)); const c = COLOURS.findIndex((_, i) => !used.has(i)); if (c >= 0) { this.colour = c; this.sent = 0; this.onColour(); }
  }
  private gone(id: string) { const m = this.mates.get(id); if (!m) return; this.mates.delete(id); this.onLeave(m); this.onChange(); }
}

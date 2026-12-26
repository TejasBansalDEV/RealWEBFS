/** Everything you read and press to fly with friends. */
import { pretty, readCode, tidy, type Area } from '../net/code';
import { cleanName } from '../net/state';
import { $ } from './hud';
import { el } from './menu';

export interface Row { id: string; name: string; colour: number; what: string; you?: boolean; beside?: boolean }
export const css = (c: number) => '#' + c.toString(16).padStart(6, '0');
const dot = (c: number) => { const e = el('i', { className: 'dot' }); e.style.background = css(c); return e; };
const show = (...kids: (Node | string)[]) => { const s = $('room'); s.replaceChildren(...kids); s.hidden = false; s.scrollTop = 0; };
export const closeRoom = () => { $('room').hidden = true; };

/** Type a code, or start a room */
export function joinSheet(o: { name: string; code: string; /** It is a room made here */ own: boolean; airports: number; where(a: Area): string; direct: boolean; join(code: string, name: string): Promise<string>; make(name: string): void }) {
  const name = el('input', { type: 'text', value: o.name, maxLength: 16, autocomplete: 'off', spellcheck: false, id: 'rName' }), code = el('input', { type: 'text', value: o.code ? pretty(tidy(o.code)) : '', placeholder: '7K2M-9QXT', maxLength: 12, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, id: 'rCode' });
  const note = el('p', { className: 'note', role: 'status' }), go = el('button', { type: 'button', className: 'main' }, 'Join'), make = el('button', { type: 'button', className: o.code ? 'alt' : 'main' }, 'Make a room');
  const look = () => { const t = tidy(code.value), a = readCode(t, o.airports); note.classList.toggle('bad', t.length === 8 && !a); note.textContent = a ? o.where(a) : t.length === 8 ? 'That is not a room code. Check each letter with your friend.' : ''; go.disabled = !a; return a ? t : ''; };
  const run = async () => { const t = look(); if (!t) return; go.disabled = make.disabled = code.disabled = name.disabled = true; note.classList.remove('bad'); note.textContent = 'Looking for the room'; const why = await o.join(t, cleanName(name.value)); go.disabled = make.disabled = code.disabled = name.disabled = false; if (why) { note.classList.add('bad'); note.textContent = why; } };
  code.oninput = () => { if (tidy(code.value).length === 8 && document.activeElement === code) code.value = pretty(tidy(code.value)); look(); }; code.onkeydown = e => { if (e.key === 'Enter') void run(); }; go.onclick = () => void run(); make.onclick = () => o.make(cleanName(name.value));
  show(el('h2', {}, o.own ? 'Back to your room?' : o.code ? 'You are invited' : 'Fly with friends'), el('p', {}, o.own ? 'It opens again as soon as you join.' : o.code ? 'Pick a name, then join the room.' : 'Make a room around any airport and send its code to your friends, or type a code you were given. Up to eight can fly together.'),
    el('label', { className: 'field' }, 'Your name', name), el('div', { className: 'field' }, el('label', { htmlFor: 'rCode' }, 'Invite code'), el('div', { className: 'pair' }, code, go)), note,
    el('div', { className: 'row' }, ...(o.code ? [] : [make]), el('button', { type: 'button', className: 'alt', onclick: closeRoom }, 'Close')),
    ...(o.direct ? [el('p', { className: 'fine' }, 'Players connect straight to each other, so their devices can see each other’s internet address. Share the code only with people you trust.')] : []));
  look(); (o.code ? go : code).focus({ preventScroll: true });
}

/** The room you are in: code, pilots, leave */
export function roomSheet(o: { code: string; where: string; rows: Row[]; fresh: boolean; note: string; invite: string; beside(id: string): void; leave(): void }) {
  const copy = el('button', { type: 'button', className: 'main' }, 'Copy invite'), big = el('output', { className: 'code', title: 'Invite code' }, pretty(o.code));
  copy.onclick = () => { const said = (t: string) => { copy.textContent = t; setTimeout(() => { copy.textContent = 'Copy invite'; }, 1800); }; const pick = () => { const r = document.createRange(); r.selectNodeContents(big); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); said('Code selected'); }; if (!navigator.clipboard) pick(); else navigator.clipboard.writeText(o.invite).then(() => said('Copied'), pick); };
  const keep = document.activeElement?.closest('#room') ? (document.activeElement as HTMLElement).dataset.k : undefined; copy.dataset.k = 'copy'; const leave = el('button', { type: 'button', className: 'alt', onclick: o.leave }, 'Leave room'), done = el('button', { type: 'button', className: 'alt', onclick: closeRoom }, 'Done'); leave.dataset.k = 'leave'; done.dataset.k = 'done';
  show(el('h2', {}, o.fresh ? 'Your room is open' : 'Your room'), el('p', {}, o.where), big, ...(o.note ? [el('p', { className: 'note' }, o.note)] : []),
    el('ul', { className: 'pilots' }, ...o.rows.map(r => { const b = r.beside ? [el('button', { type: 'button', className: 'alt', onclick: () => o.beside(r.id) }, 'Fly beside')] : []; if (b[0]) b[0].dataset.k = r.id; return el('li', {}, dot(r.colour), el('b', {}, r.name + (r.you ? ' (you)' : '')), el('span', {}, r.what), ...b); })), el('div', { className: 'row' }, copy, done, leave));
  const back = keep && [...$('room').querySelectorAll<HTMLElement>('[data-k]')].find(b => b.dataset.k === keep); (back || copy).focus({ preventScroll: true });
}

/** The strip under Take off in the hangar */
export function strip(o: { code: string; rows: Row[]; ok: boolean } | null, open: () => void) {
  const b = $('with'); b.onclick = open; b.classList.toggle('in', !!o); if (!o) { b.replaceChildren('Fly with friends'); return; }
  b.replaceChildren(el('span', {}, 'Room ', el('b', {}, pretty(o.code))), el('span', { className: 'who' }, ...(o.ok ? o.rows.map(r => el('span', {}, dot(r.colour), r.you ? 'You' : r.name)) : ['Reconnecting'])));
}

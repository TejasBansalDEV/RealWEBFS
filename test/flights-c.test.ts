import { trips } from './trips';
// storm winds and rough air, for every aircraft; two of them with the wind turned far enough to blow from behind or hard across
const sky = 'storm' as const;
trips([['b737', 'DEL', 'JAI', { sky }], ['a320', 'BOM', 'GOI', { sky }], ['c172', 'BOM', 'PNQ', { sky }], ['dash8', 'DEL', 'IXC', { sky }], ['spitfire', 'LHR', 'CDG', { sky }], ['bizjet', 'SFO', 'LAX', { sky }], ['a380', 'BOM', 'GOI', { sky }], ['concorde', 'LHR', 'CDG', { sky }], ['f16', 'DEL', 'JAI', { sky }], ['b747', 'LHR', 'CDG', { sky }], ['b737', 'BOM', 'GOI', { sky, across: 60 }], ['dash8', 'DEL', 'JAI', { sky, across: 170 }]]);

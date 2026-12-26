import { trips } from './trips';
// valleys and short hops, where there is little room to line up
const sky = 'storm' as const;
trips([['a320', 'DEL', 'IXL'], ['dash8', 'DEL', 'IXL'], ['b737', 'DEL', 'SXR'], ['bizjet', 'ZRH', 'INN'], ['c172', 'ZRH', 'INN'], ['b737', 'DEL', 'KTM', { sky }], ['b737', 'DEL', 'IXL', { sky }], ['b737', 'IXL', 'DEL'], ['a320', 'KTM', 'CCU'], ['b737', 'SFO', 'LAX'], ['a320', 'GRU', 'GIG'], ['a380', 'SYD', 'MEL']]);

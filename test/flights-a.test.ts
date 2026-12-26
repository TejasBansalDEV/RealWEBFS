import { expect, it } from 'vitest'; import { fly } from './util'; import { trips } from './trips';
it('Delhi to Mumbai takes about ten minutes', async () => { const r = await fly('b737', 'DEL', 'BOM'); expect(r.min).toBeGreaterThan(7); expect(r.min).toBeLessThan(10.5); }, 60000);
trips([['a320', 'BLR', 'DEL'], ['b747', 'DEL', 'DXB'], ['a380', 'DXB', 'BOM'], ['concorde', 'DEL', 'BOM'], ['b737', 'DEL', 'IXL']]);

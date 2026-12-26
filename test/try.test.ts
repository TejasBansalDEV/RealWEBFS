import { test } from 'vitest';
import { fly } from './util';
test('try', async () => { for (const j of process.env.J!.split(',')) { const [p, a, b] = j.split(':'); console.log(JSON.stringify(await fly(p, a, b, !!process.env.LOG, 60))); } }, 200000);

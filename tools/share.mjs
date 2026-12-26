// Turns dist/ into dist-share/, where the map is text (JSON) for hosts that refuse to show binary files to visitors.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
rmSync('dist-share', { recursive: true, force: true }); cpSync('dist', 'dist-share', { recursive: true });
const map = readFileSync('dist/data/world.bin'), lines = [], step = 48000; // a multiple of 3, so every line decodes by itself
for (let i = 0; i < map.length; i += step) lines.push(map.subarray(i, i + step).toString('base64'));
writeFileSync('dist-share/data/world.json', JSON.stringify(lines, null, 0).replaceAll('","', '",\n"')); rmSync('dist-share/data/world.bin');
const page = readFileSync('dist-share/index.html', 'utf8'), tagged = page.replace('<html lang="en">', '<html lang="en" data-map="data/world.json">');
if (tagged === page) throw new Error('index.html has changed: could not point it at the text map'); writeFileSync('dist-share/index.html', tagged);

// Raster exports of the public CWS mark. The tiny cut uses whole-pixel stems.
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';

const svg = await readFile('../../packages/brand/favicon.svg', 'utf8');
const tiny = `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" width="16" height="16">
<path fill="#ff7700" d="M0 0H16V16H0Z"/>
<path fill="white" d="M2 10h3v1H3v3h2v1H2Z M6 10h1v4h1v-3h1v3h1v-4h1v5H6Z M12 10h3v1h-2v1h2v3h-3v-1h2v-1h-2Z"/>
</svg>`;
const frames = [];
for (const size of [16, 32, 48, 180, 192, 512]) {
  const png = await sharp(Buffer.from(size === 16 ? tiny : svg)).resize(size).png().toBuffer();
  if (size <= 48) frames.push({ size, png });
  if (size !== 48) await writeFile('public/' + (size === 180 ? 'apple-touch-icon' : 'favicon-' + size) + '.png', png);
}
const header = Buffer.alloc(6 + frames.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(frames.length, 4);
let position = header.length;
for (const [i, { size, png }] of frames.entries()) {
  const at = 6 + i * 16;
  header[at] = header[at + 1] = size;
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(png.length, at + 8);
  header.writeUInt32LE(position, at + 12);
  position += png.length;
}
await writeFile('public/favicon.ico', Buffer.concat([header, ...frames.map(f => f.png)]));
await writeFile('public/favicon.svg', svg);
// Keep all the white lettering in the central 80% safe circle.
await sharp(Buffer.from(svg)).resize(280).extend({ top: 116, bottom: 116, left: 116, right: 116,
  background: '#ff7700' }).png().toFile('public/maskable-512.png');
// The largest use of the cube is 32 CSS pixels. Share one high-density image.
await sharp('../../packages/brand/original/terran-one.png').resize(96).png().toFile('public/terran-one.png');

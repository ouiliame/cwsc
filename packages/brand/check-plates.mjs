import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const local = name => fileURLToPath(new URL(name, import.meta.url));
const rows = JSON.parse(await readFile(local('plates.json'), 'utf8'));
const sections = new Set();
const files = new Set();

for (const { section, kind, file, small, alt, caption } of rows) {
  assert(section && !sections.has(section), `Missing or repeated section: ${section}`);
  sections.add(section);
  assert(alt?.trim() && caption?.trim(), `Missing text for ${section}`);
  const spot = kind === 'spot';
  const home = section === 'home';
  const [largeSize, smallSize] = spot ? [480, 192] : home ? [2400, 960] : [1680, 720];
  let ratio;
  for (const [name, size] of [[file, largeSize], [small, smallSize]]) {
    assert(/^illustrations\/[\w-]+\.webp$/.test(name) && !files.has(name), name);
    files.add(name);
    const image = sharp(local(name));
    const { format, width, height, hasAlpha } = await image.metadata();
    assert.equal(format, 'webp', name);
    assert.equal(spot ? height : width, size, name);
    assert((await stat(local(name))).size <= (home ? 700_000 : 450_000), name);
    // Allow a pixel of rounding when scaling the same frame to two sizes.
    const cross = spot ? width : height;
    ratio ??= cross / size;
    assert(Math.abs(cross - size * ratio) <= 1, `Different framing in ${name}`);
    if (spot) {
      assert(hasAlpha, name);
      const alpha = await image.extractChannel('alpha').raw().toBuffer();
      const corners = [0, width - 1, alpha.length - width, alpha.length - 1];
      assert(corners.every(i => alpha[i] === 0), `Opaque corner in ${name}`);
      assert(alpha.some(value => value > 240), `Missing foreground in ${name}`);
    }
  }
}

for (const name of await readdir(local('illustrations/'))) {
  if (name.endsWith('.webp')) assert(files.has('illustrations/' + name), `Unlisted file: ${name}`);
}
for (const [name, w, h] of [['og.png', 1200, 630], ['github-social.png', 1280, 640]]) {
  const { format, width, height } = await sharp(local(name)).metadata();
  assert.deepEqual([format, width, height], ['png', w, h], name);
}
console.log(`Checked ${sections.size} catalog entries, ${files.size} WebPs and both social previews.`);

import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const brand = fileURLToPath(new URL('.', import.meta.url));
const reference = await sharp(join(brand, 'original/logo.png')).removeAlpha()
  .raw().toBuffer({ resolveWithObject: true });
const { width, height } = reference.info;
const svg = join(brand, 'logo.svg');
const scale = 16;
const native = await sharp(svg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const fine = await sharp(svg, { density: 72 * scale }).extractChannel('blue')
  .raw().toBuffer({ resolveWithObject: true });
if (native.info.width !== width || native.info.height !== height ||
    fine.info.width !== width * scale || fine.info.height !== height * scale) {
  throw new Error('The square and the reference need the same native dimensions.');
}

// The source PNG blends white with #ff7600 in linear light. Red is constant.
// Green carries the edge coverage, including near orange where blue clips to zero.
const linear = value => ((value / 255 + 0.055) / 1.055) ** 2.4;
const base = linear(reference.data[1]);
const overlay = Buffer.alloc(reference.data.length);
const difference = Buffer.alloc(reference.data.length);
let nativeMask = 0, fineMask = 0, rgbPixels = 0, absolute = 0, coverageError = 0;
for (let p = 0; p < width * height; p++) {
  const i = p * 3;
  const before = (linear(reference.data[i + 1]) - base) / (1 - base);
  // The SVG rasterizer blends directly in sRGB. Blue runs from 0 to 255.
  let covered = 0;
  const start = Math.floor(p / width) * scale * fine.info.width + (p % width) * scale;
  for (let y = 0; y < scale; y++) {
    const offset = start + y * fine.info.width;
    for (let x = 0; x < scale; x++) covered += fine.data[offset + x];
  }
  const after = covered / (255 * scale * scale);
  coverageError += Math.abs(before - after);
  if ((before >= 0.5) !== (after >= 0.5)) fineMask++;
  if ((before >= 0.5) !== (native.data[i + 2] >= 128)) nativeMask++;
  let delta = 0;
  for (let c = 0; c < 3; c++) delta += Math.abs(native.data[i + c] - reference.data[i + c]);
  if (delta) rgbPixels++;
  absolute += delta;
  overlay[i] = Math.round(255 * before);
  overlay[i + 1] = overlay[i + 2] = Math.round(255 * after);
  const gain = Math.round(32 * 255 * (before - after));
  difference[i] = Math.min(255, Math.max(0, gain));
  difference[i + 1] = difference[i + 2] = Math.min(255, Math.max(0, -gain));
}
console.log({
  librsvg: sharp.versions.rsvg, pixels: width * height, rgbPixels,
  meanAbsoluteChannelError: absolute / reference.data.length,
  nativeMask, scale, fineMask, coverageError,
});
if (process.argv[2]) {
  await mkdir(process.argv[2], { recursive: true });
  for (const [name, data] of [['overlay', overlay], ['delta-32x', difference]]) {
    await sharp(data, { raw: { width, height, channels: 3 } })
      .png().toFile(join(process.argv[2], name + '.png'));
  }
}

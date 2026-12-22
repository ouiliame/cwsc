import { existsSync, readFileSync, copyFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';

// The illustration catalogue is optional. Only explicitly listed WebPs from brand
// are copied, never working files, prompts or candidate sheets.
export function preparePlates(publicRoot) {
  const root = resolve('../../packages/brand');
  const catalog = resolve(root, 'plates.json');
  if (!existsSync(catalog)) return {};
  const data = JSON.parse(readFileSync(catalog, 'utf8'));
  const records = data.plates ?? data;
  const result = {};
  for (const [name, item] of Object.entries(records)) {
    if (!item?.file || item.kind === 'spot') continue;
    const key = String(item.section || name).toLowerCase().replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9/-]+$/.test(key) || result[key]) continue;
    const path = resolve(root, item.file.replace(/^brand\//, ''));
    if (!path.endsWith('.webp') || relative(root, path).startsWith('..') || !existsSync(path)) continue;
    const file = 'generated/plate-' + key.replaceAll('/', '-') + '.webp';
    copyFileSync(path, publicRoot + '/' + file);
    // Catalogue WebPs have a lossy VP8 frame. Read its dimensions for stable layout.
    const small = file.replace('.webp', '-small.webp');
    const preview = resolve(root, item.small);
    if (relative(root, preview).startsWith('..') || !preview.endsWith('.webp')) throw Error(item.small);
    copyFileSync(preview, publicRoot + '/' + small);
    const header = readFileSync(preview);
    if (header.toString('ascii', 12, 16) !== 'VP8 ') throw Error('Expected a VP8 preview: ' + small);
    const width = header.readUInt16LE(26) & 0x3fff;
    const height = header.readUInt16LE(28) & 0x3fff;
    result[key] = { file, small, width, height, alt: item.alt || '', caption: item.caption || '' };
  }
  return result;
}

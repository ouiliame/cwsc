import { existsSync, readFileSync, copyFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';

// The illustration catalogue is optional. Only explicitly listed WebPs from brand
// are copied, never working files, prompts or candidate sheets.
export function preparePlates() {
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
    copyFileSync(path, 'public/' + file);
    result[key] = { file, alt: item.alt || '', caption: item.caption || '' };
  }
  return result;
}

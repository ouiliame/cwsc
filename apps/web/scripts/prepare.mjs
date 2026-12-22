import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { preparePlates } from './plates.mjs';
import { resolve } from 'node:path';

const resolvePackage = createRequire(import.meta.url).resolve;

// Only public assets on this list can enter the static site.
const assets = {
  mark: ['logo.svg', 'mark.svg', 'original/logo.png'],
  favicon: ['favicon.svg', 'original/logo.png'],
  cosmwasm: ['original/cosmwasm-logo-official.svg'],
  source: ['original/cws_source.svg'],
  messages: ['diagrams/message-lifecycle.svg'],
  ...Object.fromEntries(['inception', 'problem', 'state', 'compiler', 'versions']
    .map(plate => [plate + 'Plate', ['illustrations/' + plate + '.webp']])),
  hero: ['illustrations/hero.webp', 'hero.webp'],
  error: ['illustrations/404.webp', '404.webp'],
  compiler: ['diagrams/compiler-pipeline.svg', 'diagrams/pipeline.svg'],
  social: ['og.png', 'social/og.png'],
};

export async function prepare() {
  mkdirSync('public/generated', { recursive: true });
  mkdirSync('src/generated', { recursive: true });
  const manifest = { bundle: 'generated/bundle.js' };
  copyFileSync(resolvePackage('cwsc/browser'), 'public/' + manifest.bundle);
  const plates = preparePlates();
  copyFileSync(resolvePackage('@fontsource-variable/figtree/LICENSE'), 'public/generated/figtree-license.txt');
  for (const [name, candidates] of Object.entries(assets)) {
    const file = candidates.map(x => resolve('../../packages/brand', x)).find(existsSync);
    if (!file) continue;
    const destination = 'generated/' + name + file.slice(file.lastIndexOf('.'));
    copyFileSync(file, 'public/' + destination);
    manifest[name] = destination;
  }
  const fonts = ['regular', 'bold', 'italic', 'bolditalic'].filter(
    style => existsSync('public/fonts/berkeleymono-' + style + '-webfont.woff2'),
  );
  const source = readFileSync('src/samples/Counter.cws', 'utf8').trim();
  // Remove stale artwork if its format changes.
  const active = new Set(Object.values(manifest));
  for (const filename of readdirSync('public/generated')) {
    if (!/^(?:bundle|favicon|mark)\.(?:js|png|svg)$/.test(filename)) continue;
    if (!active.has('generated/' + filename)) unlinkSync('public/generated/' + filename);
  }
  const examples = {};
  const { compile } = await import('cwsc/browser');
  const { files, diagnostics } = compile(source);
  const output = files['src/lib.rs'];
  if (!output) throw new Error('Counter failed to compile: ' + JSON.stringify(diagnostics));
  const fullRust = output.trimEnd();
  const rust = excerpts(fullRust);
  const directory = '../../contracts/examples/lang-features/src/';
  for (const file of readdirSync(directory).filter(name => name.endsWith('.cws'))) {
    // Keep extracts short, but always hand the playground a complete file.
    const contract = readFileSync(directory + file, 'utf8')
      .replace(/^ *\/\/.*$/gm, '').replace(/  +\/\/.*$/gm, '')
      .replace(/\n{3,}/g, '\n\n').trim();
    if (compile(contract).files['src/lib.rs']) examples[file.slice(0, -4)] = contract;
  }
  writeFileSync('src/generated/examples.json', JSON.stringify(examples));
  writeFileSync('src/generated/site.json', JSON.stringify({ manifest, fonts, source, rust, fullRust, plates }));
}

// Keep complete Rust items. Derive line numbers before removing common indentation.
function excerpts(output) {
  const lines = output.split('\n');
  return ['const COUNT:', 'fn instantiate_impl(', 'fn exec_increment_impl(', 'fn query_count_impl('].map(item => {
    const start = lines.findIndex(line => line.trimStart().startsWith('pub ' + item));
    if (start < 0) throw new Error('Missing generated Counter item: ' + item);
    const pad = lines[start].match(/^\s*/)[0];
    const end = item.startsWith('const') ? start :
      lines.findIndex((line, i) => i > start && line === pad + '}');
    if (end < 0) throw new Error('Incomplete generated Counter item: ' + item);
    const code = lines.slice(start, end + 1).map(line => line.slice(pad.length)).join('\n');
    return { code, line: start + 1 };
  });
}

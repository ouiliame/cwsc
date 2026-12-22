import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
  // The static site must build from public assets alone. Do not copy any
  // local font directory, even if it exists in a developer checkout.
  const root = '.cache/site-public';
  mkdirSync(root + '/generated', { recursive: true });
  for (const name of readdirSync('public')) {
    if (/^(?:favicon(?:-\d+)?\.(?:svg|ico|png)|maskable-512\.png|apple-touch-icon\.png|terran-one\.png|site\.webmanifest)$/.test(name)) {
      copyFileSync('public/' + name, root + '/' + name);
    }
  }
  // The site is licensed to serve Berkeley Mono. The files stay out of Git, and
  // a build without them falls back to a system font.
  if (existsSync('public/fonts')) {
    mkdirSync(root + '/fonts', { recursive: true });
    for (const name of readdirSync('public/fonts')) {
      if (/^berkeleymono-(?:regular|bold|italic|bolditalic)-webfont\.woff2$/.test(name)) {
        copyFileSync('public/fonts/' + name, root + '/fonts/' + name);
      }
    }
  }
  mkdirSync('src/generated', { recursive: true });
  execFileSync('bun', ['src/components/fiddle/build.mjs']);
  // Preview reuses an existing build. Replaying every scenario for each test
  // server would measure build time as part of browser startup.
  const preview = process.argv.includes('--test') || process.env.NODE_TEST_CONTEXT;
  if (!preview || !existsSync('src/generated/plots.json') || !existsSync('src/generated/port-traces.json')) {
    execFileSync('bun', ['src/components/ports/build.mjs', '--record'], { stdio: 'inherit' });
    execFileSync('bun', ['scripts/record.ts'], { stdio: 'inherit' });
  }
  writeFileSync('src/generated/academy.json',
    execFileSync('bun', ['src/components/academy/starters.mjs'], { maxBuffer: 5_000_000 }));
  const manifest = { bundle: 'generated/bundle.js', cube: 'terran-one.png' };
  copyFileSync(resolvePackage('cwsc/browser'), root + '/' + manifest.bundle);
  const plates = preparePlates(root);
  copyFileSync(resolvePackage('@fontsource-variable/figtree/LICENSE'), root + '/generated/figtree-license.txt');
  for (const [name, candidates] of Object.entries(assets)) {
    const file = candidates.map(x => resolve('../../packages/brand', x)).find(existsSync);
    if (!file) continue;
    const destination = 'generated/' + name + file.slice(file.lastIndexOf('.'));
    copyFileSync(file, root + '/' + destination);
    manifest[name] = destination;
  }
  const source = readFileSync('src/samples/Counter.cws', 'utf8').trim();
  // Remove stale artwork if its format changes.
  const active = new Set(Object.values(manifest));
  for (const filename of readdirSync(root + '/generated')) {
    if (!/^(?:bundle|cube|favicon|mark)\.(?:js|png|svg)$/.test(filename)) continue;
    if (!active.has('generated/' + filename)) unlinkSync(root + '/generated/' + filename);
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
  writeFileSync('src/generated/site.json', JSON.stringify({ manifest, source, rust, fullRust, plates, initial: { files, diagnostics } }));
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

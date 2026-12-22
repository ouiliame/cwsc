// node apps/web/scripts/check-samples.mjs [learn examples ...]
// A sample is a standalone .cws file or a project with cwsproject.json.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../', import.meta.url));
const repo = resolve(site, '../..');
const samples = join(site, 'samples');
const filters = process.argv.slice(2).map(name => name.replace(/^(?:apps\/web\/)?samples\//, '').replace(/\/$/, ''));
const cache = join(site, '.cache');
mkdirSync(cache, { recursive: true });
const scratch = mkdtempSync(join(cache, 'samples-'));
const env = { ...process.env, CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR || join(repo, '.cache/target') };
const inputs = [];

function collect(directory = '', project = false) {
  const entries = readdirSync(join(samples, directory), { withFileTypes: true });
  if (entries.some(entry => entry.name === 'cwsproject.json')) {
    inputs.push(directory);
    project = true;
  }
  for (const entry of entries) {
    if (['build', 'target', 'node_modules', '.cache'].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) collect(path, project);
    else if (entry.name.endsWith('.cws') || entry.name === 'cwsproject.json') {
      const dest = join(scratch, path);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(join(samples, path), dest);
      if (!project) inputs.push(path);
    }
  }
}

try {
  collect();
  const matches = (path, name) => path === name || path.startsWith(name + '/');
  for (const name of filters) {
    if (!inputs.some(path => matches(path, name))) throw Error('No sample for ' + name);
  }
  const selected = inputs.sort().filter(path =>
    !filters.length || filters.some(name => matches(path, name)));
  if (!selected.length) throw Error('No matching CWScript samples');
  let checked = 0;
  for (const input of selected) {
    if (!input.endsWith('.cws')) {
      // Cargo accepts todo!(). A documentation sample must compile without
      // the partial translations permitted for some historical projects.
      const config = JSON.parse(readFileSync(join(scratch, input, 'cwsproject.json'), 'utf8'));
      if (config.cwsc?.allowPlaceholders?.length) throw Error('Partial output enabled for ' + input);
    }
    const output = execFileSync('bun', ['packages/compiler/src/cli.ts', 'build', relative(repo, join(scratch, input))],
      { cwd: repo, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    // Only trust paths printed in this run. Two samples may define the same contract.
    const manifests = output.trim().split(/\r?\n/);
    if (!manifests.every(path => basename(path) === 'Cargo.toml')) throw Error('No manifest for ' + input);
    for (const manifest of manifests) {
      execFileSync('cargo', ['check', '--quiet', '--manifest-path', manifest],
        { cwd: repo, env, stdio: 'inherit' });
      checked++;
    }
    console.log('ok', input);
  }
  console.log(checked, 'generated crates passed cargo check');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

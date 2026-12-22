// Only a successful transaction suite can
// refresh the release snapshot consumed by the browser and static site.
import {
  existsSync,
  unlinkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse as toml } from '@iarna/toml';
import { pack } from '../compiler/src/cli/packages';
import { compileFile, parse } from '../compiler/src/compiler';
import { SourceFile } from '../compiler/src/ast';
import { compose } from '../compiler/src/semantics/composition';
import { inspect } from '../engine';
import { encode, registryFiles, type Release } from './format';
import { packageLinker } from './link';
import { digest } from './store';
import { indexSchema, solve } from './resolve';

const library = resolve(import.meta.dir, '../../contracts/lib');
const registry = join(library, '.cache/registry');
const project = join(library, '.cache/consumer');
const catalog = join(import.meta.dir, 'catalog.json');
const archives = readdirSync(library, { withFileTypes: true })
  .filter(
    (d) => d.isDirectory() && !['.cache', 'tests', 'target'].includes(d.name)
  )
  .map((d) => pack(join(library, d.name)))
  .sort((a, b) => (a.name < b.name ? -1 : 1));
const releases: Release[] = archives.map((archive) => ({
  archive,
  sha256: digest(encode(archive)),
  api: [],
  tests: [],
  studio: '',
}));
const files = registryFiles(releases);
const entries = indexSchema.parse(JSON.parse(files.get('index.json')!));
const roots = Object.fromEntries(archives.map((a) => [a.name, a.version]));
solve(roots, entries);

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
function run(args: string[], cwd: string) {
  const result = Bun.spawnSync(args, {
    cwd,
    stderr: 'inherit',
    env: {
      ...process.env,
      CWSC_REGISTRY: registry,
      CWSC_CACHE: join(library, '.cache/cache'),
      CARGO_TARGET_DIR:
        process.env.CARGO_TARGET_DIR || resolve(import.meta.dir, '../../.cache/target'),
    },
  });
  const output = result.stdout.toString();
  console.log(output.trim());
  if (result.exitCode) throw new Error('Command failed: ' + args.join(' '));
  return output;
}

for (const [path, text] of files) write(join(registry, path), text);
write(
  join(project, 'cwsproject.json'),
  encode({ name: 'examples', version: '0.1.0', dependencies: roots })
);
for (const release of releases) {
  const { name, dependencies, files } = release.archive;
  const unit = parse(files['src/lib.cws'], name);
  const lookup = (key: string) => archives.find((a) => a.name === key);
  const sources = new Map([[name, unit]]);
  packageLinker(lookup, sources)(unit, dependencies);
  const fail = (msg: string): never => {
    throw new Error(name + ': ' + msg);
  };
  const contract = compose(unit, unit.imports, fail).contract;
  if (!contract || unit.diagnostics.length)
    throw new Error(name + ': ' + JSON.stringify(unit.diagnostics));
  const owners = new Map(
    [...sources.values()].map((source) => [source.ast, source.sourceText.text])
  );
  for (const s of contract.body.stmts.toArray()) {
    if (
      s.$kind !== 'InstantiateDefn' &&
      s.$kind !== 'ExecDefn' &&
      s.$kind !== 'QueryDefn' &&
      s.$kind !== 'FnDefn'
    )
      continue;
    const ctx = s.nearestNodeCtx;
    const owner = s.nearestAncestorOfType(SourceFile);
    const source = owner && owners.get(owner);
    if (!source) throw new Error('Missing handler source');
    // The parser counts Unicode code points, while JS slices UTF-16 units.
    const signature = Array.from(source).slice(
      ctx.start.startIndex,
      s.body.nearestNodeCtx.start.startIndex
    );
    release.api.push(signature.join('').trim());
  }
  const example = files['example.cws'];
  write(join(project, 'src', name + '.cws'), example);
  const consumer = parse(example, 'example.cws');
  packageLinker(lookup)(consumer, { [name]: release.archive.version });
  const generated = compileFile(consumer);
  if (generated.diagnostics.length) fail(JSON.stringify(generated.diagnostics));

  // The simulation engine receives one file. Inline complete declarations
  // in dependency order, then verify the output is identical to real imports.
  const seen = new Set<string>();
  function inline(key: string): string {
    if (seen.has(key)) return '';
    seen.add(key);
    const dep = lookup(key)!;
    return (
      Object.keys(dep.dependencies).map(inline).join('') +
      dep.files['src/lib.cws'].replace(/^import .*;\s*/gm, '') +
      '\n'
    );
  }
  release.studio = inline(name) + example.replace(/^import .*;\s*/gm, '');
  inspect(release.studio);
  const single = compileFile(parse(release.studio, 'studio.cws'));
  if (encode(single.files) !== encode(generated.files))
    fail('Studio source differs from imported contract');
}
const cli = [process.execPath, resolve(import.meta.dir, '../compiler/src/cli.ts')];
// Use a fresh lock for each candidate set. Reusing yesterday's pins here
// would let the previous archive pass tests on behalf of a changed package.
if (existsSync(join(project, 'cws.lock')))
  unlinkSync(join(project, 'cws.lock'));
run([...cli, 'install'], project);
const generated = run([...cli, 'build'], project)
  .trim()
  .split('\n')
  .map((p) => resolve(project, p));
const manifest = toml(readFileSync(join(library, 'Cargo.toml'), 'utf8'));
const expected = Object.values(
  manifest['dev-dependencies'] as Record<string, string | { path: string }>
).flatMap((dep) =>
  typeof dep === 'string' ? [] : [resolve(library, dep.path, 'Cargo.toml')]
);
if (
  expected.length !== releases.length ||
  generated.length !== releases.length ||
  !expected.every((file) => generated.includes(file))
) {
  throw new Error(
    'Cargo.toml must reference exactly the crates emitted by this run'
  );
}
const refresh = process.argv.includes('--write');
const output = run(
  [
    'cargo',
    'test',
    ...(refresh ? [] : ['--locked']),
    '--test',
    'packages',
    '--',
    '--test-threads=1',
  ],
  library
);
for (const release of releases) {
  const prefix = release.archive.name.replaceAll('-', '_') + '::';
  release.tests = [...output.matchAll(/^test (\S+) \.\.\. ok$/gm)]
    .map((m) => m[1])
    .filter((test) => test.startsWith(prefix))
    .map((test) => test.slice(prefix.length));
  if (!release.tests.length)
    throw new Error('No passing test for ' + release.archive.name);
}
// Retain the exact bytes behind older lockfiles. A changed archive requires
// a new version even when only the README changed.
const previous: Release[] = existsSync(catalog)
  ? JSON.parse(readFileSync(catalog, 'utf8'))
  : [];
for (const old of previous) {
  const current = releases.find((r) => r.archive.name === old.archive.name);
  if (!current) throw new Error('Missing package ' + old.archive.name);
  if (current.archive.version === old.archive.version) {
    if (current.sha256 !== old.sha256)
      throw new Error('Bump the version of ' + old.archive.name);
  } else {
    if (Bun.semver.order(current.archive.version, old.archive.version) <= 0)
      throw new Error('Expected a newer version of ' + old.archive.name);
    releases.push(old);
  }
}
if (refresh) write(catalog, encode(releases));
else if (readFileSync(catalog, 'utf8') !== encode(releases))
  throw new Error(
    'Stale release snapshot. Review the changes and run with --write.'
  );

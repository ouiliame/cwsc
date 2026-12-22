import { afterEach, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compile } from '../compiler/src/browser';
import { pack } from '../compiler/src/cli/packages';
import {
  activeReleases,
  archivePath,
  encode,
  registryFiles,
  type Archive,
  type Entry,
  type Release,
} from './format';
import { rangeSchema, solve } from './resolve';
import { digest } from './store';
import catalog from './catalog.json';

const releases = activeReleases(catalog as Release[]);
const cli = resolve(import.meta.dir, '../compiler/dist/cwsc.js');
const clean: string[] = [];
afterEach(() => {
  for (const dir of clean.splice(0))
    rmSync(dir, { force: true, recursive: true });
});
function write(path: string, data: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}
const read = (path: string) => readFileSync(path, 'utf8');
function fixture() {
  mkdirSync('.cache', { recursive: true });
  const root = mkdtempSync(resolve('.cache/package-'));
  clean.push(root);
  const registry = join(root, 'registry');
  const cache = join(root, 'cache');
  const project = join(root, 'project');
  const manifest = join(project, 'cwsproject.json');
  const lock = join(project, 'cws.lock');
  const source = join(project, 'src/demo.cws');
  write(
    manifest,
    encode({ name: 'paper', version: '1.0.0', authors: ['test'] })
  );
  function publish(records = releases) {
    for (const [path, data] of registryFiles(records))
      write(join(registry, path), data);
  }
  publish();
  const run = (...args: string[]) => {
    const r = Bun.spawnSync([process.execPath, cli, ...args], {
      cwd: project,
      env: { ...process.env, CWSC_REGISTRY: registry, CWSC_CACHE: cache },
    });
    return {
      code: r.exitCode,
      out: r.stdout.toString(),
      err: r.stderr.toString(),
    };
  };
  function ok(...args: string[]) {
    const result = run(...args);
    expect(result.code, result.err).toBe(0);
    return result.out;
  }
  function reject(message: RegExp, ...args: string[]) {
    const result = run(...args);
    expect(result.code, result.out).toBe(1);
    expect(result.err).toMatch(message);
  }
  return {
    registry,
    project,
    root,
    cache,
    lock,
    source,
    manifest,
    publish,
    ok,
    reject,
  };
}

const ownership = releases.find((r) => r.archive.name === 'ownership')!;
const entry = (name: string, version: string, dependencies = {}): Entry => ({
  name,
  version,
  description: name,
  sha256: 'a'.repeat(64),
  dependencies,
});

test('resolution backtracks, honors zero-major bounds and rejects cycles', () => {
  const index = [
    entry('one', '1.1.0', { lib: '^2' }),
    entry('one', '1.0.0', { lib: '^1' }),
    entry('two', '1.0.0', { lib: '~1.3.0' }),
    entry('lib', '2.0.0'),
    entry('lib', '1.3.1'),
    entry('lib', '1.4.0'),
    entry('lib', '1.3.2-beta.1'),
  ];
  const result = solve({ one: '*', two: '1.x' }, index);
  expect(result.map((r) => r.version)).toEqual(['1.3.1', '1.0.0', '1.0.0']);
  expect(() => solve({ one: '1.1.0', two: '*' }, index)).toThrow(
    /Cannot resolve lib/
  );
  expect(() =>
    solve({ a: '*' }, [
      entry('a', '1.0.0', { b: '*' }),
      entry('b', '1.0.0', { a: '*' }),
    ])
  ).toThrow(/cycle/);
  for (const bad of ['foo', '^', '../x', '1..2', '01.0.0', '* ||', ''])
    expect(rangeSchema.safeParse(bad).success).toBeFalse();
  expect(
    solve({ a: '^0.1.0' }, [entry('a', '0.2.0'), entry('a', '0.1.1')])[0]
      .version
  ).toBe('0.1.1');
});

test('every bundled import compiles identically in the browser and installed CLI', async () => {
  const { ok, project, manifest } = fixture();
  const worker: typeof import('../compiler/src/browser') = await import(
    resolve(import.meta.dir, '../compiler/dist/browser/cwsc.js')
  );
  const dependencies = Object.fromEntries(
    releases.map(({ archive: a }) => [a.name, a.version])
  );
  write(manifest, encode({ name: 'consumer', version: '0.1.0', dependencies }));
  for (const { archive: a } of releases) {
    expect(pack(resolve(import.meta.dir, '../../contracts/lib', a.name))).toEqual(a);
    write(join(project, 'src', a.name + '.cws'), a.files['example.cws']);
  }
  ok('install');
  const paths = ok('build').trim().split('\n');
  expect(paths).toHaveLength(releases.length);
  releases.forEach(({ archive: a, studio }, i) => {
    const compiled = worker.compile(a.files['example.cws']);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.files).toEqual(compile(studio).files);
    for (const [file, text] of Object.entries(compiled.files))
      expect(read(join(project, dirname(paths[i]), file))).toBe(text);
  });
  expect(
    worker.compile('import { Gone } from "ownership"; contract Bad {}')
      .diagnostics[0].message
  ).toContain('Gone');
}, 30000);

test('commands preserve ranges, lock content and restore missing archives without the registry', () => {
  const { ok, reject, manifest, source, project, registry, publish, lock } =
    fixture();
  expect(ok('search', 'owner')).toContain('ownership@' + ownership.archive.version);
  ok('add', 'pausable');
  const original = read(lock);
  const pausable = releases.find((r) => r.archive.name === 'pausable')!;
  expect(JSON.parse(read(manifest))).toMatchObject({
    authors: ['test'],
    dependencies: { pausable: '^' + pausable.archive.version },
  });
  expect(JSON.parse(original).packages).toHaveLength(2);
  write(
    source,
    'import { Pausable as Halt } from "pausable"; contract Demo extends Halt {}'
  );
  ok('check', 'src/demo.cws');
  write(
    source,
    'import { Ownership } from "ownership"; contract Demo extends Ownership {}'
  );
  reject(/cwsc add ownership/, 'check');
  const changed = { ...ownership.archive, version: '0.1.2' };
  publish([
    ...releases,
    { ...ownership, archive: changed, sha256: digest(encode(changed)) },
  ]);
  ok('install');
  expect(read(lock)).toBe(original);
  expect(ok('update')).toContain('ownership@0.1.2');
  const updated = read(lock);
  renameSync(registry, registry + '-offline');
  renameSync(join(project, 'packages'), join(project, 'previous'));
  ok('install', '--offline');
  expect(ok('search', '--offline', 'owner')).toContain('ownership@0.1.2');
  expect(read(lock)).toBe(updated);
  ok('remove', 'pausable', '--offline');
  expect(JSON.parse(read(lock)).packages).toEqual([]);
  reject(/not a direct dependency/, 'remove', 'pausable');
}, 30000);

test('bad digests fail at download, install and compile time without rewriting the manifest', () => {
  const { ok, reject, registry, project, lock, manifest, publish, source } =
    fixture();
  const original = read(manifest);
  write(join(registry, archivePath(ownership.archive)), 'changed');
  reject(/hash mismatch/, 'add', 'ownership');
  expect(read(manifest)).toBe(original);
  expect(existsSync(lock)).toBeFalse();
  publish();
  ok('add', 'ownership');
  write(source, ownership.archive.files['example.cws']);
  const file = join(project, 'packages/.cwsc', ownership.sha256 + '.json');
  write(file, read(file) + ' ');
  reject(/hash mismatch/, 'install');
  reject(/hash mismatch/, 'build');
  expect(existsSync(join(project, 'build'))).toBeFalse();
  publish([{ ...ownership, sha256: 'b'.repeat(64) }]);
  reject(/hash mismatch/, 'update');
}, 15000);

test('archive paths, unsafe package directories and symlinks are rejected', () => {
  const { ok, reject, root, project, manifest, publish } = fixture();
  const archive: Archive = structuredClone(ownership.archive);
  Object.assign(archive.files, { '../../escape': 'bad' });
  publish([{ ...ownership, archive, sha256: digest(encode(archive)) }]);
  reject(/Unrecognized key/, 'add', 'ownership');
  const unsafe = structuredClone(ownership.archive);
  unsafe.files['src/lib.cws'] =
    'import { X } from "../../escape.cws";\n' + unsafe.files['src/lib.cws'];
  publish([{ ...ownership, archive: unsafe, sha256: digest(encode(unsafe)) }]);
  reject(/Unsafe or undeclared/, 'add', 'ownership');
  reject(/Invalid package name/, 'add', '../escape');
  reject(/Invalid semver range/, 'add', 'ownership@oops');
  expect(existsSync(join(root, 'escape'))).toBeFalse();
  publish();
  const config = JSON.parse(read(manifest));
  write(manifest, encode({ ...config, packagesDir: '../outside' }));
  reject(/Unsafe package path/, 'add', 'ownership');
  expect(existsSync(join(root, 'outside'))).toBeFalse();
  symlinkSync(root, join(project, 'vendor'));
  write(manifest, encode({ ...config, packagesDir: 'vendor' }));
  reject(/Unsafe package directory/, 'add', 'ownership');
  write(manifest, encode({ ...config, packagesDir: 'deps' }));
  ok('add', 'ownership');
  expect(
    existsSync(join(project, 'deps/.cwsc', ownership.sha256 + '.json'))
  ).toBeTrue();
}, 15000);

test('dry-run includes only the three declared files, never uploads, and rejects package-local paths', () => {
  const { ok, reject, manifest, project, registry } = fixture();
  const { files, ...config } = ownership.archive;
  write(manifest, encode({ ...config, package: true }));
  for (const [path, text] of Object.entries(files))
    write(join(project, path), text);
  write(join(project, 'other.txt'), 'private');
  renameSync(registry, registry + '-offline');
  reject(/pull request/, 'publish');
  const output = ok('publish', '--dry-run', '--json');
  expect(digest(output)).toEqual(ownership.sha256);
  expect(output).not.toContain('private');
  write(
    join(project, 'src/lib.cws'),
    'import { X } from "../../secret.cws";\n' + files['src/lib.cws']
  );
  reject(/bare package name/, 'publish', '--dry-run');
}, 10000);

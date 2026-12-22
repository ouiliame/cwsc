import { join } from 'node:path';
import { z } from 'zod';
import { compileFile, parse } from '../compiler';
import { packageLinker } from '../../../registry/link';
import {
  encode,
  type Archive,
  type Dependencies,
  type Entry,
} from '../../../registry/format';
import {
  archiveSchema,
  dependencies,
  indexSchema,
  metadata,
  nameSchema,
  order,
  rangeSchema,
  sameRanges,
  solve,
} from '../../../registry/resolve';
import {
  atomicWrite,
  digest,
  inside,
  json,
  read,
  Registry,
  verify,
} from '../../../registry/store';

export const commands = [
  'add',
  'remove',
  'install',
  'update',
  'search',
  'publish',
];
export const packageHelp = `  cwsc search [term]         Search the CWScript registry
  cwsc add <name>[@range]    Add and install a dependency
  cwsc remove <name>         Remove a direct dependency
  cwsc install               Restore cws.lock or resolve the manifest
  cwsc update [name]         Refresh compatible versions
  cwsc publish --dry-run     Validate a package for a registry pull request

Package commands run in the project root. --offline uses the local cache.`;

export function packageError(error: unknown) {
  if (error instanceof z.ZodError) {
    return error.issues
      .map(
        ({ path, message }) =>
          (path.length ? path.join('.') + ': ' : '') + message
      )
      .join('\n');
  }
  return error instanceof Error ? error.message : String(error);
}

const manifest = z
  .object({
    name: z.string(),
    version: z.string(),
    dependencies: dependencies.default({}),
    packagesDir: z.string().optional(),
  })
  .passthrough();
const lock = z
  .object({
    format: z.literal(1),
    dependencies,
    packages: indexSchema,
  })
  .strict();

function required(path: string) {
  const bytes = read(path);
  if (!bytes) throw new Error('Missing ' + path);
  return bytes;
}

export function pack(root: string): Archive {
  const file = join(root, 'cwsproject.json');
  const raw = json(required(file), file);
  if (raw.package !== true || (raw.sourceDir && raw.sourceDir !== 'src'))
    throw new Error(
      'Expected "package": true and an entry point at src/lib.cws'
    );
  const text = (path: string) =>
    new TextDecoder('utf-8', { fatal: true }).decode(required(path));
  return archiveSchema.parse({
    ...metadata.parse(raw),
    files: {
      'src/lib.cws': text(join(inside(root, 'src'), 'lib.cws')),
      'README.md': text(join(root, 'README.md')),
      'example.cws': text(join(root, 'example.cws')),
    },
  });
}

function readLock(root: string) {
  const data = read(join(root, 'cws.lock'));
  if (!data) return;
  const parsed = lock.parse(json(data, 'cws.lock'));
  const chosen = solve(parsed.dependencies, parsed.packages);
  if (chosen.length !== parsed.packages.length)
    throw new Error('Unexpected entries in cws.lock');
  return parsed;
}

function location(root: string, packagesDir = 'packages', create = false) {
  return inside(root, packagesDir + '/.cwsc', create);
}

export function installedPackages(root: string) {
  const path = join(root, 'cwsproject.json');
  const project = manifest.parse(json(required(path), path));
  const pinned = readLock(root);
  if (!pinned || !sameRanges(project.dependencies, pinned.dependencies))
    throw new Error('Missing or stale cws.lock. Run cwsc install');
  const dir = location(root, project.packagesDir);
  const modules = new Map<string, Archive>();
  for (const entry of pinned.packages) {
    const data = read(join(dir, entry.sha256 + '.json'));
    if (!data)
      throw new Error(
        `Missing ${entry.name}@${entry.version}. Run cwsc install`
      );
    modules.set(entry.name, verify(entry, data));
  }
  return modules;
}

function dryRun(root: string, project: Dependencies, print: boolean) {
  const archive = pack(root);
  const deps = Object.keys(project).length
    ? installedPackages(root)
    : new Map<string, Archive>();
  if (deps.has(archive.name)) throw new Error('Package depends on itself');
  for (const file of ['src/lib.cws', 'example.cws'] as const) {
    const unit = parse(archive.files[file], file);
    const example = file === 'example.cws';
    packageLinker((name) => (name === archive.name ? archive : deps.get(name)))(
      unit,
      example ? { [archive.name]: archive.version } : project
    );
    if (example && !unit.imports.has(archive.name))
      throw new Error('example.cws must import ' + archive.name);
    const result = compileFile(unit, unit.imports, { library: !example });
    const error = result.diagnostics.find((d) => d.severity === 'error');
    if (error)
      throw new Error(
        `${file}:${error.line}:${error.column}: ${error.message}`
      );
  }
  const body = encode(archive);
  if (print) {
    process.stdout.write(body);
    return;
  }
  console.log(`${archive.name}@${archive.version}  sha256:${digest(body)}`);
  console.log(Object.keys(archive.files).join('\n'));
  console.log(
    'Dry run only. Publication requires a pull request with the package and its behavior tests.'
  );
}

export async function packageCommand([command, ...args]: string[]) {
  const offline = args.includes('--offline');
  const registry = new Registry(offline);
  const params = args.filter((arg) => arg !== '--offline');
  const [param] = params;
  const root = process.cwd();
  if (command === 'publish') {
    if (
      !params.includes('--dry-run') ||
      params.some((p) => !['--dry-run', '--json'].includes(p))
    )
      throw new Error(
        'Only cwsc publish --dry-run [--json] is supported. Publish by pull request.'
      );
  } else if (
    params.length > 1 ||
    param?.startsWith('-') ||
    (command === 'install' && param) ||
    (['add', 'remove'].includes(command) && !param)
  )
    throw new Error(packageHelp);
  if (command === 'search') {
    const matches = new Map<string, Entry>();
    for (const row of (await registry.index()).sort(order)) {
      if (
        !matches.has(row.name) &&
        (row.name + ' ' + row.description)
          .toLowerCase()
          .includes(param?.toLowerCase() ?? '')
      )
        matches.set(row.name, row);
    }
    for (const row of matches.values())
      console.log(`${row.name}@${row.version}  ${row.description}`);
    if (!matches.size) console.log('No matching packages');
    return;
  }
  const path = join(root, 'cwsproject.json');
  const project = manifest.parse(json(required(path), path));
  const roots = project.dependencies;
  if (command === 'publish')
    return dryRun(root, roots, params.includes('--json'));

  const pinned = readLock(root);
  const old = pinned?.packages ?? [];
  let index: Entry[] | undefined;
  if (command === 'add') {
    const [raw, range, ...extra] = param.split('@');
    const name = nameSchema.parse(raw);
    if (extra.length) throw new Error('Expected name@range');
    if (range !== undefined) rangeSchema.parse(range);
    index = await registry.index();
    roots[name] =
      range ??
      '^' + solve({ [name]: '*' }, index).find((p) => p.name === name)!.version;
  } else if (command === 'remove' || (command === 'update' && param)) {
    const name = nameSchema.parse(param);
    if (!Object.hasOwn(roots, name))
      throw new Error(name + ' is not a direct dependency');
    if (command === 'remove') delete roots[name];
  }

  let selected: Entry[];
  if (
    command === 'install' &&
    pinned &&
    sameRanges(roots, pinned.dependencies)
  ) {
    selected = old;
  } else {
    if (!index && Object.keys(roots).length) {
      if (
        command === 'remove' &&
        pinned &&
        Object.keys(roots).every((k) => roots[k] === pinned.dependencies[k])
      )
        index = old;
      else index = await registry.index();
    }
    // Even an explicit update cannot silently replace the bytes of a locked version.
    for (const current of index ?? []) {
      const prev = old.find(
        (p) => p.name === current.name && p.version === current.version
      );
      if (prev && prev.sha256 !== current.sha256)
        throw new Error(
          'SHA-256 hash mismatch for ' + current.name + '@' + current.version
        );
    }
    const preferred =
      command === 'update' ? old.filter((p) => param && p.name !== param) : old;
    selected = solve(roots, index ?? [], preferred);
  }
  const dir = location(root, project.packagesDir, !!selected.length);
  for (const entry of selected) await registry.install(entry, dir);
  if (command === 'add' || command === 'remove')
    atomicWrite(path, encode(project));
  atomicWrite(
    join(root, 'cws.lock'),
    encode({ format: 1, dependencies: roots, packages: selected })
  );
  for (const entry of selected) console.log(`${entry.name}@${entry.version}`);
  console.log(`Locked ${selected.length} package(s) in cws.lock`);
}

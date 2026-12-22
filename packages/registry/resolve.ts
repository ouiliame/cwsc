import { z } from 'zod';
import { packageName, type Dependencies, type Entry } from './format';

// Bun.semver.satisfies treats some malformed ranges (even "foo") as "*".
const part = '(?:0|[1-9][0-9]{0,8})';
const pre = '(?:' + part + '|[0-9]*[a-zA-Z-][a-zA-Z0-9-]*)';
const full =
  part +
  '\\.' +
  part +
  '\\.' +
  part +
  '(?:-' +
  pre +
  '(?:\\.' +
  pre +
  ')*)?(?:\\+[a-zA-Z0-9-]+(?:\\.[a-zA-Z0-9-]+)*)?';
const term = new RegExp(
  '^(?:[~^=]|[<>]=?)?(?:' +
    full +
    '|' +
    part +
    '(?:\\.' +
    part +
    ')?(?:\\.[xX*])?|[xX*])$'
);
export const nameSchema = z
  .string()
  .max(64)
  .regex(packageName, 'Invalid package name')
  .refine((n) => n !== 'constructor', 'Reserved package name');
const version = z
  .string()
  .max(128)
  .regex(new RegExp('^' + full + '$'), 'Expected a SemVer version');
export const rangeSchema = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (s) =>
      s.split('||').every((group) =>
        group
          .trim()
          .split(/\s+/)
          .every((t) => term.test(t))
      ),
    'Invalid semver range (for example ^0.1.0)'
  );
export const dependencies = z.record(nameSchema, rangeSchema);
export const metadata = z.object({
  name: nameSchema,
  version,
  description: z.string().trim().min(1).max(240),
  dependencies: dependencies.default({}),
});
export const archiveSchema = metadata
  .extend({
    // Never unpack arbitrary paths. The entire module is one source unit.
    files: z
      .object({
        'src/lib.cws': z.string().min(1),
        'README.md': z.string().min(1),
        'example.cws': z.string().min(1),
      })
      .strict(),
  })
  .strict();
export const entrySchema = metadata
  .extend({ sha256: z.string().regex(/^[0-9a-f]{64}$/) })
  .strict();
export const indexSchema = z.array(entrySchema).superRefine((items, ctx) => {
  const ids = new Set<string>();
  for (const entry of items) {
    const id = entry.name + '@' + entry.version;
    if (ids.has(id))
      ctx.addIssue({ code: 'custom', message: 'Duplicate release ' + id });
    ids.add(id);
  }
});

export const order = (a: Entry, b: Entry) =>
  a.name === b.name
    ? Bun.semver.order(b.version, a.version)
    : a.name < b.name
      ? -1
      : 1;

export function sameRanges(a: Dependencies, b: Dependencies) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => a[k] === b[k])
  );
}

// One version per name. Backtrack if a later edge rules out an earlier choice.
export function solve(
  roots: Dependencies,
  index: Entry[],
  preferred: Entry[] = []
): Entry[] {
  const choices = new Map<string, Entry[]>();
  for (const entry of [...preferred, ...index.slice().sort(order)]) {
    const list = choices.get(entry.name) ?? [];
    const old = list.find((v) => v.version === entry.version);
    if (
      old &&
      (entry.sha256 !== old.sha256 ||
        !sameRanges(entry.dependencies, old.dependencies))
    )
      throw new Error(
        'Hash or dependency mismatch for locked release ' +
          entry.name +
          '@' +
          entry.version
      );
    if (!old) list.push(entry);
    choices.set(entry.name, list);
  }
  let error = '';
  let budget = 10000;
  const selected = new Map<string, Entry>();
  type Edge = { name: string; range: string; ancestors: string[] };
  function edges(deps: Dependencies, ancestors: string[]) {
    return Object.keys(deps)
      .sort()
      .map((name) => ({ name, range: deps[name], ancestors }));
  }
  function search(todo: Edge[]): boolean {
    if (!todo.length) return true;
    if (--budget < 0 || selected.size > 256)
      throw new Error('Dependency graph is too complex');
    const [{ name, range, ancestors }, ...rest] = todo;
    if (ancestors.includes(name)) {
      error = 'Dependency cycle: ' + [...ancestors, name].join(' -> ');
      return false;
    }
    const existing = selected.get(name);
    if (existing && Bun.semver.satisfies(existing.version, range))
      return search(rest);
    const candidates = choices.get(name) ?? [];
    error =
      `Cannot resolve ${name}@${range} required by ${ancestors.at(-1) ?? 'project'}` +
      (existing
        ? ' with ' + name + '@' + existing.version
        : candidates.length
          ? '. Available: ' + candidates.map((v) => v.version).join(', ')
          : '. Package not found');
    if (existing) return false;
    for (const candidate of candidates) {
      if (!Bun.semver.satisfies(candidate.version, range)) continue;
      selected.set(name, candidate);
      if (
        search([
          ...edges(candidate.dependencies, [...ancestors, name]),
          ...rest,
        ])
      )
        return true;
      selected.delete(name);
    }
    return false;
  }
  if (!search(edges(roots, []))) throw new Error(error);
  return [...selected.values()].sort(order);
}

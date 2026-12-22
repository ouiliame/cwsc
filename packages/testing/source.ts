import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parse } from '../compiler/src/compiler';
import { installedPackages } from '../compiler/src/cli/packages';
import { Program } from '../engine/program';
import type { Suite } from './index';

// Rust gets the original import graph. The engine accepts a single source,
// so flatten declaration files in dependency order and retain their line map.
export function loadSource(file: string, suite: Suite) {
  const base = dirname(file);
  const units = new Map<string, ReturnType<typeof parse>>();
  const active = new Set<string>();
  const lines: { file: string; line: number; text: string }[] = [];
  let installed: ReturnType<typeof installedPackages> | undefined;
  const entry = resolve(base, suite.contract);

  function read(path: string, content?: string): ReturnType<typeof parse> {
    if (active.has(path)) throw Error('Import cycle at ' + path);
    const previous = units.get(path);
    if (previous) return previous;
    active.add(path);
    const name = content === undefined ? relative('.', path) : path;
    const text = content ?? readFileSync(path, 'utf8');
    const unit = parse(text, name);
    const issue = unit.diagnostics.find((d) => d.severity === 1);
    if (issue) {
      const { line, character } = issue.range.start;
      throw Error(`${name}:${line + 1}:${character + 1} ${issue.message}`);
    }
    units.set(path, unit);
    const chars = Array.from(text);
    for (const node of unit.ast.stmts.toArray()) {
      if (node.$kind !== 'ImportStmt') continue;
      const spec = node.src.value.slice(1, -1);
      let dep: ReturnType<typeof parse>;
      if (spec.startsWith('./') || spec.startsWith('../')) {
        dep = read(resolve(dirname(path), spec));
      } else if (Object.hasOwn(suite.imports ?? {}, spec)) {
        dep = read(resolve(base, suite.imports[spec]));
      } else {
        let root = dirname(entry);
        if (!existsSync(join(root, 'cwsproject.json'))) root = dirname(root);
        installed ??= installedPackages(root);
        const pkg = installed.get(spec);
        if (!pkg) throw Error('Unknown package ' + spec);
        dep = read(
          spec + '@' + pkg.version + '/src/lib.cws',
          pkg.files['src/lib.cws']
        );
      }
      for (const binding of node.bindings.toArray()) {
        if (binding.alias)
          throw Error('The test interpreter requires unaliased imports');
        if (
          !dep.ast.stmts.find(
            (s) => 'name' in s && s.name?.value === binding.name.value
          )
        )
          throw Error(
            'Missing declaration ' + binding.name.value + ' in ' + spec
          );
      }
      unit.imports.set(spec, dep);
      // The parser indexes code points. Preserve line breaks and UTF-16 columns.
      const { start, end } = node.$indices!;
      for (let i = start; i < end; i++)
        if (chars[i] !== '\n') chars[i] = ' '.repeat(chars[i].length);
    }
    active.delete(path);
    chars
      .join('')
      .split('\n')
      .forEach((text, i) => lines.push({ file: name, line: i + 1, text }));
    return unit;
  }
  const unit = read(entry);
  const source = lines.map((l) => l.text).join('\n');
  const program = new Program(source);
  return { unit, lines, program };
}

export type Source = ReturnType<typeof loadSource>;

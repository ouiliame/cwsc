import { parse } from '../compiler/src/compiler';
import { packageName, type Archive, type Dependencies } from './format';

type Unit = ReturnType<typeof parse>;

// These names belong to the historical Imports syntax fixture. They have no
// bindings. The compiler still diagnoses actual use of external chain APIs.
const external = new Set([
  'injective/modules',
  'injective/types',
  'injective/math',
  'cosmwasm/stds',
]);

export function packageLinker(
  lookup: (name: string, dependency: boolean) => Archive | undefined,
  sources = new Map<string, Unit>()
) {
  const modules = new Map<string, Unit>();
  function link(unit: Unit, allowed?: Dependencies) {
    for (const imp of unit.ast.stmts.toArray()) {
      if (imp.$kind !== 'ImportStmt') continue;
      const name = imp.src.value.slice(1, -1);
      if (!allowed && (name.startsWith('.') || external.has(name))) continue;
      function fail(message: string) {
        const start = imp.nearestNodeCtx.start;
        const point = {
          line: start.line - 1,
          character: start.charPositionInLine,
        };
        unit.diagnostics.push({
          severity: 1,
          message,
          range: { start: point, end: point },
        });
      }
      if (!packageName.test(name)) {
        fail('Expected a bare package name, got ' + name);
        continue;
      }
      if (allowed && !Object.hasOwn(allowed, name)) {
        fail('Undeclared package dependency ' + name);
        continue;
      }
      const pkg = lookup(name, !!allowed);
      if (!pkg) {
        fail(
          `Unknown package '${name}'. Check the registry or run cwsc add ${name}`
        );
        continue;
      }
      let source = modules.get(name);
      if (!source) {
        const file = `${name}@${pkg.version}/src/lib.cws`;
        source = parse(pkg.files['src/lib.cws'], file);
        modules.set(name, source);
        sources.set(file, source);
        link(source, pkg.dependencies);
      }
      for (const binding of imp.bindings.toArray()) {
        if (
          !source.ast.stmts
            .toArray()
            .some((s) => 'name' in s && s.name?.value === binding.name.value)
        )
          fail(`Package '${name}' has no declaration '${binding.name.value}'`);
      }
      unit.imports.set(name, source);
    }
  }
  return link;
}

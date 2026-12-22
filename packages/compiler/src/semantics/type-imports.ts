import * as A from '../ast';
import type { CWScriptParseResult as Unit } from '../parser';

// The target's explicit imports select the public names. An imported record
// or inherited handler can in turn refer to types in its own file's scope.
// Pull in only those types, following each import relative to its author.
export function typeImports(
  target: Unit,
  bindings: Map<string, Unit>,
  owners: Map<A.SourceFile, Unit>,
  contract: A.ContractDefn,
  report: (node: A.AstNode, reason: string) => void
) {
  const names = new Map<Unit, Map<string, string>>();
  const visited = new Set<A.AstNode>();
  const emitted = new Map<string, A.AstNode>();
  const declarations = (unit: Unit) => unit.ast.stmts.toArray();
  function find(unit: Unit, name: string) {
    return declarations(unit).find(
      (s) =>
        (s instanceof A.StructDefn ||
          s instanceof A.EnumDefn ||
          s instanceof A.TupleDefn ||
          s instanceof A.UnitDefn ||
          s instanceof A.TypeAliasDefn) &&
        s.name?.value === name
    );
  }
  function include(
    unit: Unit,
    original: string,
    local: string,
    ref: A.AstNode,
    explicit = false
  ) {
    const decl = find(unit, original);
    if (!decl && !explicit) return;
    if (decl) {
      const previous = emitted.get(local) ?? find(target, local);
      if (previous && previous !== decl) {
        report(ref, 'conflicting imported type ' + local);
        return;
      }
      emitted.set(local, decl);
    }
    const selected = names.get(unit) ?? new Map();
    selected.set(local, original);
    names.set(unit, selected);
    if (!decl || visited.has(decl)) return;
    visited.add(decl);
    for (const type of decl.descendantsOfType(A.IdentTypeExpr))
      follow(unit, type);
  }
  function follow(unit: Unit, ref: A.IdentTypeExpr) {
    const name = ref.ident.value;
    if (find(unit, name)) {
      include(unit, name, name, ref);
      return;
    }
    for (const imp of declarations(unit)) {
      if (!(imp instanceof A.ImportStmt)) continue;
      const binding = imp.bindings.find(
        (b) => (b.alias ?? b.name).value === name
      );
      const source = unit.imports.get(imp.src.value.slice(1, -1));
      if (source && binding) include(source, binding.name.value, name, ref);
    }
  }
  for (const imp of declarations(target)) {
    if (!(imp instanceof A.ImportStmt)) continue;
    const unit = bindings.get(imp.src.value.slice(1, -1));
    if (!unit) continue;
    for (const b of imp.bindings.toArray())
      include(unit, b.name.value, (b.alias ?? b.name).value, b, true);
  }
  // The composition pass retains original source links on inherited nodes.
  for (const ref of contract.descendantsOfType(A.IdentTypeExpr)) {
    const file = ref.nearestAncestorOfType(A.SourceFile);
    const owner = file && file !== target.ast && owners.get(file);
    if (owner) follow(owner, ref);
  }
  return names;
}

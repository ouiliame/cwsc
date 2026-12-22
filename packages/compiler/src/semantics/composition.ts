import * as A from '../ast';
import type { CWScriptParseResult } from '../parser';

type Declaration = A.ContractDefn | A.InterfaceDefn;
type Handler = A.InstantiateDefn | A.ExecDefn | A.QueryDefn;
type Field = A.StateItemDefn | A.StateMapDefn;
type Report = (message: string, node: A.AstNode) => void;

export function isHandler(s: A.Stmt): s is Handler {
  return (
    s instanceof A.InstantiateDefn ||
    s instanceof A.ExecDefn ||
    s instanceof A.QueryDefn
  );
}

// Source signatures, before Rust lowering (which erases distinctions such as
// homogeneous tuples vs arrays). Anonymous and named inline records agree.
function typeName(t: A.TypeExpr | null): string {
  if (!t) return '(unspecified)';
  switch (t.$kind) {
    case 'GroupedTypeExpr':
      return typeName(t.ty);
    case 'IdentTypeExpr':
      return t.ident.value === 'Address' ? 'Addr' : t.ident.value;
    case 'MemberTypeExpr':
      return typeName(t.ty) + '.' + t.memberName.value;
    case 'StructDefnTypeExpr':
      return 'struct {' + t.structDefn.fields.map(parameter).join(', ') + '}';
    case 'OptionTypeExpr':
      return typeName(t.ty) + '?';
    case 'TupleTypeExpr':
      return '(' + t.elements.map(typeName).join(', ') + ')';
    case 'ArrayTypeExpr':
      return '[' + typeName(t.ty) + '; ' + t.size.value + ']';
    case 'MapTypeExpr':
      return '#{' + typeName(t.keyTy) + ' => ' + typeName(t.valueTy) + '}';
    case 'ParamzdTypeExpr':
      if (!t.typeArgs.length) return 'List[' + typeName(t.ty) + ']';
      return typeName(t.ty) + '[' + t.typeArgs.map(typeName).join(', ') + ']';
    default:
      return t.nearestNodeCtx.text;
  }
}

function parameter(p: A.Param): string {
  return p.name.value + ': ' + typeName(p.ty) + (p.optional ? '?' : '');
}

function difference(
  actual: Handler,
  expected: Handler
): [string, A.AstNode] | undefined {
  if (
    ('isTuple' in actual && actual.isTuple) !==
    ('isTuple' in expected && expected.isTuple)
  )
    return ['tuple and named messages differ', actual.params];
  if (actual.params.length !== expected.params.length)
    return [
      'expected ' +
        expected.params.length +
        ' parameters, found ' +
        actual.params.length,
      actual.params,
    ];
  for (const [i, p] of actual.params.toArray().entries()) {
    const other = expected.params.at(i)!;
    if (parameter(p) !== parameter(other))
      return [
        'expected ' + parameter(other) + ', found ' + parameter(p),
        p.name,
      ];
  }
  if (typeName(actual.returnTy) !== typeName(expected.returnTy))
    return [
      'expected result ' +
        typeName(expected.returnTy) +
        ', found ' +
        typeName(actual.returnTy),
      actual.returnTy ?? actual,
    ];
  return undefined;
}

export function memberKey(s: A.Stmt): string | undefined {
  switch (s.$kind) {
    case 'InstantiateDefn':
      return '#instantiate';
    case 'MigrateDefn':
      return 'migrate';
    case 'ExecDefn':
      return 'exec ' + s.name.value;
    case 'QueryDefn':
      return 'query ' + s.name.value;
    case 'FnDefn':
      return 'fn ' + s.name.value;
    case 'ReplyDefn':
      return 'reply.' + s.kind.value + ' ' + s.name.value;
    case 'StateItemDefn':
    case 'StateMapDefn':
      return 'state field ' + s.name.value;
    case 'EventDefn':
      return 'event ' + s.name.value;
    case 'ErrorDefn':
      return 'error ' + s.name.value;
    case 'ConstIdentStmt':
      return 'const ' + s.name.value;
    case 'TypeAliasDefn':
    case 'StructDefn':
    case 'TupleDefn':
    case 'EnumDefn':
    case 'UnitDefn':
      return s.name ? 'type ' + s.name.value : undefined;
  }
  return undefined;
}

function layout(s: A.Stmt): string | undefined {
  switch (s.$kind) {
    case 'StateItemDefn':
      return typeName(s.ty);
    case 'StateMapDefn':
      return 'map[' + typeName(s.indexTy) + '] ' + typeName(s.ty);
    case 'EventDefn':
    case 'ErrorDefn':
      return s.fields.map(parameter).join(', ');
    case 'TypeAliasDefn':
      return typeName(s.ty);
    case 'StructDefn':
    case 'TupleDefn':
    case 'EnumDefn':
    case 'UnitDefn':
      return s.nearestNodeCtx.text;
  }
  return undefined;
}

function merge(chain: A.ContractDefn[], error: Report) {
  const members = new Map<string, A.Stmt>();
  for (const owner of chain) {
    for (const decl of owner.body.stmts.toArray()) {
      const entries =
        decl instanceof A.StateBlockDefn ? decl.stateFields.toArray() : [decl];
      for (const s of entries) {
        const name = memberKey(s) ?? '@' + members.size;
        const previous = members.get(name);
        if (previous && layout(previous) !== layout(s))
          error(
            'Incompatible override of ' +
              name +
              ' (inherited ' +
              layout(previous) +
              ')',
            s
          );
        members.set(name, s);
      }
    }
  }
  return members;
}

function flatten(child: A.ContractDefn, members: Map<string, A.Stmt>) {
  const fields: Field[] = [];
  const body: A.Stmt[] = [];
  for (const s of members.values()) {
    if (s instanceof A.StateItemDefn || s instanceof A.StateMapDefn)
      fields.push(s);
    else body.push(s);
  }
  if (fields.length)
    body.unshift(new A.StateBlockDefn(null, new A.List(fields)));
  // Keep the original nodes' parent links and token contexts. Diagnostics in
  // an inherited body belong to its source even when imported under an alias.
  return Object.assign(
    new A.ContractDefn(
      child.doc,
      child.exported,
      child.name,
      child.base,
      child.interfaces,
      new A.Block(new A.List(body))
    ),
    {
      $antlrParseRuleCtx: child.$antlrParseRuleCtx,
      $parent: child.$parent,
    }
  );
}

export function compose(
  target: CWScriptParseResult,
  imports: Map<string, CWScriptParseResult>,
  error: Report
) {
  const scopes = new Map<A.SourceFile, Map<string, Declaration>>();
  function symbols(file: A.SourceFile) {
    let scope = scopes.get(file);
    if (scope) return scope;
    scope = new Map<string, Declaration>();
    scopes.set(file, scope);
    for (const s of file.stmts.toArray()) {
      if (!(s instanceof A.ContractDefn || s instanceof A.InterfaceDefn))
        continue;
      if (scope.has(s.name.value))
        error('Duplicate declaration ' + s.name.value, s.name);
      scope.set(s.name.value, s);
    }
    return scope;
  }
  const scope = symbols(target.ast);
  const locals = [...scope.values()].filter(
    (s): s is A.ContractDefn => s instanceof A.ContractDefn
  );
  // Resolve each base in its declaring file. An importing file may use
  // another alias, or bind the same spelling to a different declaration.
  const bound = new Set<A.SourceFile>();
  function bind(
    unit: CWScriptParseResult,
    links: Map<string, CWScriptParseResult>
  ) {
    if (bound.has(unit.ast)) return;
    bound.add(unit.ast);
    const names = symbols(unit.ast);
    for (const imp of unit.ast.descendantsOfType(A.ImportStmt)) {
      const source = links.get(imp.src.value.slice(1, -1));
      if (!source) continue;
      bind(source, source.imports);
      for (const b of imp.bindings.toArray()) {
        const decl = symbols(source.ast).get(b.name.value);
        if (!decl) continue;
        const name = b.alias ?? b.name;
        if (names.has(name.value))
          error('Duplicate declaration ' + name.value, name);
        names.set(name.value, decl);
      }
    }
  }
  bind(target, imports);
  function resolve(ref: A.TypeExpr, kind: 'interface' | 'contract') {
    const name = ref.nearestNodeCtx.text;
    const owner = ref.nearestAncestorOfType(A.SourceFile)!;
    const decl = symbols(owner).get(name);
    if (!decl)
      error(
        `Unknown ${kind} ${name}. Declare ${kind} ${name} in this file or import it.`,
        ref
      );
    else if (decl instanceof A.ContractDefn !== (kind === 'contract'))
      error('Expected ' + kind + ' ' + name, ref);
    else return decl;
    return undefined;
  }

  const bases = new Map<Declaration, Declaration[]>();
  const active = new Set<Declaration>();
  function visit(decl: Declaration) {
    if (bases.has(decl)) return;
    active.add(decl);
    const parents: Declaration[] = [];
    const refs =
      decl instanceof A.ContractDefn
        ? decl.base
          ? [decl.base]
          : []
        : decl.baseInterfaces.toArray();
    for (const ref of refs) {
      const base = resolve(
        ref,
        decl instanceof A.ContractDefn ? 'contract' : 'interface'
      );
      if (!base) continue;
      if (active.has(base)) {
        error(
          `Inheritance cycle through ${base.name.value}. Remove the extends clause that closes the cycle.`,
          ref
        );
        continue;
      }
      visit(base);
      parents.push(base);
    }
    bases.set(decl, parents);
    active.delete(decl);
  }
  for (const d of scope.values()) visit(d);
  const parents = new Set(locals.flatMap((d) => bases.get(d)!));
  const exported = locals.filter((d) => d.exported);
  const candidates = exported.length
    ? exported
    : locals.filter((d) => !parents.has(d));
  if (candidates.length > 1)
    error('Ambiguous output. Export exactly one contract', candidates[1].name);

  const namespaces = new Map<string, A.InterfaceDefn>();
  for (const [name, d] of scope)
    if (d instanceof A.InterfaceDefn) namespaces.set(name, d);

  let contract: A.ContractDefn | undefined;
  const checkedQueries = new Set<string>();
  for (const child of locals) {
    const chain: A.ContractDefn[] = [];
    for (
      let d: Declaration | undefined = child;
      d instanceof A.ContractDefn;
      d = bases.get(d)?.[0]
    )
      chain.unshift(d);
    const members = merge(chain, error);
    const seen = new Set<A.InterfaceDefn>();
    const requirements = new Map<
      string,
      { signature: Handler; source: string; ref: A.TypeExpr }
    >();
    function requireInterface(i: A.InterfaceDefn, ref: A.TypeExpr) {
      if (seen.has(i)) return;
      seen.add(i);
      visit(i);
      for (const parent of bases.get(i)!)
        requireInterface(parent as A.InterfaceDefn, ref);
      for (const s of i.body.stmts.toArray()) {
        if (!isHandler(s)) continue;
        const name = memberKey(s)!;
        const old = requirements.get(name);
        if (old && difference(old.signature, s))
          error(
            'Conflicting requirements for ' +
              name +
              ' in ' +
              old.source +
              ' and ' +
              i.name.value,
            ref
          );
        else
          requirements.set(name, { signature: s, source: i.name.value, ref });
      }
    }
    for (const owner of chain) {
      for (const ref of owner.interfaces.toArray()) {
        const i = resolve(ref, 'interface');
        if (i instanceof A.InterfaceDefn) requireInterface(i, ref);
      }
    }
    for (const [name, { signature, source, ref }] of requirements) {
      const s = members.get(name);
      if (!s || !isHandler(s)) {
        error(
          child.name.value +
            ' is missing ' +
            name +
            ' from interface ' +
            source +
            '. Add a handler with the same signature.',
          ref
        );
        continue;
      }
      const mismatch = difference(s, signature);
      if (mismatch)
        error(
          name + ' does not match ' + source + ': ' + mismatch[0],
          mismatch[1]
        );
      if (child === candidates[0] && s instanceof A.QueryDefn && s.returnTy)
        checkedQueries.add(s.name.value);
    }
    if (child === candidates[0]) contract = flatten(child, members);
  }
  return { contract, namespaces, checkedQueries };
}

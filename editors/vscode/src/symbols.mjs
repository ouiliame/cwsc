import { compose } from '../../../packages/compiler/src/semantics/composition'

const kinds = {
  ContractDefn: 'Class',
  InterfaceDefn: 'Interface',
  StateBlockDefn: 'Namespace',
  StateItemDefn: 'Field',
  StateMapDefn: 'Field',
  StructDefn: 'Struct',
  UnitDefn: 'Struct',
  TupleDefn: 'Struct',
  TypeAliasDefn: 'TypeParameter',
  ImplDefn: 'Namespace',
  EnumDefn: 'Enum',
  EnumVariantStructDefn: 'EnumMember',
  EnumVariantTupleDefn: 'EnumMember',
  EnumVariantUnitDefn: 'EnumMember',
  ConstIdentStmt: 'Constant',
  FnDefn: 'Function',
  InstantiateDefn: 'Constructor',
  ExecDefn: 'Method',
  QueryDefn: 'Method',
  ReplyDefn: 'Method',
  MigrateDefn: 'Method',
  EventDefn: 'Event',
  ErrorDefn: 'Class',
}

function label(node) {
  switch (node.$kind) {
    case 'InstantiateDefn':
      return '#instantiate'
    case 'StateBlockDefn':
      return 'state'
    case 'MigrateDefn':
      return 'migrate'
    default:
      return node.name?.value
  }
}

// All AST offsets are Unicode code points. TextDocument.positionAt uses UTF-16.
function positions(unit) {
  const offsets = [0]
  for (const ch of unit.sourceText.text) offsets.push(offsets.at(-1) + ch.length)
  return ({ start, end }) => [offsets[start], offsets[end]]
}

function selection(node) {
  if (node.name?.$indices) return node.name.$indices
  const ctx = node.nearestNodeCtx
  const token = (ctx.H_INSTANTIATE?.() ?? ctx.MIGRATE?.() ?? ctx.STATE?.())?.symbol ?? ctx.start
  return { start: token.startIndex, end: token.stopIndex + 1 }
}

function rustKey(node) {
  const name = label(node)?.replace(/^#/, '')
  switch (node.$kind) {
    case 'StateItemDefn':
    case 'StateMapDefn':
      return 'const ' + name.toUpperCase()
    case 'ConstIdentStmt':
      return 'const ' + name
    case 'ExecDefn':
      return 'fn exec_' + name + '_impl'
    case 'QueryDefn':
      return 'fn query_' + name + '_impl'
    case 'ReplyDefn':
      return 'fn reply_' + node.kind.value + '_' + name + '_impl'
    case 'InstantiateDefn':
    case 'MigrateDefn':
      return 'fn ' + name + '_impl'
    case 'FnDefn':
      return 'fn ' + name
    case 'EnumDefn':
      return 'enum ' + name
    case 'TypeAliasDefn':
      return 'type ' + name
    case 'StructDefn':
    case 'TupleDefn':
    case 'UnitDefn':
      return 'struct ' + name
  }
}

export function outline(unit) {
  const range = positions(unit)
  const roots = []
  function walk(node, children) {
    const name = label(node)
    const kind =
      kinds[node.$kind] ??
      (node.$kind === 'Param' && node.$parent?.$parent?.$kind?.endsWith('StructDefn')
        ? 'Field'
        : undefined)
    if (kind && name && node.$indices) {
      const detail =
        {
          ExecDefn: 'exec',
          QueryDefn: 'query',
          ReplyDefn: 'reply.' + node.kind?.value,
          EventDefn: 'event',
          ErrorDefn: 'error',
          ImplDefn: 'impl',
        }[node.$kind] ??
        node.ty?.$antlrParseRuleCtx?.text ??
        ''
      const item = {
        name,
        kind,
        detail,
        range: range(node.$indices),
        selection: range(selection(node)),
        children: [],
      }
      children.push(item)
      children = item.children
    }
    for (const child of node.children) walk(child, children)
  }
  walk(unit.ast, roots)
  return roots
}

// Use parser nodes rather than word searches. A comment or string never
// becomes a reference. Keep field and local namespaces distinct.
export function navigation(target, units) {
  const scopes = new Map()
  const declared = new Map()
  const links = []
  const range = positions(target)
  // A later let may shadow a parameter or a previous let, but the new
  // binding is invisible inside its own initializer.
  const find = (scope, name, offset = Infinity) =>
    scopes
      .get(scope)
      ?.get(name)
      ?.findLast((entry) => entry.available <= offset)
  function bind(scope, name, entry) {
    if (!scopes.has(scope)) scopes.set(scope, new Map())
    const names = scopes.get(scope)
    if (!names.has(name)) names.set(name, [])
    names.get(name).push(entry)
  }
  // Only show Rust for declarations in the selected output. For example,
  // the child's override must never appear on the overridden parent.
  const emitted = new Set()
  try {
    const { contract } = compose(target, target.imports, () => {})
    if (contract) for (const node of contract.walkDescendants()) emitted.add(node)
  } catch {
    /* An invalid parent chain still has an outline. */
  }

  for (const unit of units.values()) {
    const span = positions(unit)
    const text = unit.sourceText.text
    function define(scope, node, id, key = id.value, local = false) {
      if (!scope || !id.$indices) return
      const to = span(id.$indices)
      const [start, end] = span(node.$indices ?? id.$indices)
      const limit = node.body?.$indices?.start
      const header = text
        .slice(start, limit > node.$indices?.start ? span(node.body.$indices)[0] : end)
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 180)
      const owner = node.ancestors.find((a) => ['ContractDefn', 'InterfaceDefn'].includes(a.$kind))
      const info = {
        file: unit.file,
        to,
        header,
        rust: !owner || emitted.has(node) ? rustKey(node) : undefined,
      }
      const entry = { node, info, available: local ? end : 0 }
      bind(scope, key, entry)
      declared.set(id, entry)
      if (unit === target) links.push({ from: to, ...info })
    }

    for (const node of unit.ast.walkDescendants()) {
      const kind = node.$kind
      if (kinds[kind] && node.$indices && label(node)) {
        const field = kind === 'StateItemDefn' || kind === 'StateMapDefn'
        const scope = node.ancestors.find((a) =>
          ['Block', 'SourceFile', 'EnumDefn'].includes(a.$kind)
        )
        const id = node.name ?? { $indices: selection(node) }
        const local =
          kind === 'ConstIdentStmt' &&
          scope?.$kind === 'Block' &&
          !['ContractDefn', 'InterfaceDefn'].includes(scope.$parent?.$kind)
        define(scope, node, id, (field ? '$state.' : '') + label(node), local)
      } else if (kind === 'Param') {
        const fn = node.$parent?.$parent
        if (fn?.body) define(fn.body, node, node.name)
      } else if (/^(Let|For|Const)(Ident|Struct|Tuple)Stmt$/.test(kind)) {
        const scope = node.body ?? node.ancestors.find((a) => a.$kind === 'Block')
        const names = node.names?.toArray() ??
          node.bindings?.map((b) => b.alias ?? b.name) ?? [node.name]
        for (const id of names) define(scope, node, id, id.value, !node.body)
      }
    }
  }

  for (const unit of units.values()) {
    for (const stmt of unit.ast.stmts.toArray()) {
      if (stmt.$kind !== 'ImportStmt') continue
      const dep = unit.imports.get(stmt.src.value.slice(1, -1))
      if (!dep) continue
      if (unit === target)
        links.push({ from: range(stmt.src.$indices), file: dep.file, to: [0, 0] })
      for (const binding of stmt.bindings.toArray()) {
        const entry = find(dep.ast, binding.name.value)
        if (!entry) continue
        bind(unit.ast, (binding.alias ?? binding.name).value, entry)
        if (unit === target) {
          for (const id of [binding.name, binding.alias].filter(Boolean)) {
            declared.set(id, entry)
            links.push({ from: range(id.$indices), ...entry.info })
          }
        }
      }
    }
  }

  function inherited(contract, name) {
    const seen = new Set()
    while (contract?.base && !seen.has(contract)) {
      seen.add(contract)
      const file = contract.ancestors.find((a) => a.$kind === 'SourceFile')
      contract = find(file, contract.base.ident?.value)?.node
      const entry = find(contract?.body, name)
      if (entry) return entry
    }
  }

  for (const id of target.ast.walkDescendants()) {
    if (id.$kind !== 'Ident' || declared.has(id) || !id.$indices) continue
    const from = range(id.$indices)
    const lookup = (name) => {
      for (const scope of id.ancestors) {
        const entry =
          find(scope, name, from[0]) ?? (scope.$kind === 'ContractDefn' && inherited(scope, name))
        if (entry) return entry
      }
    }
    const parent = id.$parent
    let entry
    if (parent.memberName === id) {
      const qualifier = (parent.obj ?? parent.ty)?.ident?.value
      if (qualifier === '$state') entry = lookup('$state.' + id.value)
      else if (qualifier === '$') entry = lookup(id.value)
      else {
        const owner = lookup(qualifier)?.node
        entry = find(owner?.body ?? owner, id.value)
      }
    } else if (parent.$kind !== 'Arg' && parent.$kind !== 'Field') {
      entry = lookup(id.value)
    }
    if (entry) links.push({ from, ...entry.info })
  }
  return links
}

// Read actual formatted items from lib.rs. A closing brace at the item's
// indentation ends it, even if a string contains braces or a closure nests.
export function rustExcerpts(rust = '') {
  const lines = rust.split('\n')
  const excerpts = {}
  for (let i = 0; i < lines.length; i++) {
    const m = /^( *)(?:pub )?(fn|struct|enum|type|const) (\w+)/.exec(lines[i])
    if (!m) continue
    const key = m[2] + ' ' + m[3]
    const item = []
    for (const line of lines.slice(i, i + 22)) {
      item.push(line.slice(m[1].length))
      if (
        line === m[1] + '}' ||
        (item.length === 1 && line.match(/(;|})$/)) ||
        (['type', 'const'].includes(m[2]) && line.endsWith(';'))
      )
        break
      if (item.length === 22) item.push('    // …')
    }
    excerpts[key] = { line: i + 1, code: item.join('\n') }
  }
  return excerpts
}

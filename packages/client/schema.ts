import * as A from '../compiler/src/ast';
import type { CWScriptParseResult as Unit } from '../compiler/src/parser';
import { compose } from '../compiler/src/semantics/composition';
import { typeImports } from '../compiler/src/semantics/type-imports';
import { snakeToPascal } from '../compiler/src/util/strings';

export interface Shape {
  type?: 'string' | 'integer' | 'object' | 'array' | 'null' | 'boolean';
  properties?: Record<string, Shape>;
  required?: string[];
  additionalProperties?: false | Shape;
  items?: Shape | Shape[];
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  const?: string;
  anyOf?: Shape[];
  $ref?: string;
  description?: string;
}
type Declaration =
  A.StructDefn | A.EnumDefn | A.TypeAliasDefn | A.TupleDefn | A.UnitDefn;
type Scope = Map<string, Shape>;
const str: Shape = { type: 'string' };
const integer: Shape = { type: 'integer', minimum: 0 };
const digits: Shape = { type: 'string', pattern: '^[0-9]+$' };
const nil: Shape = { type: 'null' };
const optional = (value: Shape): Shape => ({ anyOf: [value, nil] });
const ref = (key: string): Shape => ({ $ref: '#/definitions/' + key });
const tag = (key: string, value: Shape) => object({ [key]: value });
function object(
  properties: Record<string, Shape>,
  required = Object.keys(properties)
): Shape {
  return { type: 'object', properties, required, additionalProperties: false };
}
function tuple(items: Shape[], transparent = false): Shape {
  if (transparent && items.length === 1) return items[0];
  return {
    type: 'array',
    items: items.length ? items : {},
    minItems: items.length,
    maxItems: items.length,
  };
}

// cw_serde applies Serde's snake_case to Rust enum variants, including
// a separator before *each* capital in an acronym.
function wire(name: string) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))
    throw Error('Unsupported message tag ' + name);
  return name.replace(/(?!^)[A-Z]/g, (c) => '_' + c).toLowerCase();
}
const builtins = new Map<string, Shape>(
  Object.entries({
    String: str,
    Addr: str,
    Address: str,
    address: str,
    Bool: { type: 'boolean' },
    Binary: { type: 'string', description: 'Base64 encoded bytes' },
    U8: { ...integer, maximum: 255 },
    U16: { ...integer, maximum: 65535 },
    U32: { ...integer, maximum: 4294967295 },
    U64: integer,
    Int: { type: 'integer' },
    Uint64: digits,
    Timestamp: digits,
    U128: digits,
    Uint128: digits,
    U256: digits,
    Uint256: digits,
    Dec: { type: 'string', pattern: '^[0-9]+([.][0-9]{1,18})?$' },
    SignedDecimal256: { type: 'string', pattern: '^-?[0-9]+([.][0-9]{1,18})?$' },
    Coin: object({ denom: str, amount: digits }),
    Cw20ReceiveMsg: object({ sender: str, amount: digits, msg: str }),
    ContractVersion: object({ contract: str, version: str }),
    Duration: { anyOf: [tag('height', integer), tag('time', integer)] },
    Expiration: {
      anyOf: [
        tag('at_height', integer),
        tag('at_time', digits),
        tag('never', object({})),
      ],
    },
  })
);

function declarations(
  unit: Unit,
  contract: A.ContractDefn,
  namespaces: Map<string, A.InterfaceDefn>
) {
  const types = new Map<string, Declaration>();
  const owners = new Map<A.SourceFile, Unit>();
  function collect(file: Unit) {
    if (owners.has(file.ast)) return;
    owners.set(file.ast, file);
    for (const dep of file.imports.values()) collect(dep);
  }
  collect(unit);
  const imports = typeImports(unit, unit.imports, owners, contract, (_, msg) => {
    throw Error(msg);
  });
  function add(node: A.AstNode, alias?: string) {
    if (
      node instanceof A.StructDefn ||
      node instanceof A.EnumDefn ||
      node instanceof A.TypeAliasDefn ||
      node instanceof A.TupleDefn ||
      node instanceof A.UnitDefn
    ) {
      if (node.name) types.set(alias ?? node.name.value, node);
    }
  }
  unit.ast.stmts.forEach((s) => add(s));
  for (const [dep, bindings] of imports)
    for (const [alias, name] of bindings) {
      const node = dep.ast.stmts.find((s) => 'name' in s && s.name?.value === name);
      if (node) add(node, alias);
    }
  for (const node of contract.walkDescendants()) add(node);
  for (const [name, ns] of namespaces)
    ns.body.stmts.forEach((s) => {
      if ('name' in s && s.name) add(s, name + '.' + s.name.value);
    });
  return types;
}

export function schemaFor(unit: Unit, features: string[]) {
  const { contract, namespaces } = compose(unit, unit.imports, (msg) => {
    throw Error(msg);
  });
  if (!contract) throw Error('Expected a contract');
  const types = declarations(unit, contract, namespaces);
  const definitions: Record<string, Shape> = Object.create(null);
  const globals: Scope = new Map();

  function record(fields: A.List<A.Param>, scope: Scope): Shape {
    const props = Object.fromEntries(
      fields.map((p) => [p.name.value, parameter(p, scope)])
    );
    const required = fields
      .filter((p) => !p.optional && !nullable(props[p.name.value]))
      .map((p) => p.name.value);
    return object(props, required);
  }
  function nullable(value: Shape): boolean {
    if (value.$ref) {
      const target = definitions[value.$ref.split('/').at(-1)!];
      return !!target?.anyOf?.some((item) => item.type === 'null');
    }
    return !!value.anyOf?.some((item) => item.type === 'null');
  }
  function parameter(p: A.Param, scope: Scope) {
    if (!p.ty) throw Error('Missing type for ' + p.name.value);
    const shape = convert(p.ty, scope);
    return p.optional ? optional(shape) : shape;
  }
  function describe(d: Declaration, scope: Scope): Shape {
    switch (d.$kind) {
      case 'StructDefn':
        return record(d.fields, scope);
      case 'TypeAliasDefn':
        return convert(d.ty, scope);
      case 'UnitDefn':
        return nil;
      case 'TupleDefn':
        return tuple(
          d.elements.map((t) => convert(t, scope)),
          true
        );
      case 'EnumDefn':
        return {
          anyOf: d.variants.map((v) => {
            const name = wire(v.name.value.slice(1));
            if (v instanceof A.EnumVariantTupleDefn)
              return tag(
                name,
                tuple(
                  v.elements.map((t) => convert(t, scope)),
                  true
                )
              );
            if (v instanceof A.EnumVariantStructDefn)
              return tag(name, record(v.fields, scope));
            return { const: name };
          }),
        };
    }
  }
  // Host messages are feature-gated by the generated Cargo manifest. A
  // proposal can store a CosmosMsg without making any host calls itself.
  function host(name: string): Shape {
    const key = 'Host_' + name;
    if (Object.hasOwn(definitions, key)) return ref(key);
    const funds: Shape = { type: 'array', items: builtins.get('Coin')! };
    const init = {
      code_id: integer,
      admin: optional(str),
      label: str,
      msg: str,
      funds,
    };
    const required = ['code_id', 'label', 'msg', 'funds'];
    if (name === 'BankMsg')
      definitions[key] = {
        anyOf: [
          tag('send', object({ to_address: str, amount: funds })),
          tag('burn', object({ amount: funds })),
        ],
      };
    if (name === 'WasmMsg')
      definitions[key] = {
        anyOf: [
          tag('execute', object({ contract_addr: str, msg: str, funds })),
          tag('instantiate', object(init, required)),
          ...(features.includes('cosmwasm_1_2')
            ? [
                tag(
                  'instantiate2',
                  object({ ...init, salt: str }, [...required, 'salt'])
                ),
              ]
            : []),
          tag(
            'migrate',
            object({ contract_addr: str, new_code_id: integer, msg: str })
          ),
          tag('update_admin', object({ contract_addr: str, admin: str })),
          tag('clear_admin', object({ contract_addr: str })),
        ],
      };
    if (name === 'CosmosMsg') {
      if (features.includes('stargate'))
        throw Error('Extended Stargate CosmosMsg variants need custom schemas.');
      definitions[key] = {
        anyOf: [
          tag('bank', host('BankMsg')),
          tag('wasm', host('WasmMsg')),
          tag('custom', object({})),
        ],
      };
    }
    return ref(key);
  }
  function named(name: string, args: Shape[] = []): Shape {
    const decl = types.get(name);
    if (!decl) {
      if (['WasmMsg', 'BankMsg', 'CosmosMsg'].includes(name) && !args.length)
        return host(name);
      const type = builtins.get(name);
      if (type && !args.length) return type;
      throw Error(
        'Unsupported public type ' +
          name +
          '. Declare its CWScript wire representation.'
      );
    }
    if (decl.typeParams.length !== args.length)
      throw Error('Wrong number of type arguments for ' + name);
    if (!/^[a-zA-Z_][a-zA-Z_0-9.]*$/.test(name))
      throw Error('Unsupported type name ' + name);
    if (args.length)
      return describe(decl, new Map(decl.typeParams.map((t, i) => [t.value, args[i]])));
    const key = 'Cws_' + name.replaceAll('.', '$');
    if (!Object.hasOwn(definitions, key)) {
      definitions[key] = {}; // reserve the reference before visiting recursive fields
      definitions[key] = describe(decl, globals);
    }
    return ref(key);
  }
  function convert(t: A.TypeExpr, scope: Scope): Shape {
    switch (t.$kind) {
      case 'GroupedTypeExpr':
        return convert(t.ty, scope);
      case 'OptionTypeExpr':
        return optional(convert(t.ty, scope));
      case 'IdentTypeExpr':
        return named(t.ident.value);
      case 'MemberTypeExpr':
        return named(t.nearestNodeCtx.text);
      case 'TupleTypeExpr':
        return tuple(t.elements.map((e) => convert(e, scope)));
      case 'ArrayTypeExpr': {
        const n = Number(t.size.value.replaceAll('_', ''));
        if (!Number.isSafeInteger(n))
          throw Error('Array size exceeds the safe integer range');
        return { type: 'array', items: convert(t.ty, scope), minItems: n, maxItems: n };
      }
      case 'MapTypeExpr':
        return { type: 'object', additionalProperties: convert(t.valueTy, scope) };
      case 'ParamzdTypeExpr': {
        const args = t.typeArgs.map((e) => convert(e, scope));
        const base = t.ty.nearestNodeCtx.text;
        if (!args.length) return { type: 'array', items: convert(t.ty, scope) };
        if (base === 'List' || base === 'Vec') return { type: 'array', items: args[0] };
        return named(base, args);
      }
      case 'StructDefnTypeExpr':
        return describe(t.structDefn, scope);
      case 'TupleDefnTypeExpr':
        return describe(t.tupleDefn, scope);
      case 'EnumDefnTypeExpr':
        return describe(t.enumDefn, scope);
      case 'UnitDefnTypeExpr':
        return nil;
      case 'TypeVarExpr': {
        const shape = scope.get(t.typeVar.value);
        if (!shape) throw Error('Unbound type parameter ' + t.typeVar.value);
        return shape;
      }
    }
  }
  const execute = new Map<string, Shape>(),
    query = new Map<string, Shape>();
  definitions.InstantiateMsg = object({});
  const inputs = ['InstantiateMsg'];
  for (const s of contract.body.stmts.toArray()) {
    if (s.$kind === 'InstantiateDefn')
      definitions.InstantiateMsg = record(s.params, globals);
    if (s.$kind === 'MigrateDefn') {
      const key = s.host === 'sudo' ? 'SudoMsg' : 'MigrateMsg';
      const fields = new A.List(s.params.filter((p) => !p.name.value.startsWith('$')));
      definitions[key] =
        s.transparent || s.host === 'sudo'
          ? tuple(
              fields.map((p) => parameter(p, globals)),
              true
            )
          : record(fields, globals);
      inputs.push(key);
    }
    if (s.$kind !== 'QueryDefn' && s.$kind !== 'ExecDefn') continue;
    const name = wire(snakeToPascal(s.name.value.slice(1)));
    const group = s.$kind === 'QueryDefn' ? query : execute;
    if (group.has(name)) throw Error('Duplicate wire tag ' + name);
    group.set(
      name,
      s.isTuple
        ? tuple(
            s.params.map((p) => parameter(p, globals)),
            true
          )
        : record(s.params, globals)
    );
    if (s.$kind === 'QueryDefn')
      definitions['Response_' + name] = s.returnTy
        ? convert(s.returnTy, globals)
        : { description: 'The query has no declared result type.' };
  }
  for (const [key, group] of [
    ['ExecuteMsg', execute],
    ['QueryMsg', query],
  ] as const) {
    if (!group.size) continue;
    definitions[key] = {
      anyOf: Array.from(group, ([name, shape]) => tag(name, shape)),
    };
    inputs.push(key);
  }
  return {
    execute,
    query,
    schema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      title: contract.name.value + ' messages',
      definitions,
      anyOf: inputs.map(ref),
    },
  };
}

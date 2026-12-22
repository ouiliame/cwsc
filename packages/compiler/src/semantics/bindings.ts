import * as Ast from '../ast';

// WasmMsg::Instantiate field order/types/defaults
export const WASM_INSTANTIATE_FIELDS: [string, string, string][] = [
  ['admin', 'Option<String>', 'None'],
  ['code_id', 'u64', '0u64'],
  ['msg', 'Binary', 'Binary::default()'],
  ['funds', 'Vec<Coin>', 'vec![]'],
  ['label', 'String', 'String::new()'],
];

export function bindingError(call: Ast.CallExpr): string | undefined {
  const name = call.fn.nearestNodeCtx.text;
  const args = call.args.toArray();
  const method = call.fn instanceof Ast.DotExpr ? call.fn.memberName.value : '';
  const first = args[0]?.value.nearestNodeCtx.text;
  if (
    ['Wasm.#instantiate', 'Wasm.#instantiate2', 'Stargate.#send'].includes(name)
  ) {
    const fields =
      name === 'Stargate.#send'
        ? ['type_url', 'value']
        : WASM_INSTANTIATE_FIELDS.map((f) => f[0]);
    if (name === 'Wasm.#instantiate2') fields.push('salt');
    const seen = new Set<string>();
    for (const [i, arg] of args.entries()) {
      const field = arg.name?.value ?? fields[i];
      if (!fields.includes(field) || seen.has(field))
        return (
          'Invalid or duplicate field ' +
          (field ?? i + 1) +
          ' for ' +
          name +
          (field === 'salt' ? '. A salt requires Wasm.#instantiate2.' : '.')
        );
      seen.add(field);
    }
    for (const field of fields)
      if (!['admin', 'funds'].includes(field) && !seen.has(field))
        return 'Missing ' + field + ' for ' + name;
  }
  if (name === 'Chain.#send' || name === 'Chain.#query') {
    const query = name === 'Chain.#query';
    const ty = call.typeArgs.at(0);
    if (
      args.length !== 1 ||
      call.typeArgs.length !== (query ? 2 : 1) ||
      !(ty instanceof Ast.IdentTypeExpr)
    )
      return query
        ? 'Expected query! Chain.#query[Request, Response](request).'
        : 'Expected exec! Chain.#send[Message](value).';
    const arg = args[0].value;
    if (
      arg instanceof Ast.CallExpr &&
      arg.fn instanceof Ast.DotExpr &&
      arg.fn.memberName.isHashIdent &&
      arg.fn.obj.nearestNodeCtx.text !== ty.ident.value
    )
      return 'Expected a ' + ty.ident.value + ' variant.';
    if (query !== !!call.nearestAncestorOfType(Ast.QueryExpr))
      return query
        ? 'A custom query requires query!.'
        : 'A custom message requires exec!.';
  }
  if (
    ['range', 'keys', 'values', 'prefix', 'at_height'].includes(method) &&
    name.startsWith('$state.')
  ) {
    if (
      (method === 'at_height' && args.length !== 1) ||
      (method === 'prefix' && !args.length)
    )
      return method + ' requires a key or height.';
    if (method !== 'at_height' && args.length > (method === 'prefix' ? 4 : 3))
      return 'Too many range arguments.';
  }
  if (
    ['push', 'insert', 'remove_at'].includes(method) &&
    call.fn instanceof Ast.DotExpr
  ) {
    if (args.length !== (method === 'insert' ? 2 : 1))
      return 'Invalid argument count for ' + method;
    const receiver = call.fn.obj;
    if (receiver instanceof Ast.IdentExpr) {
      const local = call.ancestors.some(
        (parent) =>
          parent instanceof Ast.Block &&
          parent.stmts
            .toArray()
            .some(
              (s) =>
                s instanceof Ast.LetIdentStmt &&
                s.name.value === receiver.ident.value
            )
      );
      if (!local)
        return 'Bind the list to a local variable before mutating it.';
    } else if (!(
      receiver instanceof Ast.DotExpr &&
      receiver.obj.nearestNodeCtx.text === '$state'
    ))
      return 'List mutation needs a local variable or a stored list.';
  }
  if (name.startsWith('Proto.')) {
    if (method === 'join')
      return args.length === 1
        ? undefined
        : 'Proto.join expects a list of binary fields.';
    if (
      !['text', 'uint64', 'bytes', 'read_text', 'read_uint64'].includes(method)
    )
      return 'Unknown protobuf operation.';
    if (
      args.length !== 2 ||
      !first ||
      !/^[1-9][0-9]*$/.test(first) ||
      Number(first) > 536870911 ||
      (Number(first) >= 19000 && Number(first) <= 19999)
    )
      return 'Supply a valid protobuf field number as a decimal literal and one value.';
    if (method.startsWith('read_') !== call.fallible)
      return 'Only protobuf readers require !.';
  }
  if (name === 'SignedDecimal256' && !call.fallible)
    return 'Use SignedDecimal256! to check the signed decimal range.';
  if (name === 'Hex.decode' && !call.fallible)
    return 'Hex.decode! can fail on invalid input.';
  const counts: Record<string, number> = {
    'CW2.get_contract_version': 0,
    'CW2.set_contract_version': 3,
    Uint64: 1,
    sha256: 1,
    SignedDecimal256: 1,
    'Hex.decode': 1,
    'Hex.encode': 1,
    'Timestamp.from_nanos': 1,
    'Timestamp.from_seconds': 1,
    'Expiration.#AtTime': 1,
    'Expiration.#AtHeight': 1,
    'Expiration.#Never': 0,
    'Duration.#Time': 1,
    'Duration.#Height': 1,
    'Dec.percent': 1,
    'Dec.permille': 1,
    'Bank.valid_denom': 1,
    'Bank.#supply': 1,
    'Bank.#all_balances': 1,
    'Wasm.#smart': 2,
    'Wasm.#execute.parse_response': 1,
    'Wasm.#instantiate.parse_response': 1,
    must_pay: 2,
    nonpayable: 1,
    U256: 1,
  };
  if (Object.hasOwn(counts, name) && args.length !== counts[name])
    return name + ' expects ' + counts[name] + ' argument(s).';
  if (/^(Duration|Expiration)\.#/.test(name) && !Object.hasOwn(counts, name))
    return 'Unknown time variant ' + name;
  if (name === 'Wasm.#smart' && call.typeArgs.length !== 1)
    return 'Wasm.#smart requires one response type.';
  if (
    ['must_pay', 'nonpayable'].includes(name) &&
    (first !== '$info' || !call.fallible)
  )
    return name + ' requires ! and $info as its first argument.';
  if (
    method === 'parse_response' &&
    name.startsWith('Wasm.') &&
    first !== '$data'
  )
    return 'A Wasm response decoder requires $data in a success reply.';
  if (
    ['extend', 'shorter'].includes(method) &&
    (args.length !== 1 || !call.fallible)
  )
    return method + ' requires ! and one duration.';
  if (name === 'U128' && call.fallible && args.length !== 1)
    return 'U128! requires one value.';
  if (['after', 'is_expired'].includes(method) && args.length !== 1)
    return method + ' expects a block.';
  if (
    [
      'full_mul',
      'checked_add',
      'checked_mul',
      'checked_sub',
      'checked_div',
      'push',
      'plus_seconds',
      'plus_nanos',
    ].includes(method) &&
    args.length !== 1
  )
    return method + ' expects one argument.';
  if (/^checked_(add|sub|mul|div)$/.test(method) && !call.fallible)
    return method + ' requires ! for arithmetic errors.';
  if (
    name === 'CW2.set_contract_version' &&
    call.nearestAncestorOfType(Ast.QueryDefn)
  )
    return 'A query cannot update CW2 metadata.';
  if (name.startsWith('CW2.') && !call.fallible)
    return 'CW2 storage access requires !.';
  return;
}

// Rust placeholders are short enough to keep preview crates readable. Both
// front ends expand the reason at the original CWScript node.
export function incompleteOutput(reason: string): string {
  const problem =
    'Incomplete Rust output (' +
    reason.replace(/^.*?undefined: /, 'undefined name ') +
    '). ';
  const name = reason.split(' ').at(-1);
  let fix: string;
  if (/\bSubaccountId\b/.test(reason)) {
    fix =
      'CosmWasm 1.5 has no SubaccountId binding. Pass the chain-specific ID as a String parameter instead of calling SubaccountId.default.';
  } else if (/\bExchange\b/.test(reason)) {
    fix =
      'Exchange needs chain-specific bindings. For a Wasm contract, use exec! Wasm.#execute(address, payload) or query! Wasm.#smart[ResultType](address, request).';
  } else if (reason.startsWith('instantiate!')) {
    fix =
      'Use exec! Wasm.#instantiate(code_id=id, msg=serialize!(init), label="child") with the new instance’s required fields.';
  } else if (reason === 'unresolved type Wasm') {
    fix =
      'For an encoded Wasm message, declare msg: Binary and pass it to exec! Wasm.#execute(address, msg).';
  } else if (reason.startsWith('undeclared constant ')) {
    fix =
      name === 'INSTANTIATE_REPLY_ID'
        ? 'Use @reply.success(handler) on the instantiate call and declare reply.success handler() {} to let the compiler assign the ID.'
        : `Declare const ${name} with a literal value or import it from a local file.`;
  } else if (reason.startsWith('unsupported constant')) {
    fix =
      'Assign a literal to the constant or compute the value in a handler with let.';
  } else if (reason.startsWith('conflicting imported type ')) {
    fix = `Rename one ${name} type or give it a distinct alias at the import site.`;
  } else if (
    reason.startsWith('unresolved type ') ||
    reason.startsWith('construct unknown type ')
  ) {
    fix = `Define ${name} or import its declaration in the contract source.`;
  } else if (reason.startsWith('undeclared state field ')) {
    fix = `Check the spelling of $state.${name} or add ${name} with its type to the state block.`;
  } else if (reason.startsWith('map state field ')) {
    fix = `Supply a key, for example $state.${reason.split(' ')[3]}[key].`;
  } else if (reason.startsWith('map key type mismatch')) {
    fix = `Use the key type declared in the state block for ${name}.`;
  } else if (reason.endsWith('undefined: state')) {
    fix = 'Use $state.field to access contract storage.';
  } else if (reason.endsWith('undefined: fail')) {
    fix =
      'Write fail! followed by an error or a message, for example fail! "Invalid input".';
  } else if (reason.includes('undefined:') || reason.includes('undeclared ')) {
    fix =
      'Check the spelling or declare the name with let before using it. Storage fields use $state.field.';
  } else if (reason.startsWith('unresolved reply handler')) {
    const [kind, handler] = name!.split('.');
    fix = `Declare reply.${kind} ${handler}() {} or reference an existing ${kind} handler.`;
  } else if (reason.endsWith('for Wasm.#migrate')) {
    fix =
      'Use exec! Wasm.#migrate(address, new_code_id, encoded_message). A migration takes no funds.';
  } else if (reason.endsWith('for Wasm.#execute')) {
    fix =
      'Use exec! Wasm.#execute(address, encoded_message) with optional funds as the third argument.';
  } else if (reason.startsWith('exec!') || reason.startsWith('send ')) {
    fix =
      'For an external contract, supply its address and encoded message with exec! Wasm.#execute(address, serialize!(request)).';
  } else if (reason.startsWith('query!')) {
    fix =
      'Specify the response type and request with query! Wasm.#smart[ResultType](address, request).';
  } else if (reason.startsWith('parse_response!')) {
    fix =
      'Use Wasm.#instantiate.parse_response!($data) in a success reply for a Wasm instantiation. Other response formats need their own decoder.';
  } else if (
    reason.startsWith('unknown execute handler') ||
    reason.startsWith('delegate_exec!')
  ) {
    fix =
      'Declare an exec handler and use its name in delegate_exec! #handler(...).';
  } else if (
    reason.includes('argument ') ||
    reason.includes('arity mismatch')
  ) {
    fix =
      'Supply each required parameter exactly once, using the names in the declaration.';
  } else if (reason.includes('missing else')) {
    fix = 'Add an else branch that produces the same type as the first branch.';
  } else if (reason.includes('mutable context')) {
    fix =
      'Call the helper from an exec handler or pass read-only $state to a helper that only reads storage.';
  } else if (reason === 'helper fn' || reason.includes('missing a return')) {
    fix = 'Add a return expression with the declared result type.';
  } else {
    fix =
      'Write this operation in Rust or replace it with a supported CWScript expression.';
  }
  return problem + fix;
}

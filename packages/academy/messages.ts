import { exercises } from './data';
import checks from './checks/messages.json' with { type: 'json' };
const lesson = exercises(checks);

const prices = `contract Press {
  state { rate: U128 }

  #instantiate(rate: U128) { $state.rate = rate; }

  query #quote(ink: U128) -> U128 {
    return ink.mul!($state.rate);
  }
}
`;

const proofs = `contract Press {
  state { sheets: U32 }
  error TooMany()

  #instantiate() { $state.sheets = 0; }

  exec #proof(copies: U32) {
    if copies > 3 { fail! TooMany(); }
    $state.sheets += copies;
  }

  query #sheets() -> U32 { return $state.sheets; }
}
`;

const order = `  enum Request { #Proof { copies: U32 } }`;
const send = `    exec! Wasm.#execute($state.press, serialize!(request));`;

export default [
  lesson(
    '16-quote',
    'The price of a print run',
    prices,
    'ink.mul!($state.rate)',
    '$state.rate'
  ),

  lesson(
    '17-smart',
    'A query to another contract',
    `contract Desk {
  state { press: Addr }
  enum Request { #Quote { ink: U128 } }

  #instantiate(press: String) { $state.press = Addr.validate!(press); }

  query #estimate(ink: U128) -> U128 {
    let request = Request.#Quote(ink);
    return query! Wasm.#smart[U128]($state.press, request);
  }
}
`,
    'Request.#Quote(ink)',
    'Request.#Quote(U128(1))',
    { press: prices }
  ),

  lesson(
    '18-queue',
    'A message for the press',
    `contract Desk {
  state { press: Addr }
${order}

  #instantiate(press: String) { $state.press = Addr.validate!(press); }

  exec #order(copies: U32) {
    let request = Request.#Proof(copies);
${send}
  }

  query #press() -> Addr { return $state.press; }
}
`,
    send,
    '    // The request is ready to send.',
    { press: proofs }
  ),

  lesson(
    '19-success',
    'A receipt after success',
    `contract Desk {
  state { press: Addr; receipts: U32 }
${order}

  #instantiate(press: String) {
    $state.press = Addr.validate!(press);
    $state.receipts = 0;
  }

  exec #order(copies: U32) {
    let request = Request.#Proof(copies);
    @reply.success(record)
${send}
  }

  reply.success record() {
    $state.receipts += 1;
  }

  query #receipts() -> U32 { return $state.receipts; }
}
`,
    '    @reply.success(record)\n',
    '',
    { press: proofs }
  ),

  lesson(
    '20-reply',
    'An unchecked error reply',
    `contract Desk {
  state { press: Addr; accepted: Bool }
${order}

  #instantiate(press: String) {
    $state.press = Addr.validate!(press);
    $state.accepted = false;
  }

  exec #order(copies: U32) {
    $state.accepted = true;
    let request = Request.#Proof(copies);
    @reply.error(rejected)
${send}
  }

  reply.error rejected() {
    $state.accepted = false;
  }

  query #accepted() -> Bool { return $state.accepted; }
}
`,
    '  reply.error rejected() {\n    $state.accepted = false;',
    '  reply.error rejected() {\n    // No correction yet.',
    { press: proofs }
  ),
];

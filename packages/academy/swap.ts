import { exercises } from './data';
import checks from './checks/swap.json' with { type: 'json' };
const lesson = exercises(checks);

export const press = `contract Press {
  state { rate: U128 }
  error BadPayment()
  error SoldOut()
  error ZeroRate()

  #instantiate(rate: U128) {
    if rate == 0 { fail! ZeroRate(); }
    $state.rate = rate;
  }

  query #quote(ink: U128) -> U128 {
    return ink.mul!($state.rate);
  }

  exec #swap(buyer: String) {
    if $info.funds.len() != 1 { fail! BadPayment(); }
    let paid = $info.funds[0];
    if paid.denom != "uink" { fail! BadPayment(); }
    let prints = paid.amount.mul!($state.rate);
    let stock = query! Bank.#balance($env.contract.address, "uprint");
    if stock.amount < prints { fail! SoldOut(); }
    let recipient = Addr.validate!(buyer);
    exec! Bank.#send(recipient, [Coin(prints, "uprint")]);
  }
}
`;

const purchase = `    let request = Request.#Swap(String($info.sender));
    exec! Wasm.#execute($state.press, serialize!(request), $info.funds);`;

const simple = `contract Desk {
  state { press: Addr }
  enum Request { #Swap { buyer: String } }

  #instantiate(press: String) { $state.press = Addr.validate!(press); }

  exec #buy() {
${purchase}
  }

  query #press() -> Addr { return $state.press; }
}
`;

const minimum = `    if $info.funds.len() != 1 { fail! BadPayment(); }
    let paid = $info.funds[0];
    if paid.denom != "uink" { fail! BadPayment(); }
    let quote = Request.#Quote(paid.amount);
    let prints = query! Wasm.#smart[U128]($state.press, quote);
    if prints < minimum { fail! BelowMinimum(); }`;

export function swap(receipt = false) {
  const declaration = receipt
    ? '  event Sale(buyer: Addr, ink: U128, prints: U128)\n'
    : '';
  const event = receipt
    ? '    emit Sale($info.sender, paid.amount, prints);\n'
    : '';
  return `contract Desk {
  state { press: Addr; orders: U32 }
  enum Request { #Swap { buyer: String }, #Quote { ink: U128 } }
  error BadPayment()
  error BelowMinimum()
  error SwapFailed()
${declaration}
  #instantiate(press: String) {
    $state.press = Addr.validate!(press);
    $state.orders = 0;
  }

  exec #buy(minimum: U128) {
${minimum}
    $state.orders += 1;
    let request = Request.#Swap(String($info.sender));
${event}    @reply.error(rejected)
    exec! Wasm.#execute($state.press, serialize!(request), $info.funds);
  }

  reply.error rejected() {
    fail! SwapFailed();
  }

  query #orders() -> U32 { return $state.orders; }
}
`;
}

export default [
  lesson(
    '21-stock',
    'Check available stock with a bank query',
    press,
    'stock.amount < prints',
    'stock.amount <= prints'
  ),

  lesson(
    '22-forward',
    'Forward funds to another contract',
    simple,
    'serialize!(request), $info.funds',
    'serialize!(request), []',
    { press }
  ),

  lesson(
    '23-buyer',
    'Pass the buyer’s address to the swap contract',
    simple,
    'String($info.sender)',
    'String($env.contract.address)',
    { press }
  ),

  lesson(
    '24-minimum',
    'Enforce a minimum swap output',
    `contract Desk {
  state { press: Addr }
  enum Request { #Swap { buyer: String }, #Quote { ink: U128 } }
  error BadPayment()
  error BelowMinimum()

  #instantiate(press: String) { $state.press = Addr.validate!(press); }

  exec #buy(minimum: U128) {
${minimum}
${purchase}
  }

  query #press() -> Addr { return $state.press; }
}
`,
    '    if prints < minimum { fail! BelowMinimum(); }\n',
    '',
    { press }
  ),

  lesson(
    '25-atomic',
    'Roll back a failed swap',
    swap(),
    'fail! SwapFailed();',
    '// The desk currently accepts the failed swap.',
    { press }
  ),
];

import { exercises } from './data';
import checks from './checks/ink.json' with { type: 'json' };
const lesson = exercises(checks);

const deposit = `contract Ink {
  state { total: U128 }
  error OneCoin()
  error WrongDenom()

  #instantiate() { $state.total = U128(0); }

  exec #deposit() {
    if $info.funds.len() != 1 { fail! OneCoin(); }
    let paid = $info.funds[0];
    if paid.denom != "uink" { fail! WrongDenom(); }
    $state.total += paid.amount;
  }

  query #total() -> U128 { return $state.total; }
}
`;

const refund = `contract Ink {
  state { credit[Addr]: U128 }
  error BadPayment()
  error NoCredit()

  #instantiate() {}

  exec #deposit() {
    if $info.funds.len() != 1 { fail! BadPayment(); }
    let paid = $info.funds[0];
    if paid.denom != "uink" { fail! BadPayment(); }
    $state.credit[$info.sender] += paid.amount;
  }

  exec #refund() {
    let customer = $info.sender;
    let amount = $state.credit[customer] ?? U128(0);
    if amount == 0 { fail! NoCredit(); }
    $state.credit[customer] = U128(0);
    exec! Bank.#send(customer, [Coin(amount, "uink")]);
  }

  query #credit(customer: Addr) -> U128 {
    return $state.credit[customer] ?? U128(0);
  }
}
`;

export default [
  lesson(
    '11-funds',
    'The coins attached to a call',
    `contract Ink {
  state { deposits: U32 }
  error OneCoin()

  #instantiate() { $state.deposits = 0; }

  exec #deposit() {
    if $info.funds.len() != 1 { fail! OneCoin(); }
    $state.deposits += 1;
  }

  query #deposits() -> U32 { return $state.deposits; }
}
`,
    '!= 1',
    '> 1'
  ),

  lesson(
    '12-denom',
    'The wrong denomination',
    deposit,
    '    if paid.denom != "uink" { fail! WrongDenom(); }\n',
    ''
  ),

  lesson(
    '13-amount',
    'Large amounts in JSON',
    deposit,
    '+= paid.amount',
    '+= U128(1)'
  ),

  lesson(
    '14-bank',
    'A refund to the depositor',
    refund,
    'Bank.#send(customer,',
    'Bank.#send($env.contract.address,'
  ),

  lesson(
    '15-replay',
    'A second refund request',
    refund,
    '    $state.credit[customer] = U128(0);\n',
    ''
  ),
];

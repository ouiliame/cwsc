import { exercises } from './data';
import { press, swap } from './swap';
import checks from './checks/rust.json' with { type: 'json' };
const lesson = exercises(checks);

export default [
  lesson(
    '26-dispatch',
    'Trace execute message dispatch',
    `contract Counter {
  state { count: U32 }

  #instantiate() { $state.count = 0; }

  exec #print_batch(pages: U32, copies: U32) {
    $state.count += pages * copies;
  }

  exec #sample(pages: U32) {
    $state.count += pages;
  }

  query #count() -> U32 { return $state.count; }
}
`,
    'pages * copies',
    'pages + copies'
  ),

  lesson(
    '27-storage',
    'Select the recipient’s storage key',
    `contract Ledger {
  state { gifts[Addr]: U32 }

  #instantiate() {}

  exec #gift(recipient: String, copies: U32) {
    let account = Addr.validate!(recipient);
    $state.gifts[account] += copies;
  }

  query #gifts(customer: Addr) -> U32 {
    return $state.gifts[customer] ?? 0;
  }
}
`,
    'gifts[account]',
    'gifts[$info.sender]'
  ),

  lesson(
    '28-result',
    'Propagate a helper error',
    `contract Counter {
  state { count: U32 }
  error BatchTooLarge()

  #instantiate() { $state.count = 0; }

  fn limit!(copies: U32) -> U32 {
    if copies > 3 { fail! BatchTooLarge(); }
    return copies;
  }

  exec #print(copies: U32) {
    let accepted = limit!(copies);
    $state.count += accepted;
  }

  query #count() -> U32 { return $state.count; }
}
`,
    'limit!(copies);',
    'limit!(copies) ?? 0;'
  ),

  lesson(
    '29-binary',
    'Encode a query result as JSON',
    `contract Press {
  state { rate: U128 }
  struct Quote(ink: U128, prints: U128)

  #instantiate(rate: U128) { $state.rate = rate; }

  query #quote(ink: U128) -> Quote {
    let prints = ink.mul!($state.rate);
    return Quote(ink, prints);
  }
}
`,
    'Quote(ink, prints)',
    'Quote(prints, ink)'
  ),

  lesson(
    '30-event',
    'Verify swap event attributes',
    swap(true),
    'emit Sale($info.sender, paid.amount, prints);',
    'emit Sale($info.sender, paid.amount, minimum);',
    { press }
  ),
];

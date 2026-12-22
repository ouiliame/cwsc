import { exercises } from './data';
import checks from './checks/owner.json' with { type: 'json' };
const lesson = exercises(checks);

const owned = `contract Counter {
  state { owner: Addr; count: U32 }
  error OwnerOnly()

  #instantiate(start: U32) {
    $state.owner = $info.sender;
    $state.count = start;
  }

  exec #reset() {
    if $info.sender != $state.owner { fail! OwnerOnly(); }
    $state.count = 0;
  }

  query #owner() -> Addr { return $state.owner; }
  query #count() -> U32 { return $state.count; }
}
`;

export default [
  lesson(
    '06-sender',
    'Save the sender as owner',
    `contract Counter {
  state { owner: Addr }

  #instantiate() { $state.owner = $info.sender; }
  query #owner() -> Addr { return $state.owner; }
}
`,
    '$info.sender',
    '$env.contract.address'
  ),

  lesson(
    '07-owner',
    'Restrict resets to the owner',
    owned,
    '    if $info.sender != $state.owner { fail! OwnerOnly(); }\n',
    ''
  ),

  lesson(
    '08-zero',
    'Reject decrements when the count is zero',
    `contract Counter {
  state { count: U32 }
  error EmptyRun()

  #instantiate(start: U32) { $state.count = start; }

  exec #cancel() {
    if $state.count > 0 {
      $state.count -= 1;
    } else {
      fail! EmptyRun();
    }
  }

  query #count() -> U32 { return $state.count; }
}
`,
    'fail! EmptyRun();',
    '// A cancellation currently succeeds at zero.'
  ),

  lesson(
    '09-rollback',
    'Roll back a storage update',
    `contract Counter {
  state { count: U32 }
  error RunFull()

  #instantiate() { $state.count = 0; }

  exec #print(copies: U32) {
    $state.count += copies;
    if $state.count > 10 { fail! RunFull(); }
  }

  query #count() -> U32 { return $state.count; }
}
`,
    '$state.count > 10',
    'copies > 10'
  ),

  lesson(
    '10-map',
    'Store counts by sender address',
    `contract Counter {
  state { copies[Addr]: U32 }

  #instantiate() {}

  exec #print(quantity: U32) {
    $state.copies[$info.sender] += quantity;
  }

  query #copies(customer: Addr) -> U32 {
    return $state.copies[customer] ?? 0;
  }
}
`,
    'copies[$info.sender]',
    'copies[$env.contract.address]'
  ),
];

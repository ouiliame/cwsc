# Contract tests

December 22, 2026

`cwsc test` runs CWScript contracts on the [local engine](../engine/README.md). A test can send a message, check who received a payment and inspect the exact line where a rejected call tried to write storage.

The compiler targets **cosmwasm-std 1.5**. The optional Rust comparison runs the generated entry points in cw-multi-test 0.20.1. Both environments run locally. An interpreter step measures work in the interpreter. It cannot predict a chain's gas charge.

These commands run from the repository root.

```sh
bun run cwsc test packages/testing/examples/counter.cwtest.cws
bun run cwsc test packages/testing/examples --filter contracts/lib --coverage --profile
bun run cwsc test packages/testing/examples --rust --seed 20261222
```

Without a path, the runner searches the current directory recursively for `*.cwtest.cws` and `*.cwtest.ts`. An explicit file can end in `.cws` or `.ts`. A failing case or an empty selection returns a nonzero status. TypeScript files run with Bun's normal process permissions. Only trusted test files belong in this command.

## A test in CWScript

A test contract can inherit the handlers it exercises. Each zero-argument `exec #test_*` gets a fresh instance. The runner instantiates with `{}` as `alice` and sends the test message as `alice`.

In a project created with `cwsc new`, this file can live at `tests/count.cwtest.cws`. The test contract stays outside the project's production source directory.

```cws
import { Counter } from "../src/Counter.cws";

contract CountTests extends Counter {
  exec #test_increment() {
    exec! $.#increment();
    exec! $.#check_one();
  }

  exec #check_one() {
    if $state.count != 1 { fail! "Expected one increment"; }
  }
}
```

The host processes queued messages in order, after the test handler returns. A read in `#test_increment` would see the old count. The queued `#check_one` reads the new count. Both self-calls have the contract as sender. The [complete CWScript suite](examples/counter.cwtest.cws) also checks an error reply.

## A test in TypeScript

A TypeScript file exports a suite or an array of suites. The contract path is relative to that file. This example uses the workspace package and the same project layout.

```ts
import { strictEqual } from 'node:assert/strict';
import { suite, test } from '@cwscript/testing';

export default suite('../src/Counter.cws', [
  test('only the owner can reset the counter', t => {
    t.instantiate('alice', { count: 7 });
    t.reject('bob', { reset: {} }, 'Unauthorized');
    strictEqual(t.query({ count: {} }), 7);
    t.execute('alice', { reset: {} });
    strictEqual(t.query({ count: {} }), 0);
  }),
]);
```

The [TypeScript suite](examples/counter.cwtest.ts) includes a state snapshot. The [package tests](examples/packages.cwtest.ts) show how a contract under test can import the local sources of its dependencies. The optional third argument to `suite` maps bare package names to source paths relative to the test. Otherwise the runner reads installed packages from the project's lockfile.

| Context method | Effect |
| --- | --- |
| `t.account(address, coins)` | Sets an initial balance before the first contract call. A coin looks like `{ denom: 'utest', amount: '7' }`. |
| `t.instantiate(sender, msg, funds)` | Creates one instance. Arguments default to `'alice'`, `{}` and `[]`. |
| `t.execute(sender, msg, funds)` | Sends a message and requires success. Funds default to `[]`. |
| `t.query(msg)` | Returns the decoded response. A rejected query fails the test. |
| `t.reject(sender, msg, error, funds)` | Requires an exact rejection message. `rejectInit` uses the same arguments. `rejectQuery(msg, error)` checks a read. |
| `t.advance(seconds)` | Advances one block and adds 5 seconds by default. The initial height is 1. |
| `t.balance(address, denom)` | Returns a native balance as a decimal string. `t.address` and `t.block` expose the instance address and current block. |
| `t.snapshot()` | Returns a detached copy of contract state, balances and block metadata. |
| `t.matchSnapshot(name)` | Checks a fixed test against its saved JSON snapshot. |

`--update` records named snapshots beside each TypeScript file in `*.cwtest.ts.snap.json`. The runner writes them only after all selected tests pass. A filtered update preserves other entries. A review of the JSON diff shows which stored values changed. Generated cases can compare copies from `t.snapshot()` before and after a transaction.

## Properties, fuzzing and invariants

The [library tests](examples/library.cwtest.ts) compare the owner index with a TypeScript map after every insertion, replacement and deletion. They also interpret byte sequences as edits to a hook list.

| Case | Inputs and checks |
| --- | --- |
| `property(name, generator, check)` | Each draw starts with a fresh chain. The callback receives `(t, input)`. |
| `fuzz(name, check, { corpus, maxBytes })` | A byte array comes from fresh draws or edits to a corpus entry. The default maximum is 64 bytes. Mutations include bit flips and insertions. |
| `invariant(name, message, spec)` | `setup(t)` returns a model. The runner calls `check(t, model)` after setup and after every `step(t, model, message)`. Each sequence has 1 to `maxSteps` messages, with a default maximum of 20. |

`gen.int(min, max)` includes both endpoints and favors boundary values. Its default range is 0 through 4294967295. `gen.pick(choices)` selects one value. `gen.record(fields)` combines named generators. `gen.list(item, max, min)` constructs arrays. A custom generator implements `sample(draw)` and `shrink(value)`. Inputs must support structured cloning and JSON display.

Each generated test starts its own random stream with the same seed. Defaults are `--seed 1 --runs 32`. Filtering by a substring of the test name or contract path preserves its draws.

```sh
bun run cwsc test packages/testing/examples --filter 'reverse index' --seed 42 --runs 100
```

After a failure the runner tries shorter sequences and smaller fields on fresh instances. It retains candidates with the same failure signature and stops after at most 512 attempts. The reduced case can still have a smaller equivalent. Failure output includes the original and reduced inputs, a replay command and the last 8 calls with up to 16 steps each. Storage changes show both the attempted write and any rollback.

## Coverage and step counts

`--coverage` shows missed lines and branch outcomes per contract. `--lcov` merges counts across consumers into `coverage/lcov.info`. Locations point to the original source, including inherited declarations.

A line counts when an entry point or statement starts there. Blank lines and continuation lines have no independent count. Branches cover the true and false outcomes of each `if` statement or expression, including an omitted `else`. A predicate that fails before producing a Boolean hits neither arm. Loop iterations and short-circuit operators have no separate branch counter.

The coverage pass inserts probes into the interpreter's in-memory source. It evaluates each predicate once. Probes consume some of the engine's execution budget, which matters near its simulation limit. The Rust compiler always receives the original source.

`--profile` reports calls, total steps, mean steps and the largest call for each handler. A helper's statements count toward its caller. A queued message and its reply get their own rows. Probes, host rollback records and shrink attempts do not count.

## Rust comparison

`--rust` requires Cargo. The runner builds a driver from the generated crates and replays each trial on a fresh cw-multi-test app. It compares query and response data, ordered events, root error text, primary storage and native balances for the accounts observed by the interpreter after each call. It repeats the comparison during shrinking. The first mismatch identifies the call and shows the interpreter trace.

The cache key includes the generated sources and driver. Cargo uses `CARGO_TARGET_DIR` or `.cache/target`. The tests use one instance and the default bank and Wasm modules. The interpreter combines unaliased imports into one source, so declarations must coexist in one namespace. The Rust storage comparison handles string, address and unsigned integer map keys and their tuples. Snapshot history metadata stays private to each backend. The delegation tests check history through public queries. Host error wording can differ, and a difference fails the comparison.

[CosmWasm's migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe the 2.0 changes. In that version, tests that validate or canonicalize addresses need Bech32 inputs. Submessages and replies also gained a `payload` field. These tests use the older 1.5 mock addresses and reply format.

# CWScript engine

The engine executes a CWScript contract in a browser tab or in Bun. It uses the compiler's [parser](../compiler/src/parser/CWScriptParser.ts) and walks the syntax tree directly. A simulated chain keeps the contracts, balances and transaction history in memory.

The target is **cosmwasm-std 1.5**. [CosmWasm 2.0](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) added a payload field to submessages and replies. It also changed address validation in tests to require Bech32 addresses. This engine uses the 1.5 reply format and mock addresses such as `alice`.

## A counter in one tab

The following module runs next to the browser build. The first transaction creates the contract. The second increments its count. Each transaction includes the steps that led to its result.

```js
import { Chain, inspect } from './engine.js';

const source = `contract Counter {
  state { count: U32 }
  #instantiate(start: U32) { $state.count = start; }
  exec #increment() { $state.count += 1; }
  query #count() -> U32 { return $state.count; }
}`;

const chain = new Chain();
const codeId = chain.storeCode(source);
const init = chain.instantiate('alice', codeId, { start: 7 });
if (!init.ok) throw new Error(init.error);

const saved = chain.snapshot();
const tx = chain.execute('bob', init.address, { increment: {} });
if (!tx.ok) throw new Error(tx.error);

const write = tx.trace.find(step => step.diff.length);
console.log(source.slice(write.span.start, write.span.end));
console.log(write.diff[0]); // count changed from 7 to 8
console.log(chain.query(init.address, { count: {} }).data); // 8

chain.restore(saved);
console.log(chain.state(init.address).count); // 7
console.log(inspect(source).handlers.map(h => h.name));
```

## Calls and history

[The public types](api.ts) describe the JSON returned by each call. Methods run synchronously. A UI can run the module in a worker and pass results back with `postMessage`.

| Call | Effect |
| --- | --- |
| `new Chain({ chainId, height, time })` | All fields are optional. The clock starts at 1700000000 Unix seconds and height 1 by default. |
| `account(address, coins)` | Sets the account's starting balances. An unfunded sender needs no setup. |
| `storeCode(source)` | Parses one self-contained source and returns a numeric code ID. `inspect(source)` describes the selected contract without storing it. |
| `instantiate(sender, codeId, msg, { label, funds, admin })` | Creates an instance at an address such as `contract0`. The options object is optional. Without an admin the contract cannot migrate. |
| `execute(sender, address, msg, funds)` | Transfers any attached funds before the handler runs. The funds argument defaults to an empty array. |
| `send(sender, recipient, coins)` | Transfers native coins directly through the bank. |
| `migrate(sender, address, codeId, msg)` | Calls the new code's migration handler against existing storage. The sender must be the admin. |
| `query(address, msg)` | Returns a read-only result with a trace. Queries do not enter the transaction history. |
| `advanceBlock(seconds)` | Advances one block and adds 5 seconds by default. Transactions share a block until the clock advances. |

A coin looks like `{ denom: 'uink', amount: '25' }`. The JSON representation of U128, U256 and Dec uses strings. U64 and Int use numbers within the safe JavaScript range and decimal strings outside it. The engine keeps integer arithmetic in BigInt and checks typed values against their widths. Decimal arithmetic uses 18 fractional places.

`chain.contracts`, `chain.accounts` and `chain.codes` return detached views. The source and storage for a single instance are available through `source(address)` and `state(address)`. A map appears as an object keyed by its entries. Composite keys use JSON arrays encoded as strings.

The history includes account setup, code storage, block advances and transactions. A snapshot is a position in that history. Position 0 is genesis. Restoring a position preserves the later history until the next write creates a new branch.

`Chain.importJSON(chain.exportJSON())` replays the saved commands, including failed transactions, then restores the cursor. The log includes source code and message contents. `chain.replay()` returns a separate chain reconstructed the same way.

## Traces and atomicity

A handler queues outgoing messages. After the handler returns, the chain processes them in order. A smart query runs immediately and sees storage writes made so far. Each submessage starts from the parent's current state.

A failed submessage restores its own changes before an error callback runs. An unhandled failure or a failed reply rolls back the enclosing call. Receipts for failed transactions have empty event and message lists. Their traces retain attempted writes and a rollback step with inverse changes.

The engine assigns IDs to declared replies in source order starting at 1, then to inline replies. As in [the generated dispatcher](../compiler/src/e2e-helpers/cg.ts), the ID selects the handler. The message controls whether the chain calls it on success, on error, always or never. Only a successful result supplies events and binary data.

Each trace step names the contract and handler, records call depth and locals, and lists storage changes, messages and events. A storage path such as `['balances', 'alice']` identifies the changed entry. An absent value appears as null. Lines and columns start at 1. The start and exclusive end offsets use UTF-16, so they work with JavaScript string slicing.

## Scope

This is a local simulator. It has no consensus, gas meter or chain VM. It bounds recursion and execution steps. The compiler and Cargo remain the checks for whether source builds into deployable code.

The interpreter supports items and maps, including snapshots and prefix queries. It reads record and positional enum variants, runs functions and loops, and implements selected numeric methods. It handles native bank sends and burns, balance and supply queries, Wasm calls, replies and compatible storage upgrades. It has no filesystem import resolver. The [TerraSwap test](tests/engine.test.ts) includes the shared record definitions in the source before parsing.

Syntax and setup errors throw `EngineError`. A contract call returns `ok: false` on failure. Unsupported operations such as closures, generic functions, explicit gas limits and unsupported host modules stop execution with a source span. A contract cannot catch an interpreter limitation through an error reply. The engine reports literal failure text and the underlying error for a failed child. Rust can wrap these errors differently.

The [contract bindings](../../docs/contract-bindings.md) describe the host hooks passed to `new Chain(block, bindings)` and the sender-free `chain.sudo(address, message)` entry point. Mock query responses must use the declared wire types. The [adapter tests](../compiler/tests/bindings.test.ts) compare the messages to generated Rust.

## Build and tests

The package uses the root workspace installation, including the same `@noble/hashes` version as CWSimulate. These commands run from `packages/engine`.

```sh
bun run typecheck
bun run test
bun run build
bun run differential
ENGINE_SEED=20261222 bun run differential
```

The build writes a self-contained ES module to `dist/engine.js` and runs Counter against that module. Bun applications can also import `index.ts` directly. A custom browser build needs [the ANTLR aliases](browser-plugin.ts) for the CommonJS imports of `assert` and `util`.

The [differential suite](tests/differential.ts) requires Cargo. It creates fresh crates in an ignored working directory and runs a copy of the [native behavior tests](../compiler/tests/behavior). The [Rust driver](tests/oracle.rs) and interpreter receive the same fixed and seeded messages for Counter, AtomicSwap, CW20Token and CW721Nft. After every operation the suite compares response data, ordered events, root errors, decoded raw storage and native balances.

## Prior work

William Chen's [2023 interpreter](https://github.com/hyperweb-io/cwsc/blob/c467705e24e1ed4361e7ac3fd65dc53b09145500/src/interpreter.ts) used separate mutable and query contexts, scoped bindings and typed access to storage maps. This implementation follows those ideas with the current AST. The [project credits](../../apps/web/src/content/credits/index.mdx) distinguish that work from mconcat's symbolic evaluator and document contributions across the compiler, editors and earlier sites.

# Learn CosmWasm through CWScript

[CWScript Academy](https://cwscript.com/academy/) teaches you to write and test smart contracts, programs that respond to messages on a blockchain. You’ll edit a print shop’s sheet counter in the browser and use the simulated chain to check each change. Later, when a second contract exchanges ink for prints, you’ll trace a purchase through the Rust that CWScript generates.

The course assumes you know functions and JSON. Because all funds and addresses belong to the simulation, you can do the exercises without a wallet or prior experience with blockchains.

**The target is `cosmwasm-std 1.5`.** The [official migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe what changed in 2.0. For example, `SubMsg` and `Reply` gained a `payload` field. Rust lost the direct comparison between `Addr` and `&str`. Tests that validate addresses need Bech32 inputs in 2.x. The short addresses here use the 1.5 test API.

William Chen designed CWScript. The [project credits](../../apps/web/src/content/credits/index.mdx) trace the contributions to the language and tools. CWScript is an independent project and is not affiliated with CosmWasm.

<a name="course-map"></a>

## Academy chapters

Each exercise supplies a complete starting program. You can go straight from the [first counter](lessons/01-first-run.mdx) to a [failed purchase](lessons/25-atomic.mdx) to see how an error reverses changes across two contracts. In the [receipt exercise](lessons/30-event.mdx), the transaction succeeds but the receipt disagrees with the bank balance.

| Lessons | Chapter | Exercise data | Checks |
| --- | --- | --- | --- |
| 1 to 5 | Counter state and messages | [Counter](counter.ts) | [JSON](checks/counter.json) |
| 6 to 10 | Sender addresses and permissions | [Owner](owner.ts) | [JSON](checks/owner.json) |
| 11 to 15 | Deposits and refunds | [Ink](ink.ts) | [JSON](checks/ink.json) |
| 16 to 20 | Cross-contract calls and replies | [Messages](messages.ts) | [JSON](checks/messages.json) |
| 21 to 25 | Atomic swaps | [Swap](swap.ts) | [JSON](checks/swap.json) |
| 26 to 30 | Generated Rust | [Rust](rust.ts) | [JSON](checks/rust.json) |

## Lesson data

[`index.ts`](index.ts) exports `course`, `chapters` and the ordered `lessons` array. Each lesson has a stable `id`, a `title` and an `mdx` path relative to this directory. After the introduction, the lesson file needs a `Task` section followed by a `Hint` section. The final heading names the Rust operation or type described beside the editor. The compiler excerpts in chapter 6 come from the starters.

`starter` and `solution` are complete, editable CWScript sources. [The data helper](data.ts) derives the starter from a single edit to the solution. It rejects an ambiguous edit. `companions` maps names to complete sources for the other contracts in the exercise. Each source compiles separately.

From the repository root, Bun can print the first exercise with its starter and checks.

```sh
bun - <<'TS'
import { lessons } from "./packages/academy";
const lesson = lessons[0];
console.log(lesson.title);
console.log(await Bun.file("packages/academy/" + lesson.mdx).text());
console.log(lesson.starter);
console.log(JSON.stringify(lesson.checks, null, 2));
TS
```

## JSON check format

Each chapter file maps lesson IDs to `checks` objects. The optional `accounts` object supplies starting balances. Each entry in `steps` runs against the state left by the preceding step. A fresh chain starts every attempt.

The first lesson creates a counter, then queries it at the address returned by the simulation.

```json
{
  "steps": [
    {"instantiate": "main", "sender": "alice", "msg": {}, "expect": {"address": "contract0"}},
    {"query": "contract0", "msg": {"count": {}}, "expect": {"data": 10}}
  ]
}
```

The runner registers the learner’s source as `main` and each companion under its name. A single code ID can supply several instances. Both simulators assign `contract0` to the first instance, `contract1` to the second, and so on.

| Action | Input | Expected result |
| --- | --- | --- |
| `instantiate` | Code name, `sender`, `msg` and optional `funds` | Success with the exact `address` |
| `execute` | Contract address, `sender`, `msg` and optional `funds` | `{"ok":true}` or `{"error":"OwnerOnly"}` with the exact contract error name |
| `query` | Contract address and `msg` | Success with structurally equal JSON in `data` |
| `balance` | Address and `denom` | The exact decimal string in `amount` |

`funds` defaults to an empty array. Each coin has the shape `{"denom":"uink","amount":"3"}`. Coin amounts and `U128` values are decimal strings. `U32` values are JSON numbers.

An expected error counts as a passing step. The following checks often inspect balances or state to verify rollback. A successful execute can also require an `event`. Exactly one event must match its `type` and contain all the listed string attributes. The host may supply extra attributes.

```json
{
  "execute": "contract1",
  "sender": "bob",
  "msg": {"buy": {"minimum": "5"}},
  "funds": [{"denom": "uink", "amount": "2"}],
  "expect": {
    "ok": true,
    "event": {
      "type": "wasm-sale",
      "attributes": {"buyer": "bob", "ink": "2", "prints": "6"}
    }
  }
}
```

<a name="replay-the-exercises"></a>

## Run the lesson tests

From the repository root, `bun run --cwd packages/academy test` runs [each JSON sequence](lessons.test.ts) twice with the [interpreter](../engine/index.ts). The solution must satisfy every check. The starter must fail at least one assertion.

<a name="verification-scope"></a>

## Interpreter and Rust test coverage

The command above tests the interpreter. A separate check during course development compiled the sources with `cwsc` and ran the same JSON sequences on the generated Rust entry points with `cw-multi-test 0.20.1` and `cosmwasm-std 1.5.11`. Both checks ran locally.

The shop uses fixed prices and a small set of teaching contracts. It omits production concerns such as inventory replenishment and access to sale proceeds. The [TerraSwap example](../../docs/terraswap.md) covers pricing from reserves.

# Learn CosmWasm through CWScript

A print shop keeps a counter on a simulated blockchain. By the end of the course, one contract takes an order, a second exchanges ink for prints, and you can follow the purchase through the Rust that CWScript generates.

The course assumes you know functions and JSON. All funds and addresses belong to the simulation. You can do the exercises without a wallet or experience with blockchains.

**The target is `cosmwasm-std 1.5`.** The [official migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe what changed in 2.0. For example, `SubMsg` and `Reply` gained a `payload` field. Rust lost the direct comparison between `Addr` and `&str`. Tests that validate addresses need Bech32 inputs in 2.x. The short addresses here use the 1.5 test API.

William Chen designed CWScript. The [project credits](../../apps/web/src/content/credits/index.mdx) trace the contributions to the language and tools. CWScript is an independent project and is not affiliated with CosmWasm.

## Course map

Each chapter has five lessons. Each exercise supplies its own starting program, so you can try a later lesson without copying code from an earlier one. The [first counter](lessons/01-first-run.mdx) introduces storage. The [failed purchase](lessons/25-atomic.mdx) shows how one error can reverse changes across two contracts. The [receipt exercise](lessons/30-event.mdx) traces a discrepancy between the bank balance and the event a customer sees.

| Lessons | Chapter | Exercise data | Checks |
| --- | --- | --- | --- |
| 1 to 5 | A print counter | [Counter](counter.ts) | [JSON](checks/counter.json) |
| 6 to 10 | Customers and permissions | [Owner](owner.ts) | [JSON](checks/owner.json) |
| 11 to 15 | Deposits and refunds | [Ink](ink.ts) | [JSON](checks/ink.json) |
| 16 to 20 | The desk and the press | [Messages](messages.ts) | [JSON](checks/messages.json) |
| 21 to 25 | A swap between two contracts | [Swap](swap.ts) | [JSON](checks/swap.json) |
| 26 to 30 | The generated Rust | [Rust](rust.ts) | [JSON](checks/rust.json) |

## Lesson data

[`index.ts`](index.ts) exports `course`, `chapters` and the ordered `lessons` array. Each lesson has a stable `id` and a `title`. The `mdx` path is relative to this directory. Its introduction precedes the headings `Task`, `Hint` and `What Rust sees`. The compiler excerpts in chapter 6 come from the starters.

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

## Replay the exercises

From the repository root, `bun run --cwd packages/academy test` runs [each JSON sequence](lessons.test.ts) twice with the [interpreter](../engine/index.ts). The solution must satisfy every check. The starter must fail at least one assertion.

## Verification scope

The authoring checks compiled the sources with `cwsc` and ran the same JSON sequences on the generated Rust entry points with `cw-multi-test 0.20.1` and `cosmwasm-std 1.5.11`. The replay above exercises the interpreter directly. Neither run executes a Wasm module on a live chain.

The shop uses fixed prices and a small set of teaching contracts. It omits production concerns such as inventory replenishment and access to sale proceeds. The [TerraSwap example](../../docs/terraswap.md) covers pricing from reserves.

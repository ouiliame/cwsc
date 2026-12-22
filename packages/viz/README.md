# CWSimulate scenario format

A scenario runs CWScript on a fresh local chain and records one transaction per block. Use it to see how a different input changes the same sequence of calls. The [gallery](https://cwscript.com/simulate/) loads the four compiled examples with CWSimulate. The [lending book](scenarios/loans.scenario.json) and [weighted ballot](scenarios/ballot.scenario.json) are small teaching models that run through the interpreter.

## Add a contract to the gallery

Save a file named `scenario.json` or `NAME.scenario.json` beside your port under `contracts/ports/`. The site finds these files at build time. Give each scenario a unique lowercase ID with optional hyphens. The gallery already uses `counter`, `atomic-swap`, `cw20`, `terraswap`, `loans` and `ballot`. Use the ID in a link such as `/simulate/?scenario=example-counter` on the site.

This example expects a copy of the Counter project with the JSON beside its `src` directory. Starting at 4 produces counts of 4 and 5.

```json
{
  "id": "example-counter",
  "title": "Counter",
  "description": "The owner sets the initial count. A second account adds one.",
  "sources": ["src/Counter.cws"],
  "actors": {"alice": [], "bob": []},
  "parameters": {
    "start": {"label":"Initial count", "min":0, "max":20, "step":1, "value":4}
  },
  "steps": [
    {"label":"Create counter", "sender":"alice", "code":1, "msg":{"count":"$start"}},
    {"label":"Increment", "sender":"bob", "address":"contract0", "msg":{"increment":{}}}
  ],
  "metrics": {
    "Count": {"address":"contract0", "query":{"count":{}}}
  },
  "view":"chart"
}
```

## Contract calls

- List sources in code ID order starting at 1. Each path is relative to the JSON file and must resolve to a .cws file under contracts or packages/viz. Use self-contained sources for the interpreter. A single-line named import of a local file with shared declarations can be inlined in full. Avoid aliases, nested imports and duplicate definitions.
- An actor is an account that can send a transaction. Give each actor a starting list of coins, e.g. `[{"denom":"uusd","amount":"5000"}]`. Use the actor name as the literal address. Successful instances get addresses contract0, contract1 and so on, including instances created by contracts.
- A step needs label, sender and msg. Supply code to instantiate or address to execute. Optional funds use the same coin list. To send coins directly, supply address and funds and omit msg. Each step after the first advances one block (5 seconds by default, override with seconds on the step). A rejected call is a recorded step. Later steps still run.
- Parameters are optional integer sliders. Use `"$name"` for a JSON number, `"$name:string"` for a string (coin amounts and U128). The entire value must match. Substitution applies to messages and funds. Use literal initial account balances. Keep values within the slider bounds and use a positive integer step.

## Measurements and views

Metrics are optional named readings. Use `{"address":"contract0","query":{"pool":{}},"path":"assets.0.amount"}` for a numeric query field, `{"address":"contract0","state":"balances.alice"}` for a stored number or `{"address":"alice","denom":"uusd"}` for a native balance. Omit path for a scalar query. A missing reading leaves a gap. Inspect actual query results before picking a path.

The optional `view` is one of `messages`, `storage`, `flow`, `chart`, `amm`, `lending` or `votes`. The last three require the corresponding top-level setting below. Each string in `x`, `y`, `accounts` or `choices` names a metric you defined above. Set the line in the same units as the account health readings. Use the contract's own health query. For an exchange use a constant product pool and label both reserves with their units.

```json
{
  "amm": {"x":"Reserve A","y":"Reserve B"},
  "lending": {"accounts":{"alice":"Alice health","bob":"Bob health"},"line":1},
  "votes": {"choices":{"Yes":"Yes weight","No":"No weight","Abstain":"Abstain weight"}}
}
```

Include only the settings your contract supports. To open at a specific step, set the optional top-level `focus` to its one-based index. The default is the last step. The browser runs port sources through the CWScript interpreter. A scenario cannot establish that a contract will compile or run on a public chain.

From the repository root, run `bun packages/viz/check.ts contracts/ports/YOUR-PORT/scenario.json` to print the receipts and measurements for the default parameters. Check the error text of intentional failures and the final values against your port tests.

## Replay and comparison

The [recorder](index.ts) accepts a new chain and a bundle containing the scenario and its source strings. Only the built-in release scenarios specify `wasm`. Each entry in that list identifies the compiled module for the source at the same index. CWSimulate verifies the binary against its catalog and the loader checks the exact source.

Calling `run()` returns one frame per transaction. A frame contains the receipt and the committed state after that call. When a parameter changes, the recorder restores the snapshot just before the first changed transaction and runs the remaining calls again. Earlier results stay available for comparison.

To plot a field the scenario does not declare, call `series(metric)` after `run()`. The recorder visits the saved snapshots and returns to the original position. The [figures](figures.ts) use floating point for screen coordinates and keep exact strings for the table. A dot in a numeric column marks an unavailable reading.

The transfer view reads attached coins from transactions and child calls. A bank send already emits a transfer event, so it counts once. Token transfers use the events and stored symbols of the bundled token contracts. Other event formats need a corresponding decoder.

Run `bun test packages/viz` at the repository root to check replay against fresh chains. The [browser test](../../apps/web/src/components/simulate/simulate.test.mjs) runs against the built site.

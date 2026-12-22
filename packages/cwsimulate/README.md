# CWSimulate

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../packages/brand/lockup-cosmwasm.svg">
  <img src="../../packages/brand/lockup-cosmwasm-light.svg" width="338" alt="CWScript targets CosmWasm 1.5.">
</picture>

CWSimulate runs compiled CWScript contracts on a test chain in a browser tab or in Node. Each contract is a WebAssembly module. A local host supplies the sender, balances and persistent storage that a chain would normally provide.

The target is **cosmwasm-std 1.5**. A browser loads the same [release binaries](artifacts) as Node. The simulator does not send transactions to a network.

## A counter in Node

These commands build the JavaScript module from the repository root with Node 24 and Bun. The prebuilt examples need no Rust installation.

```sh
bun install --frozen-lockfile
cd packages/cwsimulate
bun run build
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { Chain } from './dist/cwsimulate.js'

const chain = new Chain()
const id = chain.storeCode(readFileSync('artifacts/counter.wasm'))
const init = chain.instantiate('alice', id, { count: 7 })
if (!init.ok) throw Error(init.error)

const before = chain.snapshot()
const tx = chain.execute('bob', init.address, { increment: {} })
if (!tx.ok) throw Error(tx.error)
console.log(chain.query(init.address, { count: {} }).data)  // 8
chain.restore(before)
console.log(chain.query(init.address, { count: {} }).data)  // 7
JS
```

The code ID identifies the binary. Each call to `instantiate` creates an address with separate storage. A query reads that storage without advancing history.

## In a browser

The build puts `cwsimulate.js`, `NOTICE.txt` and `artifacts/` together in `dist/`. A static site can serve that directory from any URL prefix. Each example loads on demand.

```js
import { Chain, inspect, loadExample } from './dist/cwsimulate.js'

const source = await loadExample('counter')
const chain = new Chain()
const id = chain.storeCode(source)
const init = chain.instantiate('alice', id, {})
if (!init.ok) throw Error(init.error)

const tx = chain.execute('bob', init.address, { reset: { count: 9 } })
console.log(tx.error)                              // Unauthorized
console.log(chain.state(init.address).count)       // 0
console.log(inspect(source).name)                  // Counter
```

`loadExample(id, directoryURL?)` verifies the file against its SHA-256 digest and registers the module for the current page. The optional directory URL ends in a slash. `registerExample(bytes, expectedId?)` does the same for bytes already in memory. Both return the original source, which the [interpreter](../engine) also accepts for single-file examples.

The simulator rejects edited source and unknown binaries. Edited CWScript can run through the interpreter. A fresh Wasm build needs the compiler and Cargo.

## Examples

| ID | Source | Behavior exercised |
| --- | --- | --- |
| `counter` | [Counter](../../contracts/examples/counter/src/Counter.cws) | The owner can reset the counter. Other accounts can increment and decrement it. |
| `cw20` | [CW20Token](../../contracts/examples/cw20-token/src/CW20Token.cws) | Transfers, minting and burning change balances and total supply. |
| `cw721` | [CW721Nft](../../contracts/examples/cw721-nft/src/CW721Nft.cws) | Ownership changes preserve the URI. Burning removes a token. |
| `atomic-swap` | [AtomicSwap](../../contracts/examples/atomic-swap/src/AtomicSwap.cws) | The contract accepts one deposit. Its owner can return those funds to the depositor once. |
| `inheritance` | [Inheritance](../../contracts/examples/lang-features/src/Inheritance.cws) | An inherited handler calls the child’s helper. |
| `terraswap-factory`, `terraswap-pair`, `terraswap-token` | [TerraSwap](../../docs/terraswap.md) | The factory creates a pair. The pair creates its share token. Their replies register both addresses. |

The token examples implement subsets of CW20 and CW721. The [shared scenarios](tests/scenarios.mjs) contain the exact JSON messages for each example. Coin amounts and `U128` values use decimal strings. A `U64` uses a JSON number within the safe integer range and a decimal string above it.

## Chain behavior

The simulator uses the [engine’s public types](../engine/api.ts). Once the code is available, all calls are synchronous.

| Operation | Result |
| --- | --- |
| `new Chain({chainId, height, time})` | All options are optional. Time is in seconds. The VM receives nanoseconds. |
| `account(address, coins)`, `balance(address, denom)` | An account can start with test coins. A balance is a decimal string. |
| `storeCode(sourceOrBytes)` | A numeric code ID starting at 1. |
| `instantiate(sender, codeId, msg, {label, admin, funds})` | A transaction with the new instance address on success. The options argument is optional. |
| `execute(sender, address, msg, funds?)`, `send(sender, address, funds)` | A transaction receipt. Failed calls roll back the whole transaction, including nested contracts and bank transfers. |
| `query(address, msg)` | A result with decoded JSON in `data` or the reason for failure in `error`. |
| `state(address)`, `source(address)` | The decoded storage view and matching CWScript source. |
| `advanceBlock(seconds = 5)` | The updated block. Ordinary transactions leave block time unchanged. |
| `snapshot()`, `restore(position)` | Position 0 is genesis. A write after rewinding replaces the later history. |
| `replay()`, `exportJSON()`, `Chain.importJSON(text)` | A replayed chain or its version 1 action log. A new page needs the referenced modules loaded before import. |

The read-only views are `block`, `accounts`, `codes`, `contracts`, `transactions`, `events` and `history`. Results include `ok`, `address`, `data`, `events`, `messages` and `trace`. A failed call includes `error`. Setup errors such as a checksum mismatch throw `EngineError`.

Each trace step covers a Wasm entry point and records the handler’s source range and observed state changes. Rust locals and individual CWScript statements are unavailable at this boundary. For example, a failed transfer can leave a proposed reserve change and a rollback in the trace while the committed reserves stay unchanged.

## Verification

The root Bun dependencies supply the compiler and the interpreter for the comparison tests. After `bun install --frozen-lockfile` at the repository root, the following commands run inside this package.

```sh
bun run build
bun run typecheck
bun run test
bunx playwright-core install chromium
bun run test:browser
```

`bun run test` checks the catalog against the sources and binaries, and runs the bundled module in Node. It also compares receipts and final state with the interpreter and exchanges saved sessions in both directions. The three TerraSwap binaries use shared definitions and run in the Wasm tests only.

The browser test opens a [local page](tests/index.html) under a subpath in headless Chromium. It checks that all eight Wasm files loaded and the scenarios passed. An existing Chromium binary can be selected through `CHROMIUM_PATH` instead of the download. The server closes after the test.

### Release artifacts

```sh
bun run artifacts
bun run verify
(cd artifacts && sha256sum -c SHA256SUMS)
```

The [artifact script](scripts/artifacts.ts) stages a clean copy of the compiler inputs. It runs [the shared Wasm check](../compiler/scripts/check-wasm.ts) with the Rust `wasm32-unknown-unknown` target. The check runs Cargo inside each generated crate so the linker sees the contract’s host imports. The script remaps local paths embedded in Rust panic strings and records only binaries that passed that invocation.

[The catalog](artifacts/catalog.json) pairs each digest with its source and handler metadata. The compiler resolves the original TerraSwap imports for Wasm. The metadata pass preserves source offsets while omitting the shared type import and records its dependency digest separately. Rebuilding under different Rust or crate versions can change the checksums.

## VM scope

The runtime uses [@terran-one/cosmwasm-vm-js 0.2.16](https://github.com/hyperweb-io/cosmwasm-vm-js/tree/fb9a145029709ba572532d08101cce35c301b8ea). Each call gets a fresh instance with the contract’s stored bytes. The adapter allocates UTF-8 messages by byte length and keeps a missing storage key distinct from a failed read.

The historical VM pulls in a deprecated version of `@cosmjs/crypto` at install time. The bundle build checks that it stays out of the runtime.

The host supports the catalog’s bank sends, Wasm calls, smart queries and success replies. Addresses use local test names. There is no gas metering or signing. Unsupported host imports such as signature checks and storage iteration fail if called. No bundled contract exports `migrate`, so migration returns a failed receipt. The tests establish behavior for these fixtures only.

The [official 1.5 to 2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe changes that matter here. CosmWasm 2.0 added `payload` to `SubMsg` and `Reply`. Its tests require valid Bech32 addresses for validation and canonicalization. The migration also changes integer multiplication by decimals to `mul_floor`. This package does not test 2.x.

[Contributors and licenses](HISTORY.md) covers the original Terran One projects and the code used here. CWScript is an independent project and is not affiliated with CosmWasm.

# CWScript compiler status

CWScript generates Rust for **cosmwasm-std 1.5**. The generated manifests select the 1.5 patch series and omit unused host capability markers. The behavior tests use 1.5.11 and cw-multi-test 0.20.1.

The example suite has 35 CWScript source files under `src/` across 9 projects. Two files supply imported definitions. The other 33 produce crates that pass `rustfmt --check` and `cargo check`. Of those, 27 compile without detected placeholders and 6 produce warnings for incomplete output.

All nine example projects include a [local test suite](packages/testing). Run `bun run cwsc test contracts/examples` for ten cases. The Kitchen Sink suite checks a rejected initialization in the interpreter. Its Rust translation remains partial.

Eight examples run against a simulated chain and build as [optimized release Wasm](docs/release.md). The compiler keeps acronyms together in crate names. `CW20Token` produces `cw20-token` and `CW721Nft` produces `cw721-nft`.

The [inheritance example](docs/inheritance.md) shows how an inherited handler calls a child's helper. The [TerraSwap example](docs/terraswap.md) follows a transaction through three contracts.

## Test coverage

The [compiler](packages/compiler/tests/compiler.test.ts) and [composition](packages/compiler/tests/composition.test.ts) tests check diagnostics and compare output. The [contract](packages/compiler/tests/behavior/tests/contracts.rs) and [TerraSwap](packages/compiler/tests/behavior/tests/terraswap.rs) tests send JSON messages to the generated Rust entry points. The [spec runner](packages/compiler/scripts/spec-runner.sh) compiles projects and checks each emitted crate. Rows that name a `.cws` fixture refer to that last check.

| Feature | What the test verifies | Test |
| --- | --- | --- |
| Command line | Version, project creation, checks without file writes and repeat builds | `CLI scaffold, check, build and version` |
| Browser | Identical file contents for six contracts and matching source locations for syntax and interface errors | `built browser module matches CLI files and diagnostics`, `browser and CLI reject an incompatible override before emission` |
| Rust output | Full Counter source, manifest and Cargo configuration | `Counter golden src/lib.rs`, `Counter golden Cargo.toml`, `Counter golden .cargo/config.toml` |
| Invalid input | Duplicate declarations, invalid literals, query restrictions and unresolved names | `compiler rejects invalid contracts at the offending line` |
| Common mistakes | For 20 invalid programs the compiler and interpreter identify the problem and accept the corrected source. | [Diagnostic tests](packages/compiler/tests/diagnostics.test.ts), [repair guide](docs/diagnostics.md) |
| Storage defaults | Missing items, stored zero, optional values, chained lookups, lazy fallbacks and read errors | [Meter fixture](packages/compiler/tests/fixtures/CW20Meter.cws), [Rust driver](packages/compiler/tests/fixtures/meter.rs) |
| Self calls | Both self-call forms queue a message with the contract as sender. Rust and the interpreter agree on the result, literal failures and an error reply. | [Meter comparison](packages/compiler/tests/meter.test.ts) |
| Project errors | An invalid second file prevents writes to the build directory | `failed project leaves no partial crate` |
| Local imports | Direct imports preserve aliases. Named field types resolve relative to the record or inherited handler that uses them. | `local imports respect the path and preserve aliases across compilations`, [Imports.cws](contracts/examples/lang-features/src/Imports.cws) |
| Unsupported operations | All six partial examples fail with source locations and suggested changes unless the caller opts into preview output. | `placeholder diagnostics require explicit opt-in for partial output` |
| Partial examples | New files in the same project still fail on placeholders | `partial output is limited to listed source files` |
| Storage and authorization | Defaults, a supplied owner, increment, decrement, zero guard and owner-only reset | `counter_defaults_and_owner_reset`, `counter_explicit_owner` |
| Bank transfers | A single deposit, denomination checks, owner-authorized refund to the depositor and replay rejection | `atomic_swap_returns_one_deposit` |
| Fungible balances | Repeated transfers, self-transfer, mint authority, supply after mint and burn | `cw20_transfers_mint_and_burn` |
| NFT ownership | Duplicate mint rejection, transfer permissions, URI preservation, removal and token count | `cw721_ownership_and_burn` |
| Events | Positional arguments use declared field names and a deposit emits its amount as text | `named events preserve positional field names`, `atomic_swap_returns_one_deposit` |
| Structs, enums and generics | Rust compilation of constructors, variants and type parameters | [Structs.cws](contracts/examples/lang-features/src/Structs.cws), [Enums.cws](contracts/examples/lang-features/src/Enums.cws), [Functions.cws](contracts/examples/lang-features/src/Functions.cws) |
| Expressions and control flow | Rust compilation of operators, loops, closures and error handling | [Expressions.cws](contracts/examples/lang-features/src/Expressions.cws), [ControlFlow.cws](contracts/examples/lang-features/src/ControlFlow.cws), [ErrorHandling.cws](contracts/examples/lang-features/src/ErrorHandling.cws) |
| Migrations | The administrator migrates one instance directly. That contract then sends `Wasm.#migrate` to a second instance under its control. Both the interpreter and generated Rust return the updated state. | [Meter comparison](packages/compiler/tests/meter.test.ts), [Rust driver](packages/compiler/tests/fixtures/meter.rs) |
| Inheritance | The child initializes parent storage and overrides a helper and reset handler. The inherited execute handler updates an item and a map, emits an event and exposes the result through an inherited query. | `inherited_handlers_and_overrides_share_storage`, [Inheritance.cws](contracts/examples/lang-features/src/Inheritance.cws) |
| Interfaces | The compiler compares parameter lists and results, detects missing handlers, rejects cycles and conflicting requirements, and resolves a shared ancestor once. | [Composition tests](packages/compiler/tests/composition.test.ts), [Interfaces.cws](contracts/examples/lang-features/src/Interfaces.cws) |
| Imported parents | The CLI follows a chain of aliased parents across files and reports errors in the original file. | `CLI resolves inherited contracts in their own source and reports the declaring file` |
| TerraSwap compilation | All three sources compile with placeholder detection enabled and no opaque Rust substitutes. | `TerraSwap builds without placeholder permission or unresolved Rust types` |
| Factory and replies | Pair and token instantiation, reverse lookup, duplicate rejection and mint authority | `factory_creates_one_pair_and_rejects_duplicates` |
| Native liquidity | Initial and proportional deposits, forward and reverse quotes, trades in both directions, partial and full withdrawal | `native_swaps_both_ways_and_withdrawal` |
| Mixed liquidity | Token allowance, failed transfer, bank and token payouts, swap hook and share redemption | `token_swap_hooks_and_failed_transfer_from` |
| Transaction errors | Wrong assets, mismatched funds, deposit and swap slippage, forged withdrawals and unauthorized self-calls leave reserves and balances unchanged. | `wrong_assets_slippage_and_forged_hooks_roll_back` |
| Governance | Timed votes, payment handling, state history, message routing and upgrades run in both the interpreter and generated Rust. | [Contract bindings](docs/contract-bindings.md), [governance tests](packages/compiler/tests/governance.test.ts) |
| Chain adapters | Five local packages compare custom host requests and replies or Stargate bytes with Rust fixtures. Babylon and Sei use proxy checker versions. | [Packages](packages/compiler/bindings), [host tests](packages/compiler/tests/bindings.test.ts) |
| Wasm | Eight release modules import only expected host functions and export the entry points and interface marker. WABT rejects bulk memory in the final bytes. | [check-wasm.ts](packages/compiler/scripts/check-wasm.ts) |

## Limits

Cargo can type-check a Rust `todo!()` expression even though the contract would panic on that path. The compiler rejects detected placeholders by default. Two example projects list six files in `cwsc.allowPlaceholders` to allow inspection of partial output. Each file triggers a warning at the first detected gap. A single warning can cover a file with several incomplete paths.

| Project | File | What remains incomplete |
| --- | --- | --- |
| [lang-features](contracts/examples/lang-features/src) | `Annotations.cws` | The Exchange order and an unspecified external contract lack bindings. |
| lang-features | `CrossContract.cws` | Exchange deposits, queries and reply decoding need chain-specific types. |
| lang-features | `Utilities.cws` | The 1.5 target lacks a binding for `SubaccountId.default`. A caller can supply an ID as a string. |
| [kitchen-sink](contracts/examples/kitchen-sink/src) | `KitchenSink.cws` | `exec! $.#exec_a()` compiles. The sketch’s `instantiate! $()` omits a code ID and the required initializer arguments. An explicit `exec! Wasm.#instantiate(...)` supplies both. |
| kitchen-sink | `TerraswapPair.cws` | The older sketch lacks constants, complete pool queries and payout arguments. |
| kitchen-sink | `TerraswapToken.cws` | The sketch uses `Wasm.ExecMsg` where an encoded payload needs `Binary`. Its marketing and allowance handlers also lack fields and types. |

The [tested TerraSwap project](contracts/examples/terraswap/src) is separate from the kitchen-sink sketches. Its token supports the operations the example uses. The other token examples also cover subsets of CW20 and CW721. AtomicSwap demonstrates a deposit and refund.

The compiler generates one crate per contract source. An explicit export takes precedence over the unique leaf contract. It checks declared interface signatures and selected expression types. Cargo still checks Rust types and ownership. The browser accepts one source string and the [bundled packages](packages/registry/README.md). It cannot load companion files or run Cargo.

The native tests call Rust entry points. [CWSimulate](packages/cwsimulate/README.md) also runs the eight Wasm modules in a local host. Neither test environment establishes production safety.

## CosmWasm 2.x

The compiler targets the older 1.5 API. The [official 1.5 to 2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe changes that affect generated Rust and its tests. In 2.0, `SubMsg` and `Reply` gained a `payload` field. Direct `Addr` comparisons with string slices were removed. Code that multiplies an unsigned integer by a decimal can use `mul_floor`, and tests that validate addresses need valid Bech32 inputs. The migration also replaces `CosmosMsg::Stargate` with `CosmosMsg::Any`. An offline check with a newer VM leaves the generated Rust on 1.5.

## Reproduction

The [development setup](CONTRIBUTING.md) includes Bun, Node.js and Rust with rustfmt. The last command also needs the Rust `wasm32-unknown-unknown` target.

```sh
bun install --frozen-lockfile
bun run check
bun run build
bun run test
bun run spec
bun run test:wasm
```

The [package tests](packages/registry/README.md#registry-pull-requests) check the generated library examples. The [engine comparison](packages/engine/README.md) runs the same transactions through the interpreter and the generated Rust.

```sh
bun packages/registry/verify.ts
bun test --timeout 30000 packages/registry
(cd packages/engine && bun run test && bun run differential)
```

For a single project, `bun run cwsc check contracts/examples/counter` runs the compiler in memory. `bun run cwsc build contracts/examples/counter` writes the crate and prints its manifest path. The [release command](docs/release.md) also optimizes and validates the Wasm before writing its checksum.

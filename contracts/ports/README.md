# CosmWasm contract ports

A port implements selected behavior from an existing Rust contract in CWScript. The [catalog](https://cwscript.com/ports/) links each of the 25 ports to its source revision and explains which messages it handles. Each directory preserves the project's licence and any additional notices.

The compiler targets the older `cosmwasm-std` 1.5 API. [Offline chain checks](../../docs/release.md) cover the compiled WebAssembly. Local tests can supply prices or other responses that normally come from a chain service. A successful local comparison gives no evidence of deployment or endorsement.

## Run the local test suite

Use the [workspace prerequisites](../../CONTRIBUTING.md) with rustfmt, the Rust `wasm32-unknown-unknown` target and Chromium. Set `CHROMIUM_PATH` to the executable if Playwright cannot find it. Cargo needs network access the first time it downloads the locked dependencies.

From a clean checkout, run the following command at the repository root.

```sh
bun run verify
```

This installs the locked JavaScript dependencies, builds the site and runs the workspace tests, including the package registry and scenario tests. The [port suite](test.sh) also runs the saved voting session and native comparisons for DAO DAO, Mars and the classic contracts. The browser tests open every port and exercise its simulated transactions. A rejected call can be the expected result. The site build checks the position of each rejection and verifies that the account balances and contract state stayed unchanged.

## Upstream comparisons

The tests against separate upstream source trees need Git, Python 3, curl and the exact [checker versions](../../docs/release.md#offline-chain-profiles). Some older versions require an older Rust toolchain. Set `CWSC_CHECKERS` to an existing versioned directory to reuse installed binaries. The runner installs missing versions under that directory, which defaults to `.cache/checkers`.

```sh
bun run verify:all
```

This runs the local suite first, then downloads pinned source revisions and runs the additional upstream and release checks. To repeat just the second part, run `bun run test:upstream`. A missing source archive or incompatible compiler can stop this step before it reaches the comparison. The individual project guides list the source and commands for each port.

To check the eight simulator modules against the available local profiles without fetching source archives, run `bun run check:chains` with `CWSC_CHECKERS` set. These files have their own [checksums](../../packages/cwsimulate/artifacts/SHA256SUMS).

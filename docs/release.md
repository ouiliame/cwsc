<a name="release-wasm"></a>

# Release Wasm builds

CWScript generates Rust for **cosmwasm-std 1.5**. The generated crate requests the host capabilities it needs. Even an unused Cargo feature can add a required capability to the Wasm exports.

```sh
bun run cwsc build --release contracts/examples/counter
bun run cwsc check --chain osmosis contracts/examples/counter/build/counter/contract.wasm
```

The first command needs Rust with the `wasm32-unknown-unknown` target. It writes `contract.wasm` and a matching `SHA256SUMS` beside the generated manifest. A plain build prints manifest paths and leaves the Wasm step to the caller. The release command rejects incomplete translations even for examples that permit placeholders.

The second command runs the upstream checker on those bytes. With a source or project path it makes a temporary release first. An ordinary `cwsc check` needs neither Cargo nor a VM checker.

<a name="offline-profiles"></a>

## Offline chain profiles

[The profile table](../packages/compiler/src/cli/chains.json) records the December 22, 2026 snapshot. Each usable row selects the exact checker version, available capabilities and any recorded Wasm limits. A name or chain ID selects the same row. The table includes testnet aliases only when their sampled configurations matched.

For Osmosis, the checker is available through `cargo install cosmwasm-check --locked --version 2.2.12`. For multiple versions, `CWSC_CHECKERS` names a directory with one `<version>/bin/cosmwasm-check` per version. Cargo's `--root` option selects the version directory. Some older versions of Wasmer need an older Rust toolchain to link.

A matched profile uses the public keeper configuration and its Rust VM dependency. A proxy uses a comparison build. Historical and stale profiles describe older configurations. Injective lacks a verified checker configuration. Secret uses a different host and the sampled dYdX application lacks a Wasm contract keeper.

A pass checks a module offline. It establishes neither permission to upload nor successful execution on a network. Sei, for example, has a comparison profile even though new deployments are closed.

<a name="build-checks"></a>

## Wasm instruction checks

Recent Rust toolchains can emit bulk memory operations even when the source never mentions them. The [release step](../packages/compiler/src/cli/release.ts) runs Binaryen 132 with size optimization and LLVM memory copy and fill lowering. WABT 1.0.39 validates the final instruction stream with bulk memory disabled. Bun fetches those pinned tools on first use. Browser Wasm validation alone accepts bulk memory.

`bun run test:wasm` builds the eight simulator examples through this same release command. The test verifies the imports, entry points and digests, then checks that a small module containing `memory.copy` fails. A configured `CWSC_CHECKERS` adds all 23 offline checks. The remaining three rows report the missing configuration explicitly.

## Simulator Wasm artifacts

`bun run --cwd packages/cwsimulate artifacts` runs that build in a clean directory, copies the checked files into the simulator and derives the catalog and checksum list from them. `bun run --cwd packages/cwsimulate verify` checks the catalog against its sources and Wasm. The browser bundle copies the catalog and modules together. Equal digests require the same sources, Cargo dependency versions and Rust toolchain.

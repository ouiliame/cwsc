## CosmWasm 1.5 target

Record 0006 · Decision in source [2023-11-24](https://github.com/ouiliame/cwsc/commit/cce9f0fbf89788adae45e02b9d62be4fb93f9a5b) · Written 2026-12-22 · Reconstructed

The crate generator specified cosmwasm-std 1.5.0. The [December revision](https://github.com/ouiliame/cwsc/commit/060dbed) narrowed the Cargo requirement to `~1.5.0` so dependency resolution stays in the 1.5 series.

A wider range would allow Cargo to select later minor versions. Restricting the range makes the API under test explicit. A chain can still require separate checks for the operations a module imports.

**Contract check.** Inspect the manifest and the resolved version in Cargo.lock separately. For a newer generator, review the [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) before changing either. A manually built submessage would need a payload field.

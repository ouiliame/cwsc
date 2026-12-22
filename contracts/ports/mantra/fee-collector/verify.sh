#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
collector=contracts/ports/mantra/fee-collector
limit=contracts/ports/mantra/transfer-limit
bun run cwsc build --release "$collector"
bun run cwsc build --release "$limit"
bun run cwsc check --chain mantra-1 "$collector/build/fee-collector/contract.wasm"
bun run cwsc check --chain mantra-1 "$limit/build/transfer-limit/contract.wasm"
bash "$collector/tests/upstream.sh"
cargo test --locked --lib --manifest-path "$collector/Cargo.toml"
bun "$collector/tests/fiddle.test.mjs"

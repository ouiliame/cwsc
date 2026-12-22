#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
storage=contracts/ports/babylon/storage
checkpoint=contracts/ports/babylon/checkpoint
bun run cwsc build --release "$storage"
bun run cwsc build --release "$checkpoint"
bun run cwsc check --chain bbn-1 "$storage/build/timestamp-storage/contract.wasm"
bun run cwsc check --chain bbn-1 "$checkpoint/build/checkpoint/contract.wasm"
bash "$storage/tests/upstream.sh"
cargo test --locked --lib --manifest-path "$storage/Cargo.toml"
bun "$storage/tests/fiddle.test.mjs"

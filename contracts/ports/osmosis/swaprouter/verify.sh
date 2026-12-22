#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
p=contracts/ports/osmosis/swaprouter
bash "$p/tests/prepare.sh"
bun run cwsc build "$p"
bun run cwsc build --release "$p/example/PoolOrder.cws"
bun run cwsc check --chain osmosis-1 "$p/example/build/pool-order/contract.wasm"
bun "$p/release.ts"
(cd "$p/osmosis-router" && sha256sum --check SHA256SUMS)
cargo test --manifest-path "$p/build/original/Cargo.toml" --lib
cargo test --manifest-path "$p/tests/Cargo.toml"
bun "$p/tests/fiddle.mjs"

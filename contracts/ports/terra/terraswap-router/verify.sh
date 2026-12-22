#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
port=contracts/ports/terra/terraswap-router
example=contracts/ports/terra/ticket-denom
bun run cwsc build --release "$port"
bun run cwsc build --release "$example"
bun run cwsc check --chain phoenix-1 "$port/build/terraswap-router/contract.wasm"
bun run cwsc check --chain phoenix-1 "$example/build/ticket-denom/contract.wasm"
bash "$port/tests/upstream.sh"
bun "$port/tests/fiddle.test.mjs"

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
p=contracts/ports/neutron/interchain-balance
bun run cwsc build "$p"
bun run cwsc build --release "$p/example/ReportMonitor.cws"
bun run cwsc check --chain neutron-1 "$p/example/build/report-monitor/contract.wasm"
bun "$p/release.ts"
(cd "$p/neutron-balance" && sha256sum --check SHA256SUMS)
bash "$p/tests/upstream.sh"
cargo test --manifest-path "$p/neutron-balance/Cargo.toml" --test balance
bun "$p/tests/fiddle.mjs"

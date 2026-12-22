#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
ports=contracts/ports/classics
for scenario in "$ports"/*/scenario.json; do
  bun run cwsc build "${scenario%/*}"
done
bun "$ports/tests/guides.ts"
bun "$ports/tests/replay.ts"
cargo test --locked --manifest-path "$ports/Cargo.toml"
cargo test --locked --manifest-path "$ports/hub/Cargo.toml"

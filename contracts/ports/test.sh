#!/usr/bin/env bash
# Runs in a checkout with no generated crates. The browser suite exercises
# every catalog entry, including ports that need a simulated chain service.
set -euo pipefail
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"
bun run cwsc test contracts/examples
bun contracts/ports/dao-dao/session.ts
for script in contracts/ports/*/*/{session,fiddle}.ts \
  contracts/ports/*/*/tests/fiddle.test.mjs \
  contracts/ports/{coreum/tickets,neutron/interchain-balance,osmosis/swaprouter,terra-classic/send-to-burn-address}/tests/fiddle.mjs; do
  bun "$script"
done
bun test contracts/ports/credit/tests/scenario.test.ts
for port in dao-dao credit; do
  bun run cwsc build "contracts/ports/$port"
  cargo test --locked --manifest-path "contracts/ports/$port/Cargo.toml"
done
bash contracts/ports/classics/verify.sh
bun contracts/ports/anchor/tests/replay.ts
bun contracts/ports/amm/replay.ts
bun run test:browser

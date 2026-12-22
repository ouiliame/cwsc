#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
port=contracts/ports/injective/atomic-order
example=contracts/ports/injective/market-rules
# Historical v1.20.3 only. See the pinned keeper and VM sources in README.md.
checker=cosmwasm-check
if [[ -n "${CWSC_CHECKERS:-}" ]]; then
  checker="$CWSC_CHECKERS/2.1.6/bin/cosmwasm-check"
fi
if [[ "$("$checker" --version)" != 'Contract checking 2.1.6' ]]; then
  echo 'Injective v1.20.3 requires cosmwasm-check 2.1.6 for this comparison.' >&2
  exit 1
fi
caps=iterator,staking,stargate,cosmwasm_1_1,cosmwasm_1_2,cosmwasm_1_3,cosmwasm_1_4,cosmwasm_2_0,cosmwasm_2_1,injective
bun run cwsc build --release "$port"
bun run cwsc build --release "$example"
echo 'Historical Injective v1.20.3 offline check with cosmwasm-check 2.1.6'
"$checker" --available-capabilities "$caps" \
  "$port/build/atomic-order/contract.wasm" "$example/build/market-rules/contract.wasm"
bash "$port/tests/upstream.sh"
CARGO_PROFILE_DEV_DEBUG=0 cargo test --locked --lib --manifest-path "$port/Cargo.toml"
bun "$port/tests/fiddle.test.mjs" --upstream

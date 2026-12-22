#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
export BUN_INSTALL_CACHE_DIR="${BUN_INSTALL_CACHE_DIR:-$PWD/.cache/bun}" XDG_CACHE_HOME="${XDG_CACHE_HOME:-$PWD/.cache/xdg}"
port=contracts/ports/anchor
source_dir="$port/build/upstream"
# Later revisions return Deprecated for borrow, lock and epoch messages.
rev=e8853fab785cffeb4016a02923a7fd26134f63ad
if [[ ! -d "$source_dir/.git" ]]; then
  git clone --no-checkout https://github.com/Anchor-Protocol/money-market-contracts.git "$source_dir"
fi
(
  cd "$source_dir"
  git checkout --detach "$rev"
  git diff --exit-code "$rev" --
  cmp LICENSE ../../LICENSE
  # The upstream caret requirement now selects an incompatible CW20 version.
  cp ../../tests/upstream.lock Cargo.lock
  cargo test --locked --lib -p moneymarket-market -p moneymarket-overseer \
    -p moneymarket-custody-base -p moneymarket-interest-model \
    -p moneymarket-oracle -p moneymarket-liquidation
)

# Generate the scenario's shared CW20 fixture without writing into the examples.
mkdir -p "$port/build/token/src"
cp contracts/examples/terraswap/src/TerraswapToken.cws "$port/build/token/src/"
echo '{"name":"anchor-test-token","version":"0.1.0"}' > "$port/build/token/cwsproject.json"
bun run cwsc build "$port/build/token"
bun run cwsc build "$port"
bun "$port/tests/replay.ts"
bun test packages/viz -t "anchor.*renders"
cargo test --manifest-path "$port/tests/Cargo.toml" --locked

# Only check the files returned by this build. Ignore stale outputs.
bun run cwsc build --release "$port" > "$port/build/releases"
test "$(wc -l < "$port/build/releases")" -eq 6
while read -r wasm; do
  bun run cwsc check --chain columbus-5 "$wasm"
  bun run cwsc check --chain phoenix-1 "$wasm"
done < "$port/build/releases"

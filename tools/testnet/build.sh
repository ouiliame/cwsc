#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
cache=tools/testnet/.cache
mkdir -p "$cache"
commit=$(git rev-parse HEAD)
: > "$cache/source"
git diff --quiet "$commit" -- packages/compiler || { echo 'Compiler differs from HEAD' >&2; exit 1; }
projects=(examples/counter examples/cw20-token examples/terraswap ports/dao-dao)
git archive "$commit" "${projects[@]/#/contracts/}" | tar -x -C "$cache"
for project in "${projects[@]}"; do
  bun run cwsc build --release "$cache/contracts/$project"
done
git diff --quiet "$commit" -- packages/compiler
for profile in osmo-test-5 coreum-testnet-1 woofnet-6 mantra-1; do
  for file in "$cache"/contracts/*/*/build/*/contract.wasm; do
    bun run cwsc check --chain "$profile" "$file"
  done
done
sha256sum "$cache"/contracts/*/*/build/*/contract.wasm > "$cache/hashes"
echo "$commit" > "$cache/source"

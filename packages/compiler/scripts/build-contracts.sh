#!/usr/bin/env bash
# Native behavior tests and release Wasm checks exercise the same contracts.
set -eu
cd "$(dirname "$0")/.."
for input in counter atomic-swap cw20-token cw721-nft lang-features/src/Inheritance.cws terraswap; do
  bun src/cli.ts build "$@" "../../contracts/examples/$input"
done

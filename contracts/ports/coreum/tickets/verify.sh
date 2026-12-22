#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
p=contracts/ports/coreum/tickets
rev=aaaf4405a8aa797f49b163c3085b4945e361a910
mkdir -p "$p/build/original"
if [[ ! -f "$p/build/source.tar.gz" ]]; then
  curl -fsSL --retry 3 "https://codeload.github.com/Coreum-Labs/coreum_fun-contract/tar.gz/$rev" -o "$p/build/source.tar.gz.part"
  mv "$p/build/source.tar.gz.part" "$p/build/source.tar.gz"
fi
echo "ed12172209e8051463eff2bd2ffdc1c3013e678bc2c5d088d4f2b8b827dd82d2  $p/build/source.tar.gz" | sha256sum --check
tar xzf "$p/build/source.tar.gz" --strip-components=1 -C "$p/build/original"
for file in "$p" "$p/example/RetireUnits.cws"; do
  wasm=$(bun run cwsc build --release "$file")
  bun run cwsc check --chain coreum-mainnet-1 "$wasm"
done
cargo test --manifest-path "$p/tests/Cargo.toml"
bun "$p/tests/fiddle.mjs"

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
p=contracts/ports/terra-classic/send-to-burn-address
rev=b36a37ced54346084c46eea6049bdaef10098f43
mkdir -p "$p/build/original"
if [[ ! -f "$p/build/source.tar.gz" ]]; then
  curl -fsSL --retry 3 "https://codeload.github.com/classic-terra/cosmwasm-contracts/tar.gz/$rev" -o "$p/build/source.tar.gz.part"
  mv "$p/build/source.tar.gz.part" "$p/build/source.tar.gz"
fi
echo "b55da1d9aa910134d72be194d43aa1ed7c9685e0a4d276015d18a77a144503e1  $p/build/source.tar.gz" | sha256sum --check
tar xzf "$p/build/source.tar.gz" --strip-components=1 -C "$p/build/original"
cargo test --manifest-path "$p/build/original/Cargo.toml" --locked -p send-to-burn-address --lib
for file in "$p" "$p/example/TaxPreview.cws"; do
  wasm=$(bun run cwsc build --release "$file")
  bun run cwsc check --chain columbus-5 "$wasm"
done
cargo test --manifest-path "$p/tests/Cargo.toml"
bun "$p/tests/fiddle.mjs"

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/upstream
commit=1698174796bbc09901dae7cc1848d1b9561f2253
archive="build/$commit.tar.gz"
if [[ ! -f "$archive" ]]; then
  curl -fsSL "https://codeload.github.com/MANTRA-Chain/mantra-dex/tar.gz/$commit" -o "$archive.part"
  mv "$archive.part" "$archive"
fi
echo "d819890285de001a5c91966798c56c91427c7425f5ecbfb0c0167387505b6658  $archive" | shasum -a 256 -c -
tar -xzf "$archive" --strip-components=1 -C build/upstream
# Keep the upstream 2.x request constructors and assertions. Only the host
# version, Addr wrapper and target entry points differ for the port.
sed -e 's/use cosmwasm_std::/use cw15::/' \
    -e 's/use cw_multi_test::{App, Contract, ContractWrapper, Executor, IntoBech32};/use test15::{App, Contract, ContractWrapper, Executor}; use cw_multi_test::IntoBech32;/' \
    -e 's/fee_collector::contract::/generated::fee_collector::contract::/g' \
    -e 's/= "\([^"]*\)".into_bech32();/= cw15::Addr::unchecked("\1".into_bech32().as_str());/' \
    build/upstream/contracts/fee-collector/tests/integration.rs > build/translated.rs
grep -q 'generated::fee_collector::contract::execute' build/translated.rs

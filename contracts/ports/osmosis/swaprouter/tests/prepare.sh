#!/usr/bin/env bash
# Fetch the Rust source and test declarations, never a prebuilt Wasm file.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=6972bfd827607b0bb3a54b8295a7e5edf0592a72
base=https://raw.githubusercontent.com/osmosis-labs/osmosis/$rev/cosmwasm/contracts/swaprouter
mkdir -p build/{reference,original}
while read -r digest file; do
  dest="build/original/$file"
  if [[ ! -f "$dest" ]]; then
    curl --create-dirs --fail --silent --show-error --location --retry 3 "$base/$file" -o "$dest.part"
    mv "$dest.part" "$dest"
  fi
done < tests/source.sha256
(cd build/original && sha256sum --check ../../tests/source.sha256)
cp tests/upstream.toml build/original/Cargo.toml
# A second manifest permits linking the same source into the 1.5 test host.
sed -e 's/=1.4.4/~1.5.0/g' -e 's/=1.1.0/1.1.0/' -e 's/=1.1.1/1.1.1/' tests/upstream.toml > build/reference/Cargo.toml
cp -R build/original/src build/reference/
# Reuse every case, replacing only the test-tube runner and error envelope.
for suite in set_route swap; do
  sed -n "/^test_${suite}!(/,/^);/p" "build/original/tests/${suite}_test.rs" > "build/$suite.rs"
done
test "$(grep -c '^test_set_route!' build/set_route.rs)" = 9
test "$(grep -c '^test_swap!' build/swap.rs)" = 6

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
cd build
fetch() {
  local project=$1 rev=$2 hash=$3
  if [[ ! -f "$project.tar.gz" ]]; then
    curl -fsSL --retry 3 "https://codeload.github.com/neutron-org/$project/tar.gz/$rev" -o "$project.tar.gz.part"
    mv "$project.tar.gz.part" "$project.tar.gz"
  fi
  echo "$hash  $project.tar.gz" | sha256sum --check
  mkdir -p "$project"
  tar -xzf "$project.tar.gz" --strip-components=1 -C "$project"
}
fetch neutron-sdk 82b2e86786618a35bcc7678670dbc4bfc7c95bc6 7b368fc6b6ca14b853b60d1e328927453f53ebf756a749093e0d459cc6979cd5
# The SDK lockfile pins the git dependency to this revision.
fetch neutron-std b0bb1c99eff87c24a14e55e67aa83079799310f1 05f069c65323344ff99fb43b92d2778e8b71b022e011d51781eeb3efa87728f4
sed -i '/^neutron-std = /cneutron-std = { path = "../neutron-std/packages/neutron-std" }' neutron-sdk/Cargo.toml
sed -i '/^source = "git+https:\/\/github.com\/neutron-org\/neutron-std/d' neutron-sdk/Cargo.lock
cat ../tests/capture.rs >> neutron-sdk/contracts/neutron_interchain_queries/src/testing/tests.rs
export BALANCE_FIXTURES=$PWD/fixtures.json
CARGO_PROFILE_TEST_DEBUG=0 cargo test --manifest-path neutron-sdk/Cargo.toml --locked -p neutron_interchain_queries --lib test_query_balance

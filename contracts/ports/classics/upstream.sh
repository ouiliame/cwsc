#!/usr/bin/env bash
# Run the original Rust tests in fresh archives. All edits are to disposable Cargo manifests.
set -euo pipefail
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/../../../.cache/target}"
mkdir -p build hub/build
fetch_source() {
  local project=$1 revision=$2 parent=$3
  local dest
  dest=$(mktemp -d "$parent/${project##*/}.XXXXXXXX")
  echo "Testing $project at $revision" >&2
  curl --fail --silent --show-error --location --retry 2 \
    "https://codeload.github.com/$project/tar.gz/$revision" |
    tar -xz -C "$dest" --strip-components=1
  printf '%s\n' "$dest"
}
# The applicable license can be in a package directory, as it is for ICNS.
check_license() {
  local src=$1 port=$2
  cmp "$src/LICENSE" "$port/LICENSE"
  if [[ -f "$src/NOTICE" ]]; then
    # Withhold contact addresses while keeping the names and copyright text.
    sed -E 's/ <[^>]+@[^>]+>//' "$src/NOTICE" | cmp - "$port/NOTICE"
  fi
}
# Cargo exits successfully when a test filter selects nothing.
run_suite() {
  local log
  log=$(mktemp build/suite.XXXXXXXX)
  cargo test --lib "$@" | tee "$log"
  grep -Eq 'test result: ok\. [1-9][0-9]* passed' "$log"
}
case "${1:-all}" in
  all|cw-plus|dao|market|mirror|lottery|names|hub) ;;
  *) echo 'Choose cw-plus, dao, market, mirror, lottery, names, hub or all.' >&2; exit 2 ;;
esac
for suite in cw-plus dao market mirror lottery names hub; do
  if [[ ${1:-all} != all && $1 != "$suite" ]]; then continue; fi
  case "$suite" in
    cw-plus)
      src=$(fetch_source CosmWasm/cw-plus d33824679d5b91ca0b4615a8dede7e0028947486 build)
      check_license "$src" cw3
      check_license "$src" cw4
      run_suite --manifest-path "$src/Cargo.toml" -p cw3-fixed-multisig -p cw4-group
      ;;
    dao)
      src=$(fetch_source DA0-DA0/dao-contracts 92c44e593e6a0677a437e028514ce207efbd4d66 build)
      check_license "$src" cw20-stake
      check_license "$src" stream
      # dao-testing declares the optional Go chain harness even for Rust-only tests.
      sed -i.bak '/^osmosis-test-tube = /d' "$src/packages/dao-testing/Cargo.toml"
      run_suite --manifest-path "$src/Cargo.toml" -p cw20-stake@2.7.1 test_auto_compounding_staking
      run_suite --manifest-path "$src/Cargo.toml" -p cw-vesting test_distribute_
      ;;
    market)
      src=$(fetch_source disperze/cw-contracts 4e714808835a7dc8af4c5868c3fcf93a69dbf893 build)
      check_license "$src" market
      run_suite --manifest-path "$src/Cargo.toml" -p cw-dsp-nft-market
      ;;
    mirror)
      src=$(fetch_source Mirror-Protocol/mirror-contracts 56cc6946b9457293ede6aa0feb296ee1d16f6974 build)
      check_license "$src" mirror
      grep -A4 '^Copyright 2020 Mirror Protocol' "$src/README.md" | cmp - mirror/NOTICE
      # Keep the 0.16-era asset types and omit unrelated workspace members.
      sed -i.bak 's@"packages/\*", "contracts/\*"@"packages/mirror_protocol", "contracts/mirror_mint"@' "$src/Cargo.toml"
      sed -i.bak 's/terraswap = "2.4.0"/terraswap = "=2.4.0"/' "$src/contracts/mirror_mint/Cargo.toml"
      run_suite --manifest-path "$src/Cargo.toml" -p mirror-mint positions_test::open_position
      ;;
    lottery)
      src=$(fetch_source LoTerra/loterra-contract e0b7a86b670ec429c783e0beb16b5f144ff1d980 build)
      check_license "$src" lottery
      run_suite --manifest-path "$src/Cargo.toml" --locked register
      ;;
    names)
      src=$(fetch_source icns-xyz/icns a8ff699de102e79b3c37f41a932c722d37cab36b build)
      check_license "$src/contracts/icns-resolver" names
      run_suite --manifest-path "$src/Cargo.toml" -p icns-resolver -- \
        tests::query::query_address tests::query::query_admins tests::primary_name:: \
        tests::remove_record:: tests::authorization::only_admin_can_set_record --skip query_address_by_icns
      ;;
    hub)
      src=$(fetch_source erisprotocol/contracts-terra ad7c0cfd9067d99300da67679ba02306f1a3af40 hub/build)
      check_license "$src" hub
      # The upstream workspace comments out the hub. Select its package here.
      sed -i.bak '/^members = \[/,/^\]/c\
members = ["contracts/hub"]
' "$src/Cargo.toml"
      run_suite --manifest-path "$src/Cargo.toml" -p eris-staking-hub -- tests_uniform::bonding tests_uniform::queuing_unbond
      ;;
  esac
done

#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/../../.cache/target}"
bash scripts/build-contracts.sh
cargo test --locked --manifest-path tests/behavior/Cargo.toml

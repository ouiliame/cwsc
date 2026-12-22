#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$(cd ../../.. && pwd)/.cache/target}"
export CARGO_PROFILE_TEST_DEBUG=0
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-2}"
rev=216e0a83140f9fed7927d4db8c3997113a79bda4
(cd ../../.. && bun run cwsc build contracts/ports/credit)
mkdir -p build
if [[ ! -d build/mars/.git ]]; then
  git clone --no-checkout --single-branch https://github.com/davidwoood/contracts.git build/mars
fi
src=$(mktemp -d "$PWD/build/mars-test.XXXXXXXX")
trap 'rm -rf -- "$src"' EXIT
git -C build/mars archive "$rev" | tar -x -C "$src"
cmp LICENSE "$src/LICENSE"
cd "$src"

# The original Git remotes are unavailable. Keep both locked commit hashes.
python3 - <<'PY'
from pathlib import Path
rev = "13fcc446fe687dfb8f08ffacd57b1ab6ad6cfcc9"
for name in ["Cargo.toml", "contracts/incentives/Cargo.toml", "Cargo.lock"]:
    p = Path(name)
    text = p.read_text().replace("mars-protocol/cw-plus-plus", "larry0x/cw-plus-plus")
    text = text.replace('mars-protocol/red-bank", tag = "v1.0.0"', f'oraidex/red-bank", rev = "{rev}"')
    text = text.replace("mars-protocol/red-bank?tag=v1.0.0", f"oraidex/red-bank?rev={rev}")
    p.write_text(text)
PY
cargo test --locked -p mars-types -p mars-interest-rate -p mars-health -p mars-red-bank \
  -p mars-credit-manager -p mars-params -p mars-oracle-osmosis --lib --tests
python3 ../../tests/upstream/replay.py

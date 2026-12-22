#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/upstream
commit=0765e9144ebf20da97387a20c9f87d754dc17a34
archive="build/$commit.tar.gz"
if [[ ! -f "$archive" ]]; then
  curl -fsSL "https://codeload.github.com/terraswap/terraswap/tar.gz/$commit" -o "$archive.part"
  mv "$archive.part" "$archive"
fi
echo "9837540faf31c2ace6538451a7ca5011d291d1ab65f8aeec65232f2d7f9aa632  $archive" | shasum -a 256 -c -
tar -xzf "$archive" --strip-components=1 -C build/upstream
src=build/upstream/contracts/terraswap_router/src
# Only the import of the entry points changes. Keep expected bytes intact.
sed 's/use crate::contract::/use crate::port::/' "$src/testing/tests.rs" > build/port_tests.rs
grep -q 'use crate::port::' build/port_tests.rs
sed -n '/^#\[test\]/,/^}/p' "$src/contract.rs" > build/validation.rs
grep -q 'fn test_invalid_operations' build/validation.rs
cargo test --locked --lib

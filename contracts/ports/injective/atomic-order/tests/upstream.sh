#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/upstream
commit=54c7f4f10b65ffae5b720fc3a6c7efd4bf2feb0f
archive="build/$commit.tar.gz"
if [[ ! -f "$archive" ]]; then
  curl -fsSL "https://codeload.github.com/InjectiveLabs/cw-injective/tar.gz/$commit" -o "$archive.part"
  mv "$archive.part" "$archive"
fi
echo "2c14aa266f9f35293f52e799d6753bca051b918310afaab62db247764cfb15f1  $archive" | shasum -a 256 -c -
tar -xzf "$archive" --strip-components=1 -C build/upstream
# Reuse the pinned dependencies, order assertions and protobuf fixture.
sed -e 's/use crate::contract::/use crate::port::/' -e 's/^fn test_deps/pub(super) fn test_deps/' \
  build/upstream/contracts/atomic-order-example/src/tests.rs > build/translated.rs
grep -q 'use crate::port::' build/translated.rs

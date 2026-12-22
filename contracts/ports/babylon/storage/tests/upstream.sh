#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
fetch() {
  local name=$1 commit=$2 digest=$3 archive="build/$2.tar.gz"
  mkdir -p "build/$name"
  if [[ ! -f "$archive" ]]; then
    curl -fsSL "https://codeload.github.com/babylonlabs-io/$name/tar.gz/$commit" -o "$archive.part"
    mv "$archive.part" "$archive"
  fi
  echo "$digest  $archive" | shasum -a 256 -c -
  tar -xzf "$archive" --strip-components=1 -C "build/$name"
}
fetch storage-contract 98af2c055bd907df94e5896ab63accd15eecdd26 b7c43162b0c1b4072bb0c92bc46a4977ae850417336588d85e8920476f580159
fetch bindings 1d38d4e5ab51a8f31db68521b76c0efca52f3cb0 c7319a9855648f458ee4015671a3de78a5957ed729f3355c3bdad11b69e3b26f
# Resolve the exact revision recorded in the original Cargo.lock from the archive.
sed 's|^babylon-bindings = .*|babylon-bindings = { path = "../bindings/packages/bindings" }|' \
  build/storage-contract/Cargo.toml > build/storage-contract/local.toml
mv build/storage-contract/local.toml build/storage-contract/Cargo.toml

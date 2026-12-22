#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
ports=contracts/ports/classics

# Derive the list from the same profiles the CLI uses. Allow a single chain
# for developers who have only that checker installed.
if (( $# == 0 )); then
  profiles=$(bun -e '
    import { chains } from "./packages/compiler/src/cli/release";
    for (const chain of chains) if (chain.scope === "matched") console.log(chain.id);
  ')
  test -n "$profiles"
  while IFS= read -r profile; do
    set -- "$@" "$profile"
  done <<< "$profiles"
fi

for scenario in "$ports"/*/scenario.json; do
  # Use only the paths from this build. A renamed contract can leave an old Wasm behind.
  log=$(bun run cwsc build --release "${scenario%/*}")
  printf '%s\n' "$log"
  modules=$(printf '%s\n' "$log" | grep -E '^contracts/.*/contract\.wasm$')
  while IFS= read -r wasm; do
    for profile in "$@"; do
      bun run cwsc check --chain "$profile" "$wasm"
    done
  done <<< "$modules"
done

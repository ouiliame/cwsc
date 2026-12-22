#!/usr/bin/env bash
# Usage: scripts/spec-runner.sh [project-filter]
set -eu
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/../../.cache/target}"
filter="${1:-}"
projects=0
sources=0
crates=0
failures=0

for config in ../../contracts/examples/*/cwsproject.json; do
  project="${config%/*}"
  [[ "${project##*/}" == *"$filter"* ]] || continue
  projects=$((projects + 1))
  # Only check manifests returned by this invocation. An old build directory
  # can contain crates whose sources have been renamed or deleted.
  if ! manifests="$(bun src/cli.ts build "$project")" || [[ -z "$manifests" ]]; then
    echo "FAIL cwsc   $project"
    failures=$((failures + 1))
    continue
  fi
  count="$(find "$project/src" -type f -name '*.cws' | wc -l)"
  sources=$((sources + count))
  echo "pass cwsc   $project ($count sources)"
  while IFS= read -r manifest; do
    if rustfmt --edition 2021 --check "${manifest%/*}/src/lib.rs" && \
       cargo check --manifest-path "$manifest" --quiet; then
      echo "pass cargo  $manifest"
      crates=$((crates + 1))
    else
      echo "FAIL crate  $manifest"
      failures=$((failures + 1))
    fi
  done <<< "$manifests"
done

echo "$projects projects, $sources sources compiled, $crates crates checked, $failures failures"
[[ "$projects" -gt 0 && "$failures" -eq 0 ]]

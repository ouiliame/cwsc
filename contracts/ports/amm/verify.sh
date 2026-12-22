#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
lane=contracts/ports/amm
astro=$lane/astroport
terra=$lane/terraswap
profiles=(phoenix-1 osmosis-1 neutron-1)
case ${1:-} in
  --all-profiles)
    # A row without a checker version cannot support an offline claim.
    ids=$(python3 -c 'import json
with open("packages/compiler/src/cli/chains.json") as f:
    print(*(p["id"] for p in json.load(f) if p.get("version")))')
    test -n "$ids"
    read -r -a profiles <<< "$ids"
    ;;
  --native|"") ;;
  *) echo "Usage: $0 [--native|--all-profiles]" >&2; exit 2 ;;
esac

# Both comparisons use a verified source archive under the project's ignored
# build directory. The TerraSwap script also stages the shared router there.
python3 "$astro/tests/upstream.py"
python3 "$terra/tests/upstream.py"
for project in "$astro" "$terra" "$terra/build/router"; do
  if [[ ${1:-} == --native ]]; then
    bun run cwsc build "$project"
    continue
  fi
  modules=$(bun run cwsc build --release "$project")
  test -n "$modules"
  # Check just the artifacts returned by this build, even after a rename.
  while IFS= read -r module; do
    for chain in "${profiles[@]}"; do
      bun run cwsc check --chain "$chain" "$module"
    done
  done <<< "$modules"
done
for project in "$astro" "$terra"; do
  cargo test --locked --lib --manifest-path "$project/Cargo.toml"
done
bun "$lane/replay.ts"

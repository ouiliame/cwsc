#!/usr/bin/env bash
# Additional source archive comparisons and version-specific release checks.
set -euo pipefail
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cache/target}"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"
export CWSC_CHECKERS="${CWSC_CHECKERS:-$PWD/.cache/checkers}"
for version in $(bun -e 'console.log([...new Set(require("./packages/compiler/src/cli/chains.json").map(p=>p.version).filter(Boolean)), "2.1.6"].join(" "))'); do
  if [[ ! -x "$CWSC_CHECKERS/$version/bin/cosmwasm-check" ]]; then
    cargo install cosmwasm-check --locked --version "$version" --root "$CWSC_CHECKERS/$version"
  fi
done
bun run check:chains
# Check the modules from this invocation. Old build directories may contain
# output from a contract that no longer exists.
for port in dao-dao credit; do
  modules=$(bun run cwsc build --release "contracts/ports/$port")
  PORT="$port" MODULES="$modules" bun -e '
    import { chains, checkChain } from "./packages/compiler/src/cli/release";
    const paths = process.env.MODULES.trim().split("\n");
    if (paths.length !== 4) throw Error("Expected four release modules for " + process.env.PORT);
    for (const profile of chains)
      if (profile.version && (process.env.PORT === "dao-dao" || profile.scope === "matched"))
        checkChain(profile, paths);
  '
done
bash contracts/ports/anchor/verify.sh
bash contracts/ports/amm/verify.sh --all-profiles
for script in contracts/ports/*/*/verify.sh; do
  bash "$script"
done
for script in contracts/ports/*/*/{test,verify}.ts; do
  bun "$script"
done
bash contracts/ports/classics/upstream.sh
profiles=$(bun -e 'for (const p of require("./packages/compiler/src/cli/chains.json")) if (p.version) console.log(p.id)')
mapfile -t profile_ids <<< "$profiles"
bash contracts/ports/classics/release.sh "${profile_ids[@]}"
bash contracts/ports/credit/verify-upstream.sh

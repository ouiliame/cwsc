## Incomplete Rust output diagnostics

Record 0014 · Decision in source [2026-12-21](https://github.com/ouiliame/cwsc/commit/060dbed8b997737a40fcc88cd942e31e169b3090) · Written 2026-12-22 · Reconstructed

The compiler normally withholds the crate if it detects a placeholder. Some historical examples explicitly request partial translation, in which case a diagnostic identifies unfinished work.

Keeping every example buildable without a warning would make it easy to confuse a successful Rust type check with a working handler. Rejecting all incomplete examples would also prevent inspection of the translated portions. The exception belongs to the project that needs it.

**Contract check.** Compare the placeholder warnings in the [example suite](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/scripts/spec-runner.sh) with the [release build](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/src/cli/release.ts). Release builds must reject incomplete output.

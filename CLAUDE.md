# CWScript compiler

CWScript translates a `.cws` contract to a Rust crate for cosmwasm-std 1.5. [STATUS.md](STATUS.md) defines the verified scope. The language design includes proposals beyond the current implementation.

## Development commands

```sh
bun install --frozen-lockfile
bun run check
bun run build
bun run cwsc check contracts/examples/counter
bun run cwsc build contracts/examples/counter
bun run test
bun run spec
bun run test:wasm
```

The spec runner requires Cargo and rustfmt. It accepts a project filter such as `bun run spec lang-features`. The Wasm check needs the Rust `wasm32-unknown-unknown` target. The scripts share `CARGO_TARGET_DIR` and default to `.cache/target`.

## Compiler changes

- Syntax belongs in `packages/compiler/grammar/*.g4`. Java is required for `bun run antlr` to regenerate `packages/compiler/src/grammar`. Generated parser files should never be edited by hand.
- [The source map](docs/codebase.md) lists the active compiler files. CLI and browser behavior belongs in the shared compiler. Dispatch uses AST `$kind` because bundlers rename classes.
- A new construct needs a fixture in `contracts/examples/lang-features/src`. Runtime claims need an assertion against a generated entry point. Code generation can emit placeholders for historical examples, so a passing Cargo check alone gives limited evidence.
- The spec runner checks the manifest paths the compiler printed in this run. Scanning previous builds can accidentally test a stale crate.
- Browser tests compare the actual bundle against the CLI. A fresh `bun run build` picks up changes to either entry point. The root Bun lockfile covers all workspaces.
- For Wasm builds, `cargo wasm` runs inside the generated crate. Cargo loads its local configuration there. The linker needs CosmWasm 1.5's external host functions as imports. The Wasm test checks the resulting import list.
- Earlier IR experiments under `packages/compiler/src/ir` and `packages/compiler/src/e2e-helpers/ir` are outside the active pipeline.

## References

- [Language design](docs/language.md)
- [Design rationale](docs/design.md)
- [Architecture](docs/architecture.md)
- [Type mapping](docs/type-mapping.md)
- [Open implementation work](docs/roadmap.md)

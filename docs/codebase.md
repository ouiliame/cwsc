<a name="compiler-source-map"></a>

# Compiler source files

Paths in the table are relative to [packages/compiler](../packages/compiler). The [architecture guide](architecture.md) follows one compilation. The [status table](../STATUS.md) connects each feature to a test.

| Path | Responsibility |
| --- | --- |
| [src/cli.ts](../packages/compiler/src/cli.ts) | Project creation, file discovery, imports, diagnostics and output |
| [src/projects.ts](../packages/compiler/src/projects.ts) | Project configuration and source directories |
| [src/e2e.ts](../packages/compiler/src/e2e.ts) | Compatibility wrapper for the original example command |
| [src/browser.ts](../packages/compiler/src/browser.ts) | Single-source JavaScript API |
| [src/compiler.ts](../packages/compiler/src/compiler.ts) | Shared parse, validation, import collection and crate generation |
| [grammar](../packages/compiler/grammar) | ANTLR lexer and parser definitions |
| [src/grammar](../packages/compiler/src/grammar) | Generated parser code. The `bun run antlr` command regenerates it using Java. |
| [src/parser](../packages/compiler/src/parser) | Parser wrapper, AST construction and structural checks |
| [src/ast](../packages/compiler/src/ast) | Node definitions, source spans and visitor dispatch |
| [src/semantics/static-analysis-visitor.ts](../packages/compiler/src/semantics/static-analysis-visitor.ts) | Query restrictions, duplicate declarations and selected type checks |
| [src/semantics/type-imports.ts](../packages/compiler/src/semantics/type-imports.ts) | Named types in imported records and inherited declarations |
| [src/parser/diagnostics.ts](../packages/compiler/src/parser/diagnostics.ts) and [src/semantics/unsupported.ts](../packages/compiler/src/semantics/unsupported.ts) | Syntax repairs and alternatives for incomplete Rust output |
| [src/semantics/composition.ts](../packages/compiler/src/semantics/composition.ts) | Parent and interface resolution, contract selection, overrides and signature checks |
| [src/e2e-helpers/contract-to-cg.ts](../packages/compiler/src/e2e-helpers/contract-to-cg.ts) | Handler indexing, type mapping and code generation context |
| [src/e2e-helpers/block-to-cg.ts](../packages/compiler/src/e2e-helpers/block-to-cg.ts) | Expressions and handler bodies |
| [src/e2e-helpers/cg.ts](../packages/compiler/src/e2e-helpers/cg.ts) | Rust modules, messages and entry points |
| [src/rust](../packages/compiler/src/rust) | Rust syntax, Cargo metadata and formatting |
| [scripts/build-browser.ts](../packages/compiler/scripts/build-browser.ts) | Self-contained browser module with the rustfmt Wasm binary |
| [tests](../packages/compiler/tests) | Golden fixtures and compiler and contract tests |
| [scripts/spec-runner.sh](../packages/compiler/scripts/spec-runner.sh) | Rust formatting and Cargo checks for every example project |

The intermediate representation in `src/ir/` and the generic pipeline in `src/pipelines.ts` are earlier design experiments. The active compiler translates the AST directly into the code generation model. The TypeScript check follows the compiler entry points, scripts and tests.

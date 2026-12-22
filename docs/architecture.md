# Compiler architecture

CWScript translates a contract into a Rust crate. Both the CLI and the browser use [the same compiler](../packages/compiler/src/compiler.ts). Only the CLI reads project files and writes output.

<a name="from-source-to-a-syntax-tree"></a>

## Parsing and syntax tree construction

The lexer reads `#increment` as one identifier. The [parser grammar](../packages/compiler/grammar/CWScriptParser.g4) recognizes `exec #increment() { ... }` as a handler definition.

ANTLR can recover from a syntax error and keep parsing. [CWScriptParser](../packages/compiler/src/parser/CWScriptParser.ts) collects lexer and parser diagnostics and stops before code generation if ANTLR recovered from an error. This prevents a missing argument or closing brace from silently changing the generated contract.

[AstBuilderVisitor](../packages/compiler/src/parser/ast-builder.ts) converts a valid parse tree into [AST nodes](../packages/compiler/src/ast/nodes.ts). Each node carries a `$kind` discriminator. The visitor uses that string to choose a method, so JavaScript minification can rename classes without changing dispatch. Parent links and parse contexts let a diagnostic point to the nearest source token.

<a name="checks-and-imports"></a>

## Static analysis

The syntax validator checks rules such as positional arguments preceding named arguments. Static analysis rejects writes to state in a query and direct use of `$info` or `$res` there. It also catches duplicate handlers and selected literal type errors. The public compiler reports 1-based lines and columns.

## Import resolution

For a local import the CLI resolves the path from the file that contains it. The compiler collects the selected names from that source. It follows [named type dependencies](../packages/compiler/src/semantics/type-imports.ts) in imported records and inherited signatures in their declaring files. An alias gets a separate name in the importing file, so compiling another contract against the same library still sees the original declaration.

## Contract composition

[Composition](../packages/compiler/src/semantics/composition.ts) selects the output contract and merges declarations from the oldest ancestor forward. It checks the [interface requirements](inheritance.md) before generation. Inherited nodes retain their original source locations.

<a name="from-a-handler-to-rust"></a>

## Rust message dispatch

[contractAstToCg](../packages/compiler/src/e2e-helpers/contract-to-cg.ts) indexes declarations and builds a model of the Rust modules. A state declaration such as `count: U32` becomes a `cw_storage_plus::Item<u32>` named `COUNT`.

One `exec #increment()` declaration contributes an `Increment {}` variant to `ExecuteMsg`. The generated `execute` entry point matches that variant and calls `exec_increment_impl` with a context containing dependencies, environment and sender information.

[The block visitor](../packages/compiler/src/e2e-helpers/block-to-cg.ts) translates `$state.count += 1` into an update to that storage item. The closure changes the saved value and returns it. A query instead receives read-only dependencies and serializes its result with `to_json_binary`.

## Storage reads and updates

The [meter](../packages/compiler/tests/fixtures/CW20Meter.cws) has no initial count. Its query uses `$state.count ?? 7`, so the generated code calls `COUNT.may_load`. A missing value yields 7. A saved zero yields zero. A storage decoding error reaches the caller. A fallback that reads another item runs only if the first item is absent.

A statement such as `$state.count = ($state.count ?? 0) + 1` needs both a read and a write. The generator computes the new value before borrowing storage for the write. The same rule applies to a map key or update that reads storage.

The [Counter golden file](../packages/compiler/tests/golden/lib.rs.snap) contains the complete result. The [behavior tests](../packages/compiler/tests/behavior/tests/contracts.rs) check that the JSON messages change the stored value and return the expected response.

<a name="output-and-errors"></a>

## Rust crate output

The crate builder renders Rust and Cargo configuration in memory. Both front ends use the same rustfmt Wasm module with the Rust 2021 edition. A compiler error prevents file emission. The CLI validates all sources before it writes generated files, and preserves unrelated files in the crate directory.

## Partial Rust translations

For an unsupported operation the compiler reports the first detected placeholder and normally rejects the crate. Some historical examples request partial output explicitly. The [status table](../STATUS.md) names those examples and distinguishes compilation from runtime tests.

<a name="browser-api"></a>

## Browser compiler API

`bun run build:browser` creates `packages/compiler/dist/browser/cwsc.js`. Importing the module initializes rustfmt once. A module worker can then call the synchronous function repeatedly.

```js
const { compile } = await import('./cwsc.js')
const { files, diagnostics } = compile(source)
const rust = files['src/lib.rs']
```

The other file keys are `Cargo.toml` and `.cargo/config.toml`. Errors produce an empty file object. Each diagnostic has a severity, message, line and column. The browser resolves [bundled packages](../packages/registry/README.md) by name. Relative files and Cargo checks require the CLI.

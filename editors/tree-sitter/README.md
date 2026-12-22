# Tree-sitter for CWScript

This grammar gives an editor a syntax tree for a `.cws` file as the author types. In [Counter](../../contracts/examples/counter/src/Counter.cws), the two names under `state` become separate `state_field` nodes. Each handler has its own parameter list and body. The tree records where each construct appears, even while another part of the file contains an error.

![Counter.cws and the beginning of its actual Tree-sitter parse, side by side in VS Code.](screenshot.png)

The right pane contains the output of `tree-sitter parse --no-ranges`. The [VS Code extension](../vscode) colors the source with the shared TextMate grammar. The [compiler](../../docs/architecture.md) uses ANTLR for validation and code generation.

## Local build

The parser build needs Node 22.12 or newer and a C compiler. These commands start at the repository root.

```sh
bun install --frozen-lockfile
cd editors/tree-sitter
bun run build
bun run test
bunx tree-sitter parse --no-ranges ../../contracts/examples/counter/src/Counter.cws
bunx tree-sitter query queries/tags.scm ../../contracts/examples/counter/src/Counter.cws
```

`bun run generate` creates `src/parser.c` and `src/node-types.json` from [grammar.js](grammar.js). An editor can register the parser as `cwscript` for the extension `.cws`. [Highlight captures](queries/highlights.scm) cover special calls, context variables and declarations. The [tag query](queries/tags.scm) indexes definitions and call sites.

## Corpus

[Focused cases](test/corpus/contracts.txt) specify the expected trees for storage, type tests, expression precedence and inheritance. A malformed declaration tests error recovery. The grammar accepts a handler signature without a body because interfaces need that form. The compiler decides whether a particular handler needs an implementation.

The [example corpus](test/examples.json) uses the actual files under [examples](../../contracts/examples). The test reads each project’s source directory, rejects parse errors and compares the declaration counts per file, including imported libraries. A second pass checks the website samples and registry libraries with their example contracts. Adding a file under `contracts/examples` changes the expected set. After a review of the parsed trees, `bun run update:examples` refreshes the counts.

## Target and history

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../packages/brand/lockup-cosmwasm.svg">
  <img src="../../packages/brand/lockup-cosmwasm-light.svg" width="406" alt="CWScript targets CosmWasm 1.5.">
</picture>

CWScript generates Rust for the older **`cosmwasm-std` 1.5** API. In 2.0, `SubMsg` and `Reply` gained a `payload` field. The [migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe how Rust callers pass data to a reply. The [compiler status](../../STATUS.md) describes the tested behavior.

William Chen wrote Terran One’s [original Tree-sitter grammar](https://github.com/Terran-One/.tree-sitter-cwscript-old/commits/main/). This implementation follows the [current lexer](../../packages/compiler/grammar/CWScriptLexer.g4) and [parser](../../packages/compiler/grammar/CWScriptParser.g4) in this repository. It is covered by the [repository license](../../LICENSE).

CWScript is an independent project and is not affiliated with CosmWasm.

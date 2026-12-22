# Contributing to CWScript

## Local setup

The repository uses Bun workspaces and Turborepo. A checkout needs symlink support, Bash, Node.js 22.12 or newer, Bun 1.5 and a C compiler for Tree-sitter. The native tests need stable Rust with Cargo. CI uses Node 24.

From the repository root, one install supplies every workspace.

```sh
bun install --frozen-lockfile
bun run build
bun run test
bun run check
```

After installing the tools below, run `bun run verify` from a fresh checkout to install the locked dependencies and run the workspace, [port](contracts/ports/README.md) and browser tests. The [upstream comparisons](contracts/ports/README.md#upstream-comparisons) require additional downloads.

`bun run dev` builds the dependencies of the [documentation site](apps/web/CONTRIBUTING.md) and starts Astro. The default site root is `/`. For a subdirectory preview, `CWS_BASE_PATH=/preview/ bun run dev` sets the prefix. The same variable applies to builds and site tests.

## Repository map

| Directory | Contents |
| --- | --- |
| [apps/web](apps/web) | Astro site, playground, Studio and explorer |
| [packages/compiler](packages/compiler) | `cwsc` CLI, browser compiler, ANTLR grammar and compiler tests |
| [packages/engine](packages/engine) | CWScript interpreter and transaction history |
| [packages/cwsimulate](packages/cwsimulate) | Local Wasm host and verified release fixtures |
| [packages/registry](packages/registry) | Package resolver, catalog and verification scripts |
| [packages/academy](packages/academy) | Lessons, starter programs and transaction checks |
| [packages/viz](packages/viz) | Scenario histories and charts |
| [packages/testing](packages/testing) | CWScript and TypeScript test runner |
| [packages/fmt](packages/fmt) and [packages/lint](packages/lint) | Formatter and diagnostics |
| [packages/doc](packages/doc) and [packages/client](packages/client) | Reference pages and generated TypeScript clients |
| [packages/brand](packages/brand) | Artwork, typography and color tokens |
| [packages/grammar](packages/grammar) | TextMate rules and themes shared by Shiki and VS Code |
| [contracts/examples](contracts/examples) | Projects compiled by the spec runner |
| [contracts/lib](contracts/lib) | Registry sources and native tests for consumer contracts |
| [contracts/ports](contracts/ports) | CWScript ports, upstream attribution and comparisons |
| [editors/vscode](editors/vscode) | Extension, formatter and compiler service |
| [editors/tree-sitter](editors/tree-sitter) | Incremental grammar and corpus |
| [docs](docs) | Language design and compiler internals |

## Changes to the compiler

The [source map](docs/codebase.md) follows the active compiler. Syntax changes start in `packages/compiler/grammar`. With Java installed, `bun run antlr` regenerates the parser. A new construct needs an example and a regression test. A claim about runtime behavior needs a test that calls the generated entry point.

```sh
bun run cwsc check contracts/examples/counter
bun run cwsc build contracts/examples/counter
bun run spec
rustup target add wasm32-unknown-unknown
bun run test:wasm
```

The spec runner uses rustfmt and Cargo on the manifests from that invocation. A project filter such as `bun run spec lang-features` narrows the run. The Wasm check builds release modules and verifies imports and exports. Rust checks share `.cache/target` unless `CARGO_TARGET_DIR` supplies an absolute path.

The [status table](STATUS.md) defines the scope of the older `cosmwasm-std` 1.5 target. A Rust placeholder can pass Cargo and panic when called. The [engine comparison](packages/engine/README.md) and the [registry tests](packages/registry/README.md) cover different sets of transactions.

## Workspace checks

`bun run test --filter=@cwscript/web` builds the site's dependencies and checks the output. `bun run test:browser` adds the browser suites. They use Playwright with Chromium. The `CHROMIUM_PATH` environment variable can select an existing executable.

`bun run check` runs Oxlint and the TypeScript and Astro checks. The root `@emnapi/runtime` version matches Astro's Wasm converter. A hoisted 1.x runtime leaves `convertToTsx` undefined. The shared TextMate rules must also work in Oniguruma and JavaScript.

Turbo restores build products from its local cache. The tests that generate Rust crates run every time so Cargo sees the current toolchain and manifests. Changes to inputs outside a workspace need a dependency or an explicit input in [turbo.json](turbo.json). The [workflow](.github/workflows/compiler.yml) runs extra checks for documentation samples and a site prefix.

Dependency changes belong in the consuming workspace and the root `bun.lock`. Rust test harnesses retain their Cargo locks. Generated project builds, browser bundles and licensed font files stay out of Git.

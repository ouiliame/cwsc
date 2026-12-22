# CWScript for VS Code

CWScript turns a smart contract into a Rust crate for **`cosmwasm-std` 1.5**. CosmWasm runs contracts compiled to WebAssembly. In [Counter](https://github.com/ouiliame/cwsc/blob/HEAD/contracts/examples/counter/src/Counter.cws), one line adds 1 to a stored value. A hover over `#increment` shows the Rust storage update that the compiler generates.

![VS Code shows Counter, its state and handlers in Outline, and the Rust function generated for increment.](screenshot.png)

## Installation

The local package is `cwscript.vsix`. VS Code 1.95 or later can install it through **Extensions → Install from VSIX…** or the command line.

```sh
code --install-extension cwscript.vsix
```

Opening a `.cws` file activates the extension. The compiler and its Rust formatter run locally in a worker. The installed extension needs neither Bun nor Cargo.

**CWScript Dark** and the **CWScript** file icon theme are optional. These settings reproduce the palette in the screenshot. The font setting assumes a local installation of Berkeley Mono. The extension includes no fonts.

```json
{
  "workbench.colorTheme": "CWScript Dark",
  "workbench.iconTheme": "cwscript",
  "[cwscript]": {
    "editor.fontFamily": "Berkeley Mono, ui-monospace, monospace",
    "editor.tabSize": 2
  }
}
```

The Problems panel includes [lint warnings](https://github.com/ouiliame/cwsc/tree/HEAD/packages/lint) alongside compiler errors. Each warning carries a rule name. For example, `cwsc lint --explain unchecked-address` explains when an address needs validation.

## Counter in the editor

Outline groups the storage fields under `state`. In `$state.count = count ?? 0`, **Go to Definition** on the left-hand `count` leads to the field. The other `count` leads to the parameter of `#instantiate`. The field hover shows the generated `Item<u32>`.

A query can read storage. Writing `$state.count = 1;` inside `query #count()` produces a compiler error at the assignment. Fixing the query clears the diagnostic and restores Rust previews. The previews show excerpts of the current output, with line numbers in `src/lib.rs`.

| Command palette | Effect |
| --- | --- |
| CWScript: Check Contract | Checks the active buffer and its imports. Diagnostics appear in Problems. |
| CWScript: Build Rust Crate | Writes the generated crate and opens `src/lib.rs` beside the contract. The command asks before replacing files. |
| CWScript: Open in Online Studio | Opens [Studio](https://cwscript.com/studio/) with the current buffer after confirmation. The URL fragment contains the source and can appear in browser history. Companion files stay local. |
| Format Document | Uses the same block layout and spacing as `cwsc fmt` with the editor’s tab settings. It preserves comments and leaves unfinished syntax alone. |

A trusted project uses the nearest `cwsproject.json` that owns the source. Relative imports include edits in open buffers. Package imports use the installed archives and `cws.lock` from `cwsc install`. In Restricted Mode the extension analyzes only the active buffer and disables disk builds.

A standalone file builds under `build/<crate>` beside the source. A project uses its configured build directory. The build writes Rust and Cargo metadata. Rust type checking is a separate step. For Counter the command from the project directory is `cargo check --manifest-path build/counter/Cargo.toml`.

## Compatibility

The older 1.5 target matters for replies. CosmWasm 2.0 added `payload` to `SubMsg` and `Reply` and removed direct comparisons between `Addr` and `&str`. The [official migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe the changes. The compiler does not target 2.x.

Some historical examples explicitly allow incomplete Rust. A placeholder warning means that an affected path may panic even when Cargo accepts the crate. The [compiler status](https://github.com/ouiliame/cwsc/blob/HEAD/STATUS.md) lists the affected files and runtime tests.

CWScript is an independent project and is not affiliated with CosmWasm.

## Development

The build uses Node 22.12 or newer and the compiler dependencies from the repository root. These commands start there.

```sh
bun install --frozen-lockfile
cd editors/vscode
bun run build
bun run test
bun run test:electron
bun run package
```

On a headless Linux machine the Electron test can run under `xvfb-run -a -s "-screen 0 1200x800x24 -extension GLX" dbus-run-session -- bun run test:electron`. Its first run downloads a pinned VS Code build. The test opens a temporary copy of Counter, checks the live providers and compares the built file with the Rust fixture. With `unzip` available, `bun run test:vsix` repeats those tests from the packaged extension.

The build imports the [shared grammar and token colors](https://github.com/ouiliame/cwsc/blob/HEAD/packages/grammar/index.mjs) and the original marks from [the brand directory](https://github.com/ouiliame/cwsc/tree/HEAD/packages/brand). A TextMate test tokenizes a handler with Oniguruma. The service tests run against the bundled compiler and check formatting across the example projects.

## Credits

William Chen designed CWScript and built the [earlier extension](https://github.com/hyperweb-io/vscode-cwscript), including its [file icons](https://github.com/hyperweb-io/vscode-cwscript/commit/73c557547) and [document symbols](https://github.com/hyperweb-io/vscode-cwscript/commit/4b54ad336). Kiruse [corrected the symbol hierarchy](https://github.com/hyperweb-io/vscode-cwscript/commit/907b476c5563057b3ec4ff630845c7de9f6fff8d) on its language server branch.

This extension has a new implementation. The shared TextMate grammar credits Chen’s earlier syntax work. The [project credits](https://cwscript.com/credits/) cover the compiler and related projects. The VSIX carries the MIT license and bundled dependency notices.

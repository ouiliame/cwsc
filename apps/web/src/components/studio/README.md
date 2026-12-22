<a name="studio-and-explorer"></a>

# CWFiddle and Explorer

CWFiddle lets you edit a contract and trace a message through it. Explorer shows the simulated blocks and transactions saved by the same tab. Both routes share the documentation layout and read their tool names from [config.ts](config.ts). The root `bun install` and `bun run build` commands supply the editor, compiler and both simulation backends.

The browser check runs in `apps/web` with `node --test src/components/studio/studio.test.mjs`. Playwright uses Chromium. `CHROMIUM_PATH` selects an existing executable. `SHOTS` enables screenshot output to an existing directory.

The [asset route](../../pages/studio/[file].ts) copies the release host and builds the interpreter worker at site build time. The browser fetches Wasm only for contracts it runs or replays. The compiler runs in its own worker. All execution targets cosmwasm-std 1.5. The [2.0 migration guide](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) covers the new reply payload and changes to mock address validation.

<a name="source-and-execution"></a>

## Contract source and execution

- A draft belongs to the editor. Each stored code ID owns a snapshot of its source. A trace that visits another version or another contract opens that snapshot read-only.
- The interpreter and compiler take one source string. For the TerraSwap factory and pair, the worker blanks the local import and appends the shared declarations. This keeps executable lines at their original offsets. The release host receives the exact catalog source.
- The syntax view walks the compiler AST. The contract model comes from the engine. Selecting a storage field or handler links to the generated Rust constant or implementation by name. Nested statements link to their containing handler. There is no expression-level Rust source map.
- The interpreter reports individual statements. Release Wasm reports entry points. A comparison runs the same proposed message on independent replays and compares the result, storage and balances. A chain with edited code has no full Wasm replay.
- Each write occupies one block. The explorer restores transaction positions, including failed transactions. An individual trace step cannot start a branch. A fork copies the log through the selected position, preserving the original branch and its future.

<a name="session-data"></a>

## Session storage and sharing

A tab saves its drafts and engine command logs in session storage. The explicit browser save writes a separate copy to local storage. A shared URL carries a gzip-compressed session in its fragment. The `#code=` fragment also accepts one URL-encoded source file. Session files include source and messages in plain text.

A shared or imported log is replayed locally, so opening large histories may take time. JSON import and URL restore accept up to 5 million characters. Browser storage quotas and practical URL limits vary. JSON export is the portable option for larger workspaces.

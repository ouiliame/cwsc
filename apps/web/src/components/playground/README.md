<a name="cwscript-playground"></a>

# Rust playground

The playground compiles a single CWScript file in the browser so you can compare the generated Rust with the source. The [web workspace](../../../package.json) owns the CodeMirror and Playwright dependencies. The root `bun install` and `bun run build` commands prepare the editor and compiler together.

The Astro build copies the compiler from `packages/compiler/dist/browser` and prepares the language examples. A compiler change needs a fresh build of both the compiler and the site. The playground reuses the site's worker, CWScript grammar and color tokens. Each example is a complete file. Contracts that import local files need the CLI.

<a name="browser-checks"></a>

## Browser compiler tests

The browser suite needs Chromium. Playwright can install it with `bunx playwright install chromium` from this directory. Alternatively, `CHROMIUM_PATH` can point to an existing Chromium executable.

From `apps/web/`, `node --test src/components/playground/playground.test.mjs` serves the built site on a temporary loopback port. It compares the full contents of both output tabs against the CLI for every picker entry. It also checks diagnostic positions, phone tabs and links with edited source.

CodeMirror renders only the visible lines. Reading the page text can truncate the Rust file or omit folded lines. The test reads the clipboard through the same buttons readers use.

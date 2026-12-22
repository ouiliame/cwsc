# CWScript documentation

[CWScript](https://cwscript.com/) is a static Astro site with MDX. It shares a compiler and a TextMate grammar with the editor tools.

## Local build

The [development guide](../../CONTRIBUTING.md) lists the tools. These commands run from the repository root.

```sh
bun install --frozen-lockfile
bun run dev
```

Development search matches navigation titles. A full build creates the Pagefind index.

```sh
bun run build
bun run test --filter=@cwscript/web
bun run check
bun run --cwd apps/web preview
```

The web tests check generated HTML, links, navigation, syntax colors and playground inputs. The [reference verifier](samples/reference/verify.mjs) and [compiler trace](src/content/compiler/_trace.mjs) check the Rust excerpts and diagnostics against fresh compiler output. The preview serves `apps/web/dist`. Cloudflare can serve this directory as a static site.

The [site configuration](site.mjs) defaults to `/`. The same prefix applies to Astro, Markdown links and tests. For example, `CWS_BASE_PATH=/preview/ bun run test --filter=@cwscript/web` builds and checks a subdirectory deployment.

## Compiler and assets

Turbo builds the browser compiler and CWSimulate before Astro starts. [The preparation script](scripts/prepare.mjs) copies the public artwork and compiler bundle into `public/generated`. It compiles `src/samples/Counter.cws` and extracts complete Rust items and their line numbers into `src/generated`. A compiler change needs a fresh build or a restart of the root development command. The test compares Counter with the [reviewed excerpts](src/samples/excerpts.json). The generated `rust` array in `src/generated/site.json` supplies the new fixture after an intentional change.

The site uses `packages/brand/tokens.css` for page colors and Shiki themes. The four optional Berkeley Mono webfonts live in `public/fonts/` and stay out of git. The build creates font faces only for files present on disk. Other checkouts use the system monospace font. Fontsource supplies Figtree locally with its license.

## Compiler snapshots

An intentional compiler change may require new excerpts. These commands run from the root. The Rust tests exercise the same contracts that supply the design pages.

```sh
node apps/web/samples/reference/verify.mjs --update
bun apps/web/src/content/compiler/_trace.mjs --write --test
git diff -- apps/web/samples/reference/excerpts.json apps/web/src/content/compiler/_evidence.json
```

A function boundary usually survives changes in how rustfmt wraps a statement. The address example captures the whole initializer so that a validation step moved outside the storage call stays visible.

## Pages and navigation

Each section has a collection in `src/content/`. The order comes from `src/utils/sections.ts`. A file such as `language/maps.mdx` becomes `/language/maps/`. A section's `index.mdx` becomes the section root. Numeric order, then filename, determines the sidebar and previous and next links. The title and summary come from frontmatter.

```mdx
---
title: Maps
description: A map stores a separate value for each key.
order: 3
---
import Code from '@/components/Code.astro'

## Key type

<Code code="state { balances[Addr]: U128; }" example="StateBlocks" />
```

The optional `label` shortens the navigation entry. A page with `draft: true` stays out of the site and search. A second heading level or third heading level creates a link in the table of contents. The layout supplies the only H1.

Markdown links use site-root paths, as in `[Maps](/language/maps/)`. Components use `href('language/maps/')` from `@/utils/site`. External URLs stay absolute. The site's metadata and the public GitHub address come from `site.mjs` and `src/utils/site.ts`.

## Examples to follow

| Purpose | Page |
| --- | --- |
| Guide and figure | [Overview](src/content/learn/overview.mdx) |
| Command fences and warning | [Install](src/content/learn/install.mdx) |
| Tutorial with tabs | [Counter](src/content/learn/tutorial.mdx) |
| Construct and Rust comparison | [State](src/content/language/state.mdx) |
| API table | [Examples](src/content/examples/index.mdx) |
| Design explanation | [Handlers and variants](src/content/design/index.mdx) |
| History with public sources | [Inception](src/content/inception/index.mdx) |
| Diagnostic and diagram | [Compiler](src/content/compiler/index.mdx) |
| Wide layout and interactive editor | [Playground](src/content/playground/index.mdx) |
| Compatibility and test scope | [Status](src/content/status/index.mdx) |
| Attribution | [Credits](src/content/credits/index.mdx) |

## Components

MDX pages import a component with `import Code from '@/components/Code.astro'`. The other files follow the same naming convention.

| Component | Props and content |
| --- | --- |
| `Code` | `code` is the exact text to copy. `lang` defaults to `cws`. `title` labels the file. A complete CWScript contract opens as written. With `example="StateBlocks"` the playground receives the full matching fixture if it compiles. A fragment without a fixture takes `open={false}`. |
| `Compare` | `source` and `rust` hold the paired strings. `file` and `output` label the columns. The columns stack on small screens. `open={false}` suits an isolated excerpt. |
| `Tabs` | `name` names the group. `labels` is a string array. Each label has a matching child with `slot="panel0"`, `slot="panel1"` and so on. `selected` is a zero-based initial index. Arrow keys, Home and End work inside the group. |
| `Callout` | `title` introduces the children. The optional `kind="warning"` marks a limitation. |
| `ApiTable` | `caption`, `columns` and `rows` describe a text table. The first value in each row is its header. |
| `Diagnostic` | `file`, `line`, `column`, `message` and `source` reproduce a compiler report. Line and column start at 1. Source is the single offending line. Severity defaults to `error`. |
| `Timeline` | Each object in `entries` has an ISO `date`, `title` and `text`. Optional `url` and `author` identify the public source. |
| `Plate` | `caption` appears under the image. `number` is optional. A relative `src` resolves under the site base. `asset('compiler')` returns an already based path. A meaningful `alt` describes the diagram. The default slot accepts an inline figure instead of an image. |
| `Target` | The official target mark and version link lead to the compatibility page. |
| `Playground` | A worker receives a single source file from the editor or `#code=` fragment and returns Rust, Cargo metadata and diagnostics. It never runs Cargo. |

Ordinary fenced blocks support `cws`, `cwscript`, `rust` and Shiki's bundled languages. The custom grammar in `packages/grammar/index.mjs` adapts the [VS Code grammar](https://github.com/hyperweb-io/vscode-cwscript/blob/main/syntaxes/cwscript.tmLanguage.json). Oniguruma treats a bare opening bracket inside a character class differently from JavaScript. The punctuation rule uses a hex escape for the opening bracket. The rendered token tests catch a grammar that silently falls back to plain text.

## Review

The compatibility baseline is `cosmwasm-std` 1.5. The [compiler status](../../STATUS.md) distinguishes syntax support, type checks and runtime assertions. A crate can pass Cargo with a placeholder in a handler. Claims about behavior need a relevant test.

The visual checks cover 1440, 1024 and 390 CSS pixels in both themes. They include navigation, search, copy and the source passed from a code sample into the playground.

## Artwork

The original plates come from `packages/brand/illustrations/`. If `packages/brand/plates.json` exists, the site also accepts an array of public entries with `section`, `file`, `alt` and `caption`. File paths are relative to `packages/brand/`. A section value can be `home`, `404`, a collection name or a route such as `language/state`. An exact route takes priority over the subject aliases in `Illustration.astro`. The build ignores missing files and keeps the original artwork as a fallback.

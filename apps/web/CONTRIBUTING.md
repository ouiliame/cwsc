# CWScript documentation

The [CWScript documentation site](https://cwscript.com/) builds static pages from MDX using Astro. The examples share a compiler and a TextMate grammar with the editor tools.

<a name="local-build"></a>

## Build the site locally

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

<a name="compiler-and-assets"></a>

## Recorded transactions

The site build runs `scripts/record.ts` against the scenario catalog. Each recording must preserve the expected rejected transactions and leave balances and storage unchanged on rejection. The casebook shows the first receipt on load. When a reader changes a parameter, the simulator runs the contract with the new input. The chain-specific port cards draw their traces from the same CWFiddle hosts as the interactive examples.

## Browser compiler and assets

Turbo builds the browser compiler and CWSimulate before Astro starts. [The preparation script](scripts/prepare.mjs) copies the public artwork and compiler bundle into `.cache/site-public`. It compiles `src/samples/Counter.cws` and extracts complete Rust items and their line numbers into `src/generated`. A compiler change needs a fresh build or a restart of the root development command. The test compares Counter with the [reviewed excerpts](src/samples/excerpts.json). The generated `rust` array in `src/generated/site.json` supplies the new fixture after an intentional change.

## Syntax colors and fonts

The site uses `packages/brand/tokens.css` for page colors and Shiki themes. The mono stack prefers Berkeley Mono and falls back to a system monospace font. Fontsource supplies Figtree with its license.

Berkeley Mono is optional. The site uses it when installed locally. The [preparation script](scripts/prepare.mjs) clears previously staged copies, and the site tests check that the static build contains none.

<a name="compiler-snapshots"></a>

## Update compiler snapshots

An intentional compiler change may require new excerpts. These commands run from the root. The Rust tests exercise the same contracts that supply the design pages.

```sh
node apps/web/samples/reference/verify.mjs --update
bun apps/web/src/content/compiler/_trace.mjs --write --test
git diff -- apps/web/samples/reference/excerpts.json apps/web/src/content/compiler/_evidence.json
```

A function boundary usually survives changes in how rustfmt wraps a statement. The address example captures the whole initializer so that a validation step moved outside the storage call stays visible.

<a name="pages-and-navigation"></a>

## CWScript documentation navigation

Each section has a collection in `src/content/`. The eight sidebar groups and their reading order come from `chapters` in `src/utils/nav.ts`. The chain and port indexes list individual entries. A file such as `language/maps.mdx` becomes `/language/maps/`. A section's `index.mdx` becomes the section root. Within a collection, pages sort by numeric order and then by filename. The layout displays the frontmatter `description` directly below the page title and also uses it as the link preview. Explain the operation and its purpose there so readers can follow the first example without having opened the previous page.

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

When merging pages, map the old route to the surviving page in [the redirect list](src/pages/%5B...moved%5D.astro) and update internal links to the relevant heading. The optional `label` shortens the navigation entry. A page with `draft: true` stays out of the site and search. A second heading level or third heading level creates a link in the table of contents. The layout supplies the only H1.

Markdown links use site-root paths, as in `[Maps](/language/maps/)`. Components use `href('language/maps/')` from `@/utils/site`. External URLs stay absolute. The site's metadata and the public GitHub address come from `site.mjs` and `src/utils/site.ts`.

## CWScript documentation headings

Name the construct a reader would look up, such as “Reply handlers”. Use an action and its object for a task, such as “Deploy a contract to a testnet”. Check that each entry makes sense on its own in the table of contents.

After renaming a heading, update links to its new ID. Keep the old ID on an empty `<span id="old-id" class="heading-alias" />` above the heading, with a blank line between them. In a repository README use `<a name="old-id"></a>` instead.

Run `node scripts/check-headings.mjs` from the web app to check Markdown and MDX. The site build also checks the rendered pages. The checker reads terms from the [glossary](src/content/start/glossary.mdx) and recognizes CWScript constructs. It reserves a few exceptions for interface labels.

<a name="examples-to-follow"></a>

## CWScript examples in MDX

| Purpose | Page |
| --- | --- |
| Guide and figure | [Introduction to CWScript](src/content/start/cwscript.mdx) |
| Command fences and warning | [Install](src/content/learn/install.mdx) |
| Tutorial with tabs | [Counter](src/content/learn/tutorial.mdx) |
| Construct and Rust comparison | [State blocks](src/content/language/state.mdx) |
| API table | [Map access](src/content/language/maps.mdx) |
| Design explanation | [Language design](src/content/design/index.mdx) |
| History with public sources | [Origins of CWScript](src/content/inception/index.mdx) |
| Diagnostic and diagram | [Compiler](src/content/compiler/index.mdx) |
| Wide layout and interactive editor | [Rust playground](src/content/playground/index.mdx) |
| Compatibility and test scope | [Status](src/content/status/index.mdx) |
| Attribution | [Credits](src/content/credits/index.mdx) |

<a name="components"></a>

## MDX components for contract examples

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

<a name="review"></a>

## Review the CWScript documentation

The compatibility baseline is `cosmwasm-std` 1.5. The [compiler status](../../STATUS.md) distinguishes syntax support, type checks and runtime assertions. A crate can pass Cargo with a placeholder in a handler. Claims about behavior need a relevant test.

The visual checks cover 1440, 1024 and 390 CSS pixels in both themes. They include navigation, search, copy and the source passed from a code sample into the playground.

<a name="artwork"></a>

## Site illustrations

The original plates come from `packages/brand/illustrations/`. If `packages/brand/plates.json` exists, the site also accepts an array of public entries with `section`, `file`, `alt` and `caption`. File paths are relative to `packages/brand/`. A section value can be `home`, `404`, a collection name or a route such as `language/state`. An exact route takes priority over the subject aliases in `Illustration.astro`. Keep each plate caption to one dry sentence. Use the alt text to describe the image. The build ignores missing files and keeps the original artwork as a fallback.

<a name="inline-examples"></a>

## Inline contract examples

Each inline example starts with a complete source file. The static page and the shared worker call the same [session function](src/components/fiddle/runtime.mjs) to set up an instance. Put initial arguments, attached coins and any companion contracts in [scenarios.mjs](src/components/fiddle/scenarios.mjs). The editor derives the buttons from that program. Check the initial state and sender against the scenario before describing a result. The short Counter uses `start`, while the owner-controlled Counter takes `count`. A successful call on the wrong instance can still return a plausible number. If a construct needs a simpler example in the interpreter, keep the original listing and explain the change above the editor.

The [browser test](src/components/fiddle/fiddle.test.mjs) discovers each editor in the static output. Run it from this directory after building. If Playwright cannot find its bundled browser, set `CHROMIUM_PATH` to an installed Chromium executable.

```sh
node --test src/components/fiddle/fiddle.test.mjs
```

Set `FIDDLE_SHOTS` to an existing directory to save screenshots and measurements. The test checks each suggested action at 1440 and 390 pixels in a fresh browser context for each page. It counts decoded response bodies through first load, excluding lazy images. The standalone Studio and Explorer have separate browser tests.

## Chain compatibility data

The [chain table](src/content/chains/_checks.json) keeps network names and profile classifications beside the file hashes for that survey. When adding a survey, use the classifications from the run that tested those files. A newer compiler profile may describe a different node.

## Site icons

The [icon script](scripts/icons.mjs) renders the tab icons from the brand SVG and a simplified 16 pixel drawing. It also prepares the smaller Terran One cube used in the page. Run it from this directory after a change to either mark.

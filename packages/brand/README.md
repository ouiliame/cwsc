# CWScript artwork

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="lockup-cosmwasm.svg">
  <img src="lockup-cosmwasm-light.svg" width="406" alt="CWScript. Targets CosmWasm 1.5.">
</picture>

CWScript is an independent project and is not affiliated with CosmWasm.

The compiler generates Rust for the older `cosmwasm-std` 1.5 API. The target label refers to that dependency. In 2.0, submessages gained a `payload` field that passes data to the reply handler. The [official migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) also cover changes to address comparisons and the removal of the `backtraces` feature.

## Marks

| Use | On charcoal | On white |
| --- | --- | --- |
| Square | [logo.svg](logo.svg) | Same |
| Wordmark | [lockup.svg](lockup.svg) | [lockup-light.svg](lockup-light.svg) |
| Wordmark and target | [lockup-cosmwasm.svg](lockup-cosmwasm.svg) | [lockup-cosmwasm-light.svg](lockup-cosmwasm-light.svg) |
| Browser and app icons | [SVG](favicon.svg) · [16](favicon-16.png) · [32](favicon-32.png) · [180](favicon-180.png) · [512](favicon-512.png) | Same |

The square keeps its original proportions at every size. The lockups use Berkeley Mono outlines and need no font files. The [official CosmWasm logo](original/cosmwasm-logo-official.svg) sits at one quarter of the square’s height. The target line belongs with the independence statement above.

The original [file](original/cwsfile.svg), [source](original/cws_source.svg) and [project](original/cwsproject.svg) symbols identify different kinds of files in the documentation.

### Outline proof

The [source PNG](original/logo.png) has a dominant fill of `#ff7600`. The [art direction](DIRECTION.md) specifies `#ff7700`. A direct RGB comparison counts almost the entire background as changed. The outline check measures the fraction of each pixel covered by white separately.

`node packages/brand/compare-logo.mjs` uses Sharp from this package. An optional output directory argument saves a red and cyan overlay and a difference map at 32× gain. Red marks extra coverage in the original, cyan in the redraw.

| Check at 600 × 600 with librsvg 2.61.2 | Result |
| --- | ---: |
| Pixels with any RGB change | 329,178 / 360,000 |
| Mean absolute channel difference | 0.410 / 255 |
| Silhouette differences at native resolution | 34 pixels |
| Silhouette differences after 16× sampling on each axis | 0 pixels |
| Sum of absolute coverage differences after sampling | 14.10 pixel equivalents |

Both silhouette checks use a 50% coverage threshold. Edge smoothing varies by renderer.

## Illustrations

<img src="illustrations/hero.webp" width="960" alt="A photographer records the moment a factory press delivers one orange square onto a tasseled cushion. Two attendants roll out a carpet.">

*The counter has advanced by one.*

The Department of Public Works makes one small orange square. In [the compiler](illustrations/compiler.webp), the packing crew gives it a whole Rust crate. In [the archive](illustrations/state.webp), an archivist keeps it in a desk drawer behind a succession of vault doors.

The [catalog](plates.json) pairs each illustration with a section, alt text and a caption. Both `file` and `small` are relative to this directory. Set the caption in Berkeley Mono beneath the picture. Keep the full frame in both themes. On the [404 page](illustrations/404.webp), the missing square sits close to the left edge.

| WebP | Full size | Small size |
| --- | ---: | ---: |
| Home | 2400 px wide | 960 px wide |
| Other plates | 1680 px wide | 720 px wide |
| Margin figures (`kind: spot`) | 480 px tall | 192 px tall |

<img src="illustrations/carrier-small.webp" height="128" alt="A worker carries the square."> <img src="illustrations/inspector-small.webp" height="128" alt="An inspector examines the square."> <img src="illustrations/surveyor-small.webp" height="128" alt="A surveyor looks through a level."> <img src="illustrations/archivist-small.webp" height="128" alt="An archivist holds a stack of ledgers.">

The [drawing guide](prompts.md) covers the press studies and the composition of each plate. Both the [Open Graph image](og.png) at 1200 × 630 and the [GitHub preview](github-social.png) at 1280 × 640 use the press above the CWScript and CosmWasm lockup.

Run `node packages/brand/check-plates.mjs` after the workspace install to check the catalog, image sizes and transparency.

## Technical figures

Each diagram has a title, a description and live text. Inline SVG inherits the page’s available fonts. An external image needs its own HTML alt text and falls back to the system monospace face if Berkeley Mono is unavailable.

- [Compiler pipeline](diagrams/compiler-pipeline.svg) follows Counter from the ANTLR4 parser through the code generator to the Rust crate.
- [Message lifecycle](diagrams/message-lifecycle.svg) follows a successful increment from zero and a later count query. Solid arrows mark calls and dashed arrows mark returns.
- [Version timeline](diagrams/version-timeline.svg) shows selected revisions across CWScript compilers. [timeline.json](diagrams/timeline.json) holds the dates, authors and public sources. The command `node packages/brand/diagrams/timeline.mjs` regenerates the graphic and its accessible description after an edit.

## Type and color

[The CSS variables](tokens.css) default to dark. The light palette applies under `data-theme="light"`. The host page supplies Berkeley Mono for headings, labels, navigation, tables and code, plus self-hosted Figtree for paragraphs.

The four base interface colors are `#ff7700`, `#1b1b1b`, `#f4f4f4` and `#727272`. The illustrations keep the full range of grays in the paper and ink. Small labels on orange use `--cws-on-orange`. On white, `--cws-active-text` keeps the orange hue at a darker value.

The light syntax colors retain the original hues and reach at least 4.7:1 against `--cws-code`. For small type on dark code blocks, `--cws-comment-aa` and `--cws-fail-aa` raise contrast above 4.5:1. The original comment and error colors measure 3.15:1 and 4.35:1 respectively.

# CWScript visual identity

The [original mark](original/logo.png) puts white geometric letters low and to the right on an orange square. The [SVG](logo.svg) preserves the shape of the letters at any size. Its background is flat `#ff7700`, with square corners and no shadows.

The [file](original/cwsfile.svg), [source](original/cws_source.svg) and [project](original/cwsproject.svg) symbols distinguish the files a reader encounters in the tools.

## Target line

The home page, installation guide and footer pair the CWScript identity with the smaller, unmodified [CosmWasm mark](original/cosmwasm-logo-official.svg). The line “Targets CosmWasm 1.5” identifies the API the compiler generates Rust for. The [artwork catalog](README.md) includes lockups for both backgrounds.

CWScript is an independent project and is not affiliated with CosmWasm.

## Typography and color

Berkeley Mono sets headings, navigation, labels, tables and code. The fallback is `ui-monospace`. Figtree, served locally under the Open Font License, sets running text. The repository contains no Berkeley Mono font files.

The [CSS tokens](tokens.css) supply both the page palette and the [shared syntax theme](../grammar/index.mjs). Dark mode is the default. The page is `#1b1b1b`, code sits on `#262626`, rules are `#3a3a3a` and text is `#f4f4f4`. Light mode uses white paper and `#262626` ink.

Orange identifies the mark, the primary action and the current selection. Small type on orange uses dark ink. White on orange is reserved for the large mark.

| Token | Original dark theme | Treatment |
| --- | --- | --- |
| Keyword | `#ff7428` | Regular |
| Operator | `#e9aa16` | Regular |
| Failure | `#ff4128` | Bold |
| Special call | `#ff6128` | Bold |
| Property | `#97ccff` | Regular |
| Constant | `#75ccff` | Regular |
| Type | `#ffec76` | Regular |
| String | `#aaff33` | Regular |
| Function | `#bf88ef` | Italic |
| Comment | `#727272` | Italic |
| Punctuation | `#aeaeae` | Regular |

The light theme adjusts the same hues for contrast. The tokens include higher-contrast alternatives for small comments and errors on dark backgrounds.

## Layout and interaction

The square sets the grid for section openings, version markers and the timeline. Thin rules separate columns. Generous margins leave room for code, the main illustration on most reference pages. The layout avoids gradients, glass effects, badge walls and repeated rows of feature cards.

An interactive figure should reveal something about the compiler. A comparison can show how one handler expands into Rust. An archive can show how the same counter changed across language versions. A check mark requires a real check and a description of what passed. Each control needs a keyboard equivalent, and motion respects the reader's reduced-motion setting.

## The Department of Public Works

A monumental press delivers one small orange square onto a cushion. An entire sorting hall receives one letter. Every person in the picture takes the job seriously.

The [plates](plates.json) borrow from engineering almanacs and world's fair prints. Flat orange, near-black, off-white and gray inks leave the square as the brightest object in most scenes. Fine grain and precise linework reward a closer look. Large quiet areas keep the scene legible at page width.

The series covers the home page, section openings, key design decisions and the missing-page illustration. A scene can place a drawer inside a vault, a survey expedition on a tabletop island or a search party in a warehouse with the missing square behind them.

The crew represents people of different ages, backgrounds and builds at every rank. Faces stay small. The country is fictional. National stereotypes and familiar blockchain imagery such as coins, chains and glowing networks have no role here.

Captions are a single dry sentence set in live type. The humor belongs in the pictures and occasional empty states. Tutorials and compiler errors explain exactly what happened. Any counts of rules, tests or historical revisions need a reproducible method. The history pages draw on the public record.

## Berkeley Mono licence

Berkeley Mono is licensed for this site, including web use. The deployed site must serve the four web font files. They stay out of Git. A build without them uses a system font.

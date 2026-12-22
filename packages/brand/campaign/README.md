# CWScript campaign drafts

These drafts are unpublished. The links use the intended public site and repository.

- [Launch post](launch.md)
- [Eight posts with images and alternative text](thread.md)
- [Show HN submission and first comment](show-hn.md)
- [One-page introduction](cwscript.pdf)
- [Six product screenshots and captions](screenshots/README.md)

## Social cards

Each row links to the landscape and portrait versions of the same card. The [index](cards/index.json) records the illustration description, source file and first line of each excerpt. File names are relative to the [site examples](../../../apps/web/samples/).

| Subject | 1200 × 630 | 1080 × 1350 |
| --- | --- | --- |
| CWScript | [Landscape](cards/01-home-1200x630.webp) | [Portrait](cards/01-home-1080x1350.webp) |
| Message handlers | [Landscape](cards/02-messages-1200x630.webp) | [Portrait](cards/02-messages-1080x1350.webp) |
| Storage maps | [Landscape](cards/03-state-1200x630.webp) | [Portrait](cards/03-state-1080x1350.webp) |
| Queries | [Landscape](cards/04-query-1200x630.webp) | [Portrait](cards/04-query-1080x1350.webp) |
| Optional inputs | [Landscape](cards/05-types-1200x630.webp) | [Portrait](cards/05-types-1080x1350.webp) |
| Owner permissions | [Landscape](cards/06-tests-1200x630.webp) | [Portrait](cards/06-tests-1080x1350.webp) |
| Contract calls | [Landscape](cards/07-playground-1200x630.webp) | [Portrait](cards/07-playground-1080x1350.webp) |
| CWScript and Rust | [Landscape](cards/08-compiler-1200x630.webp) | [Portrait](cards/08-compiler-1080x1350.webp) |
| Error replies | [Landscape](cards/09-errors-1200x630.webp) | [Portrait](cards/09-errors-1080x1350.webp) |
| Contract events | [Landscape](cards/10-inception-1200x630.webp) | [Portrait](cards/10-inception-1080x1350.webp) |
| Contract instances | [Landscape](cards/11-versions-1200x630.webp) | [Portrait](cards/11-versions-1080x1350.webp) |
| CWScript tour | [Landscape](cards/12-examples-1200x630.webp) | [Portrait](cards/12-examples-1080x1350.webp) |

## Silent recordings

The animated WebP files repeat automatically in viewers that support animation. Each comes from a local browser session.

- [Transaction visualizer](loops/visualizer.webp) follows the increment from the handler to the storage write.
- [CWSimulate](loops/cwsimulate.webp) steps back one block in TerraSwap and replays the trade.
- [Academy](loops/academy.webp) changes the initial count from 0 to 10 and reruns the lesson checks.

## Rebuild the materials

Run the [workspace build](../../../CONTRIBUTING.md) first. The card generator reads the site examples and [original plates](../plates.json). It uses the site’s syntax colors and the local monospace fallback if Berkeley Mono is unavailable. The handout requires Python with ReportLab.

```sh
node packages/brand/campaign/cards.mjs
python3 packages/brand/campaign/one-page.py
```

The recording script needs Playwright Chromium and FFmpeg with the animated WebP encoder. Pass the local preview URL including its base path. Set `CHROMIUM_PATH` to select an installed Chromium executable. The preview and the recording script run in separate terminals.

```sh
bun run --cwd apps/web preview --host 127.0.0.1 --port 4321
```

```sh
node packages/brand/campaign/capture.mjs http://127.0.0.1:4321/
```

Review the captures and captions together after a change to the examples. The press page uses the same captures plus the [VS Code screenshot](../../../editors/vscode/screenshot.png).

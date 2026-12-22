# CWScript whiteboards

The editable drawings are the ten Excalidraw scenes. Each SVG contains the same drawing with its own copy of the Latin subset of [Excalifont](https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/fonts/Excalifont/index.ts) from Excalidraw 0.18.1. The [SIL Open Font License](OFL.txt) covers the font.

The [catalog](catalog.json) supplies the accessible descriptions and source links for the [web figures](../../../apps/web/src/content/compiler/_Board.astro) and the [print edition](whiteboards.pdf). The print edition uses one vector drawing per US Letter page.

After a site build, the [browser test](../../../apps/web/src/content/compiler/_boards.test.mjs) compares the text of each SVG with the editable scene, checks that the browser can decode the artwork and verifies that every board appears in context and in the index. Run it from the web package with `node --test src/content/compiler/_boards.test.mjs`.

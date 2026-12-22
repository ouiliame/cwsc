# CWScript print collection

The [Field Manual](field-manual.pdf) is a 24-page A5 booklet. The [posters](department-posters.pdf) share a six-page landscape A4 file. Each illustration comes from the [plate collection](../plates.json). The PDF keeps the type outside the image so readers can select text and follow links.

## Build the PDFs

Install the workspace dependencies first. The typesetter uses the workspace copy of Figtree and asks Fontconfig for DejaVu Sans Mono in regular and bold. Install those fonts and the Poppler utilities for `pdftoppm`. The preview step also uses the workspace copy of `sharp`.

From the repository root, use a Python environment with the following dependencies. The versions below are the ones used for this issue.

```sh
python3 -m pip install reportlab==5.2.0 fonttools==4.69.1 brotli==1.2.1 svglib==2.6.0
python3 -B packages/brand/print/press.py
```

Edit `chapters.py` for the manual. Each listing comes directly from a [cookbook contract](../../../apps/web/src/content/cookbook/contracts). Check the recipe anchor when you rename a heading. The site previews and poster layouts read the same ordered subjects from `posters.json`.

The typesetter checks the line widths and space above the footer. Review the regenerated pages at actual size, including the page numbers and links in the contents. Print the manual in reading order on A5 paper or use booklet imposition on A4.

## Build the site plan and pins

```sh
node packages/brand/print/draw.mjs
```

The order of `tools.json` determines the building numbers and the web directory. Each row supplies the icon name, label, destination and description. The standalone SVG links to cwscript.com. The [Department page](../../../apps/web/src/content/department/_Plan.astro) applies the configured site base path when it embeds the drawing.

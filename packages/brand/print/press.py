"""Typeset the field manual and six A4 sheets. Run after workspace installation."""

from functools import cache
from io import BytesIO
from pathlib import Path
import re
import subprocess
import os
import json
from datetime import datetime, timezone

from fontTools.ttLib import TTFont as SourceFont
from fontTools.varLib.instancer import instantiateVariableFont
from reportlab import rl_config
from reportlab.graphics import renderPDF
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4, A5, landscape
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from svglib.svglib import svg2rlg

from chapters import chapters

HERE = Path(__file__).resolve().parent
posters = json.loads((HERE / "posters.json").read_text())
BRAND = HERE.parent
ROOT = BRAND.parents[1]
SOURCE = ROOT / "apps/web/src/content/cookbook/contracts"
PAPER, INK, ACCENT = "#fff9ec", "#20211e", "#ff7700"
SITE = "https://cwscript.com/"
WIDTH, HEIGHT = A5
M = 34
BODY = WIDTH - 2*M
logo = svg2rlg(str(BRAND / "logo.svg"))


def fonts():
    figtree = ROOT / "node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2"
    for name, weight in [("Text", 465), ("Heavy", 820)]:
        face = instantiateVariableFont(SourceFont(figtree), {"wght": weight})
        face.flavor = None
        stream = BytesIO()
        face.save(stream)
        stream.seek(0)
        # Give the two static instances distinct internal names for PDF subsetting.
        font = TTFont(name, stream)
        font.face.name = ("Figtree-" + name).encode()
        pdfmetrics.registerFont(font)
    for name, style in [("Mono", "Book"), ("Bold", "Bold")]:
        file = subprocess.check_output(["fc-match", "-f", "%{file}", "DejaVu Sans Mono:style="+style], text=True)
        pdfmetrics.registerFont(TTFont(name, file))


def book(name, title, size):
    c = Canvas(str(HERE / name), pagesize=size, pageCompression=1, invariant=0)
    c.setTitle(title)
    c.setAuthor("CWScript")
    c.setSubject("Terran One / Department of Public Works / 22 December 2026")
    return c


def box(c, x, y, w, h, color):
    c.setFillColor(HexColor(color))
    c.rect(x, y, w, h, fill=1, stroke=0)


def mark(c, x, y, size):
    c.saveState()
    c.translate(x, y)
    c.scale(size/logo.width, size/logo.height)
    renderPDF.draw(logo, c, 0, 0)
    c.restoreState()


def text(c, x, y, value, font="Mono", size=9, color=INK, right=False, limit=BODY):
    width = pdfmetrics.stringWidth(value, font, size)
    assert width <= limit + .1, (value, width, limit)
    c.setFillColor(HexColor(color))
    c.setFont(font, size)
    (c.drawRightString if right else c.drawString)(x, y, value)
    return width


def paragraph(c, top, value, size=12.7, color=INK, width=BODY, font="Text"):
    for line in simpleSplit(value, font, size, width):
        text(c, M, top, line, font, size, color)
        top -= size*1.33
    return top - 8


@cache
def plate_source(name):
    # PDF supports JPEG natively. Keep the original pixel dimensions.
    jpg = subprocess.check_output([
        "node", "--input-type=module", "-e",
        "import sharp from 'sharp'; process.stdout.write(await sharp(process.argv[1]).jpeg({quality:82, mozjpeg:true}).toBuffer())",
        str(BRAND / "illustrations" / (name+".webp")),
    ], cwd=HERE)
    return ImageReader(BytesIO(jpg))


def plate(c, name, x, top, width):
    # Leave every plate uncropped. Poppler sees live type outside its inked area.
    src = plate_source(name)
    w, h = src.getSize()
    bottom = top - width*h/w
    c.drawImage(src, x, bottom, width, top-bottom, mask="auto")
    return bottom


def index(c, page, title):
    c.bookmarkPage("p"+str(page))
    c.addOutlineEntry(title, "p"+str(page))


def frame(c, page, label, title, night=False):
    bg, fg = (INK, PAPER) if night else (PAPER, INK)
    box(c, 0, 0, WIDTH, HEIGHT, bg)
    for y in [HEIGHT-47, 43]:
        box(c, M, y, BODY, .8, fg)
    box(c, M, HEIGHT-38, 9, 9, ACCENT)
    text(c, M+16, HEIGHT-37, "CWS  /  FIELD MANUAL", "Bold", 9, fg)
    text(c, WIDTH-M, HEIGHT-37, label, "Mono", 9, fg, True)
    text(c, M, HEIGHT-86, title, "Heavy", 28, fg)
    text(c, M, 24, "TERRAN ONE    /    22 DEC 2026", "Mono", 8, fg)
    text(c, WIDTH-M, 23, f"{page:02d} / 24", "Bold", 9, fg, True)


def link(c, y, label, url, night=False):
    box(c, M, y-4, 14, 14, ACCENT)
    text(c, M+3, y-1, ">", "Bold", 12)
    width = text(c, M+21, y-1, label, "Bold", 9.6, PAPER if night else INK)
    c.linkURL(SITE + url, (M, y-6, M+22+width, y+12), relative=0, thickness=0)


def cover(c):
    index(c, 1, "CWScript Field Manual")
    box(c, 0, 0, WIDTH, HEIGHT, INK)
    mark(c, M, 489, 72)
    text(c, WIDTH-M, 549, "TERRAN ONE", "Bold", 11, PAPER, True)
    text(c, WIDTH-M, 531, "DEPARTMENT OF PUBLIC WORKS", "Mono", 9, PAPER, True)
    text(c, WIDTH-M, 493, "22 DEC 2026   /   FM 01", "Mono", 9, PAPER, True)
    text(c, M-1, 428, "CWScript", "Bold", 50, PAPER)
    text(c, M-2, 367, "Field Manual", "Heavy", 56, PAPER)
    text(c, M, 330, "Reading and testing CosmWasm contracts", "Text", 16, PAPER)
    plate(c, "hero", 0, 298, WIDTH)
    box(c, M, 64, BODY, 1, ACCENT)
    text(c, M, 39, "TARGET   /   cosmwasm-std 1.5", "Bold", 10, PAPER)
    text(c, WIDTH-M, 39, "cwscript.com", "Mono", 9, PAPER, True)
    c.showPage()


def contents(c):
    index(c, 2, "Contents")
    frame(c, 2, "FM 01", "Contents")
    rows = [(3, "Run a contract")] + [(4+i*2, ch[1]) for i, ch in enumerate(chapters)] + [(24, "Compiler checks")]
    for i, (page, title) in enumerate(rows):
        y = 467 - 32*i
        box(c, M, y-10, BODY, .5, "#aea99e")
        text(c, M, y, title, "Text", 13.8)
        text(c, WIDTH-M, y, f"{page:02d}", "Bold", 11, right=True)
        c.linkRect(title, "p"+str(page), (M, y-8, WIDTH-M, y+16), thickness=0)
    paragraph(c, 80, "Each listing links to an editable copy of the same contract in the cookbook. The page numbers open the corresponding chapters.", 10.8)
    c.showPage()
    index(c, 3, "Run a contract")
    frame(c, 3, "LOCAL SIMULATION", "Run a contract")
    y = paragraph(c, 473, "A smart contract is a program that keeps data between calls. CosmWasm runs such programs on a blockchain. CWScript lets you write the rules of a contract and generates Rust code for the older cosmwasm-std 1.5 library.", 14)
    for i, (heading, copy) in enumerate([
        ("Create an instance", "The cookbook opens each program in a local interpreter. It creates an instance, a copy with its own address and storage. Alice is the creator in these examples."),
        ("Send a message", "Choose a sender and press a handler button. A handler is the part of the program that answers one kind of message. An execute handler can change the saved data."),
        ("Read the result", "A query reads the current value without changing it. State shows the data after the call. Trace includes attempted writes, even those the host later undoes."),
    ]):
        y -= 15
        box(c, M, y-4, 18, 18, ACCENT)
        text(c, M+5, y, str(i+1), "Bold", 12)
        text(c, M+25, y, heading, "Bold", 12)
        y = paragraph(c, y-21, copy, 12.2)
    assert y > 73, y
    link(c, 64, "Open the cookbook", "cookbook/")
    c.showPage()


def spread(c, i, data):
    name, topic, image, group, caption, lead, body, first, last, title, use, result, anchor = data
    page = 4 + 2*i
    index(c, page, topic)
    frame(c, page, f"PLATE  {i+1:02d}", topic)
    y = plate(c, image, M, 486, BODY)
    y = paragraph(c, y-15, caption, 9.6, "#555146")
    y = paragraph(c, y-9, lead, 13.5, font="Heavy")
    y = paragraph(c, y-2, body, 12.3)
    assert y >= 110, (name,y)
    for row, (op, expected) in enumerate([first, last]):
        y = 95-row*26
        box(c, M, y+17, BODY, .65, INK)
        text(c, M, y, op, "Text", 11.6)
        text(c, WIDTH-M, y, expected, "Bold", 10, right=True)
        assert pdfmetrics.stringWidth(op, "Text", 11.6)+pdfmetrics.stringWidth(expected,"Bold",10) < BODY-10
    c.showPage()
    frame(c, page+1, name+".cws", title, True)
    lines = (SOURCE / (name+".cws")).read_text().strip().splitlines()
    # Reduce the point size only for listings whose longest line needs it.
    size = min(10.4, (BODY-15)/max(pdfmetrics.stringWidth(s, "Mono", 1) for s in lines))
    assert size >= 8.5
    leading = min(14, 238/len(lines))
    top = 488
    h = len(lines)*leading + 22
    box(c, M-6, top-h, BODY+12, h, "#2c2d29")
    for number, line in enumerate(lines):
        x = M+6
        for token in re.split(r'(\b(?:contract|if|query|exec|state|event|let|return|emit|reply)\b|\$\w+|#\w+|"\w+"|\b(?:U32|U64|U128|Addr|Bool|Coin|ContractVersion)\b)', line):
            color = PAPER
            if token.startswith("#"):
                color = "#d0a9ff"
            elif token.startswith("$"):
                color = "#97ccff"
            elif token.startswith('"'):
                color = "#bcf479"
            elif token in ("contract","if","query","exec","state","event","let","return","emit","reply"):
                color = "#ff8841"
            elif token in ("U32","U64","U128","Addr","Bool","Coin","ContractVersion"):
                color = "#ffec76"
            x += text(c, x, top-19-number*leading, token, "Mono", size, color)
        assert x <= WIDTH-M
    y = top-h-30
    for copy in [use, result]:
        y = paragraph(c, y, copy, 11.75, PAPER)
    assert y >= 70, (name, y)
    link(c, 64, "Run "+name+" in the cookbook", "cookbook/"+group+"/#"+anchor, True)
    c.showPage()


def back(c):
    index(c, 24, "Compiler checks")
    frame(c, 24, "REFERENCE", "Compiler checks")
    y = paragraph(c, 469, "The inline examples run in an interpreter. Before relying on a contract, check the program that the compiler produces as well.", 14)
    for title, copy in [
        ("Rust crate", "Compile the source and inspect the diagnostics. Cargo checks the generated Rust. A placeholder such as todo!() can pass that check and still stop execution."),
        ("Contract behavior", "Call the generated entry points with the same JSON. Test an accepted request and a rejection. Compare the resulting storage and balances with the intended rule."),
        ("Chain compatibility", "Check the compiled Wasm against the intended host. A local pass cannot establish upload permission or the outcome of a transaction on that network."),
    ]:
        text(c, M, y-15, title, "Bold", 13)
        y = paragraph(c, y-36, copy, 12)
    assert y >= 117, y
    link(c, 101, "Compiler status and tests", "status/")
    link(c, 79, "Source history and credits", "credits/")
    text(c, M, 53, "CWScript is independent of CosmWasm.", "Text", 10)
    c.showPage()


def sheets():
    w,h = landscape(A4)
    c = book("department-posters.pdf", "CWScript Department Posters", (w,h))
    for i,(key, title, caption, route) in enumerate(posters,1):
        index(c, i, title)
        bg,fg = (PAPER,INK) if i%2 else (INK,PAPER)
        box(c, 0, 0, w,h,bg)
        mark(c, 27, h-87, 60)
        text(c, 106, h-37, "TERRAN ONE     /     DEPARTMENT OF PUBLIC WORKS", "Bold", 10, fg)
        text(c, 104, h-83, title, "Heavy", 43, fg, limit=w-270)
        text(c, w-29, h-37, f"PLATE    {i:02d} / 06", "Bold", 11, fg, True)
        text(c, w-29, h-79, "CWScript", "Bold", 20, fg, True)
        bottom = plate(c, key, 27, h-108, w-54)
        text(c, 27, bottom-31, caption, "Text", 18, fg, limit=w-60)
        box(c, 27, 49, w-54, 1, fg)
        text(c, 27, 27, "CWScript   /   cosmwasm-std 1.5", "Bold", 10, fg)
        url = "compiler/" if route == "compiler" else "language/"+route+"/"
        text(c, w/2, 27, "cwscript.com/"+url, "Mono", 10, fg)
        text(c, w-27, 27, "22 DEC 2026", "Mono", 10, fg, True)
        c.linkURL(SITE+url, (w/2, 20, w-150, 42), thickness=0)
        c.showPage()
    c.save()


def preview(name, page, width, slug):
    data = subprocess.check_output([
        "pdftoppm", "-f", str(page), "-l", str(page), "-singlefile", "-png",
        "-scale-to-x", str(width), "-scale-to-y", "-1", str(HERE / (name + ".pdf"))
    ])
    subprocess.run([
        "node", "--input-type=module", "-e",
        "import sharp from 'sharp'; import fs from 'node:fs'; "
        "await sharp(fs.readFileSync(0)).webp({quality:83}).toFile(process.argv[1])",
        str(HERE / "previews" / (slug+".webp")),
    ], input=data, check=True, cwd=HERE)


if __name__ == "__main__":
    # Write JPEG bytes directly. ASCII85 bloats the plates and makes Git
    # treat PDF streams as lines of source in a change review.
    rl_config.useA85 = False
    # Make the PDF metadata reproducible and match the printed issue date.
    issue = datetime(2026, 12, 22, 13, tzinfo=timezone.utc)
    os.environ["SOURCE_DATE_EPOCH"] = str(int(issue.timestamp()))
    fonts()
    manual = book("field-manual.pdf", "CWScript Field Manual", A5)
    cover(manual)
    contents(manual)
    for number, chapter in enumerate(chapters):
        spread(manual, number, chapter)
    back(manual)
    manual.save()
    sheets()
    (HERE / "previews").mkdir(exist_ok=True)
    for page in [1, 10, 11]:
        preview("field-manual", page, 530, "page-"+str(page))
    for page in range(1, len(posters)+1):
        preview("department-posters", page, 760, "plate-"+str(page))

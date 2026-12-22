"""Rebuild the one-page CWScript handout with ReportLab, Node and Sharp."""
import os
from pathlib import Path
from io import BytesIO
from subprocess import check_output

from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfgen.canvas import Canvas

root = Path(__file__).resolve().parent
os.environ.setdefault("SOURCE_DATE_EPOCH", "1797897600")
page = Canvas(str(root / "cwscript.pdf"), pagesize=(612, 792), invariant=1)
page.setTitle("CWScript | CosmWasm smart contracts")
page.setCreator("CWScript")
page.setAuthor("CWScript")
page.setSubject("Counter messages and storage in CWScript for cosmwasm-std 1.5")
dark, code, orange, white = "#1b1b1b", "#262626", "#ff7700", "#f4f4f4"


def image(file, width, x, top, size):
    script = """const img = require('sharp')(process.argv[1], {density: 240})
        .resize(Number(process.argv[2]));
        (process.argv[1].endsWith(".svg") ? img.png() : img.jpeg({quality:90}))
            .toBuffer().then(s=>process.stdout.write(s))"""
    data = check_output(["node", "-e", script, file, str(size)], cwd=root)
    reader = ImageReader(BytesIO(data))
    w, h = reader.getSize()
    height = h * width / w
    page.drawImage(reader, x, top - height, width, height, mask="auto")


def box(x, y, w, h, color):
    page.setFillColor(HexColor(color))
    page.rect(x, y, w, h, fill=1, stroke=0)


def label(x, y, text, face="Helvetica", size=12, color=dark):
    page.setFillColor(HexColor(color))
    page.setFont(face, size)
    page.drawString(x, y, text)


def para(x, y, w, text, size=12):
    for line in simpleSplit(text, "Helvetica", size, w):
        label(x, y, line, size=size)
        y -= size * 1.36
    return y


def link(x, y, text, dest, color=white):
    label(x, y, text, "Courier-Bold", 11, color)
    page.linkURL(dest, (x, y-5, x+len(text)*6.6, y+12), relative=0)


box(0, 0, 612, 792, "#fcfaf5")
box(0, 702, 612, 90, dark)
image("../lockup-cosmwasm.svg", 224, 34, 773, 960)
link(449, 743, "cwscript.com/tour", "https://cwscript.com/tour/", orange)
image("../illustrations/hero.webp", 612, 0, 702, 1530)
label(34, 388, "The counter has advanced by one.", "Courier", 9)
label(34, 350, "Smart contracts in CWScript", "Courier-Bold", 25)
para(34, 325, 540, "CWScript is a programming language for CosmWasm, a system for running smart contracts on a blockchain. Each message appears beside the code that handles it. The compiler turns those declarations into Rust for the older cosmwasm-std 1.5 library.", 13)
box(34, 104, 250, 148, code)
label(50, 228, "Tally.cws", "Courier-Bold", 11, white)
box(50, 217, 217, 0.6, "#565656")
src = (root / "../../../apps/web/samples/reference/src/Tally.cws").read_text().splitlines()
first = next(i for i, line in enumerate(src) if "exec #increment" in line)
for i, line in enumerate(src[first:-1]):
    x = 50
    for word in line[2:].split(" "):
        color = {"query": "#ff7428", "exec": "#ff7428", "return": "#ff7428",
                 "U32": "#ffec76", "+=": "#e9aa16", "->": "#e9aa16"}.get(word, white)
        if word.startswith("#"):
            color = "#c49af0"
        if word.startswith("$"):
            color = "#97ccff"
        label(x, 198-i*13, word, "Courier-Bold" if word.startswith("#") else "Courier", 11, color)
        x += (len(word) + 1) * 6.6
label(304, 238, "Counter messages", "Courier-Bold", 16)
y = para(304, 215, 274, "The counter starts at zero. Send #increment twice, then ask for #count. The answer is 2. The query reads the saved number without changing it.")
para(304, y-11, 274, "The tour runs this example in a local simulation. In CWFiddle you can follow the storage write and inspect the Rust that performs it.")
box(0, 0, 612, 80, dark)
link(34, 49, "cwscript.com/tour", "https://cwscript.com/tour/", orange)
link(199, 49, "cwscript.com/rust", "https://cwscript.com/rust/")
link(417, 49, "github.com/ouiliame/cwsc", "https://github.com/ouiliame/cwsc")
label(34, 22, "CWScript is an independent project and is not affiliated with CosmWasm.", size=10, color="#d1d1d1")
page.showPage()
page.save()

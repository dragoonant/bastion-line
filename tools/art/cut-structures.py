"""Cut the structure concept sheets (art/concepts/structures/sheets) into per-structure images and a contact sheet."""
import os, importlib.util
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art", "concepts", "structures")
spec = importlib.util.spec_from_file_location("cut", os.path.join(os.path.dirname(os.path.abspath(__file__)), "cut-cards.py"))
cut = importlib.util.module_from_spec(spec); spec.loader.exec_module(cut)
JOBS = [
    ("concord.png", ["concord-bastion", "concord-carrier"]),
    ("dominion.png", ["dominion-bastion", None]),
    ("league.png", ["league-bastion", None]),
    ("carriers2.png", ["dominion-carrier", "league-carrier"]),
    ("collapse.png", ["concord-bastion-collapsed", "dominion-bastion-collapsed", "league-bastion-collapsed"]),
]
for f, ids in JOBS:
    im = Image.open(os.path.join(ROOT, "sheets", f)).convert("RGB")
    rows, cols = cut.panels(im)
    k = 0
    for r in rows:
        for c in cols:
            if k < len(ids) and ids[k]:
                im.crop((c[0], r[0], c[1], r[1])).save(os.path.join(ROOT, ids[k] + ".png"))
            k += 1
names = [f"{fa}-{k}" for k in ("bastion", "carrier", "bastion-collapsed") for fa in ("concord", "dominion", "league")]
font = ImageFont.truetype("arial.ttf", 22)
cw, ch, bar = 448, 504, 32
sheet = Image.new("RGB", (cw * 3, (ch + bar) * 3), "white"); d = ImageDraw.Draw(sheet)
for i, n in enumerate(names):
    x, y = (i % 3) * cw, (i // 3) * (ch + bar)
    d.rectangle([x, y, x + cw, y + bar], fill=(20, 24, 32)); d.text((x + 8, y + 4), n, fill="white", font=font)
    sheet.paste(Image.open(os.path.join(ROOT, n + ".png")).resize((cw, ch)), (x, y + bar))
sheet.save(os.path.join(ROOT, "contact.png"))

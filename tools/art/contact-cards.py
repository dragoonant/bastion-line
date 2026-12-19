import os, glob
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art", "cards")
try:
    font = ImageFont.truetype("arial.ttf", 22)
except OSError:
    font = ImageFont.load_default()
files = sorted(glob.glob(os.path.join(ROOT, "rigs", "*.png"))) + sorted(glob.glob(os.path.join(ROOT, "operators", "*.png")))
cw, ch, bar, per = 360, 300, 32, 6
rows = (len(files) + per - 1) // per
sheet = Image.new("RGB", (cw * per, (ch + bar) * rows), "white")
d = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    x, y = (i % per) * cw, (i // per) * (ch + bar)
    d.rectangle([x, y, x + cw, y + bar], fill=(20, 24, 32))
    d.text((x + 8, y + 4), os.path.basename(os.path.dirname(f))[:3] + ": " + os.path.splitext(os.path.basename(f))[0], fill="white", font=font)
    im = Image.open(f).convert("RGB")
    s = max(cw / im.width, ch / im.height)
    im = im.resize((int(im.width * s), int(im.height * s)))
    l, t = (im.width - cw) // 2, (im.height - ch) // 2
    sheet.paste(im.crop((l, t, l + cw, t + ch)), (x, y + bar))
sheet.save(os.path.join(ROOT, "contact.png"))
print(sheet.size, len(files))

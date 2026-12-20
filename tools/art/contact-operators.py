import json, os
from PIL import Image, ImageDraw, ImageFont
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
d = os.path.join(root, "public", "art", "operators")
m = json.load(open(os.path.join(d, "manifest.json")))
ids = list(m)
try: font = ImageFont.truetype("arial.ttf", 22)
except OSError: font = ImageFont.load_default()
cols, cs, bar = 6, 256, 34
rows = (len(ids) + cols - 1) // cols
sheet = Image.new("RGB", (cols * cs, rows * (cs + bar)), "white")
dr = ImageDraw.Draw(sheet)
for i, k in enumerate(ids):
    x, y = (i % cols) * cs, (i // cols) * (cs + bar)
    dr.rectangle([x, y, x + cs, y + bar], fill=(20, 24, 32))
    dr.text((x + 8, y + 6), k, fill="white", font=font)
    sheet.paste(Image.open(os.path.join(d, m[k])).convert("RGB").resize((cs, cs)), (x, y + bar))
sheet.save(os.path.join(root, "art", "operators", "contact.png")); print(sheet.size, len(ids))

import os
from PIL import Image, ImageDraw, ImageFont

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art", "audition")
items = [("A-2.8-heads.png", "A: 2.8 head-heights"), ("B-2.2-heads.png", "B: 2.2 head-heights"), ("C-3.5-heads.png", "C: 3.5 head-heights")]
try:
    font = ImageFont.truetype("arial.ttf", 40)
except OSError:
    font = ImageFont.load_default()
bar = 70
imgs = [Image.open(os.path.join(root, f)).convert("RGB") for f, _ in items]
w = max(i.width for i in imgs)
h = sum(i.height + bar for i in imgs)
sheet = Image.new("RGB", (w, h), "white")
y = 0
d = ImageDraw.Draw(sheet)
for im, (_, cap) in zip(imgs, items):
    d.rectangle([0, y, w, y + bar], fill=(20, 24, 32))
    d.text((24, y + 12), cap, fill="white", font=font)
    sheet.paste(im, (0, y + bar))
    y += bar + im.height
sheet.save(os.path.join(root, "contact.png"))
print(sheet.size)

import os
from PIL import Image, ImageDraw, ImageFont

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art", "concepts")
slugs = ["kestrel", "mistral", "gannet", "rampart", "barbican", "flint", "auger", "jackal", "gimlet"]
try:
    font = ImageFont.truetype("arial.ttf", 36)
except OSError:
    font = ImageFont.load_default()
cw, ch, bar = 432, 432, 56
sheet = Image.new("RGB", (cw * 3, (ch + bar) * 3), "white")
d = ImageDraw.Draw(sheet)
for i, s in enumerate(slugs):
    x, y = (i % 3) * cw, (i // 3) * (ch + bar)
    d.rectangle([x, y, x + cw, y + bar], fill=(20, 24, 32))
    d.text((x + 16, y + 8), s, fill="white", font=font)
    sheet.paste(Image.open(os.path.join(root, s + ".png")).convert("RGB").resize((cw, ch)), (x, y + bar))
sheet.save(os.path.join(root, "contact.png"))
print(sheet.size)

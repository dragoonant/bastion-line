import os
from PIL import Image, ImageDraw, ImageFont

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art", "concepts")
rows = [
    ["kestrel", "mistral", "gannet", "harrier", "tern", "zephyr", "albatross", "kestrel-zero"],
    ["rampart", "barbican", "flint", "basalt", "redoubt", "scarp", "granite", "tarn-wall"],
    ["auger", "jackal", "gimlet", "mattock", "weasel", "cutworm", "rivet", "deepbore"],
]
try:
    font = ImageFont.truetype("arial.ttf", 26)
except OSError:
    font = ImageFont.load_default()
cw, bar = 320, 40
sheet = Image.new("RGB", (cw * 8, (cw + bar) * 3), "white")
d = ImageDraw.Draw(sheet)
for r, row in enumerate(rows):
    for c, s in enumerate(row):
        x, y = c * cw, r * (cw + bar)
        d.rectangle([x, y, x + cw, y + bar], fill=(20, 24, 32))
        d.text((x + 10, y + 6), s, fill="white", font=font)
        sheet.paste(Image.open(os.path.join(root, s + ".png")).convert("RGB").resize((cw, cw)), (x, y + bar))
sheet.save(os.path.join(root, "contact.png"))
print(sheet.size)

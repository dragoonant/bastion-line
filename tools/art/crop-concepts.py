import os
import numpy as np
from PIL import Image

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art", "concepts")
src = {
    "kestrel": "v2raw/kestrel.png", "mistral": "v2raw/mistral-blue.png", "gannet": "v2raw/gannet-teal.png",
    "rampart": "v2raw/rampart2.png", "barbican": "v2raw/barbican-sand.png", "flint": "v2raw/flint-olive.png",
    "auger": "v2raw/auger5.png", "jackal": "v2raw/jackal-charcoal.png", "gimlet": "v2raw/gimlet-orange.png",
    "harrier": "v2raw/harrier.png", "tern": "v2raw/tern.png", "zephyr": "v2raw/zephyr.png",
    "albatross": "v2raw/albatross.png", "kestrel-zero": "v2raw/kestrel-zero2.png",
    "basalt": "v2raw/basalt.png", "redoubt": "v2raw/redoubt2.png", "scarp": "v2raw/scarp.png",
    "granite": "v2raw/granite2.png", "tarn-wall": "v2raw/tarn-wall.png",
    "mattock": "v2raw/mattock.png", "weasel": "v2raw/weasel.png", "cutworm": "v2raw/cutworm2.png",
    "rivet": "v2raw/rivet2.png", "deepbore": "v2raw/deepbore.png",
}
for slug, f in src.items():
    im = Image.open(os.path.join(root, f)).convert("RGB")
    a = np.asarray(im).astype(int)
    mask = a.min(axis=2) < 200
    ys, xs = np.where(mask)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    side = int(max(x1 - x0, y1 - y0) * 1.12)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    out = Image.new("RGB", (side, side), (255, 255, 255))
    out.paste(im, (side // 2 - cx, side // 2 - cy))
    out.save(os.path.join(root, slug + ".png"))
    print(slug, side, "bbox h", y1 - y0)

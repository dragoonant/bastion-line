"""Card frames: art/frames/frame-<rarity>.png (flat-key windows: magenta = illustration + data windows, green = faction bar)
-> public/art/frames/<rarity>.png (480x672 RGBA, windows and the outside made transparent) + manifest.json with window rects in
card pixels (240 x 336, the CardFace size)."""
import json, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "public", "art", "frames"); os.makedirs(OUT, exist_ok=True)
W, H = 480, 672
man = {"cardSize": [240, 336], "image": [W, H], "note": "Rects are [left, top, width, height] in card px (240x336). 'art' bbox of the illustration window (top-right corner clipped 24 px on the card), 'data' the text window, 'bar' the faction colour bar.", "frames": {}}
for rar in ("line", "veteran", "elite", "ace", "legend"):
    im = np.array(Image.open(os.path.join(ROOT, "art", "frames", f"frame-{rar}.png")).convert("RGB")).astype(int)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    mag = (r > 170) & (b > 170) & (g < 110)
    grn = (g > 170) & (r < 110) & (b < 110)
    white = (r > 235) & (g > 235) & (b > 235)
    lab, n = ndi.label(white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    outside = np.isin(lab, list(border))
    ys, xs = np.where(~outside)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    alpha = np.full(r.shape, 255, np.uint8)
    key = ndi.binary_dilation(mag | grn, iterations=2) | ndi.binary_dilation(outside, iterations=1)
    alpha[key] = 0
    rgba = np.dstack([im.astype(np.uint8), alpha])
    # defringe: windows' neighbours keep metal colour; recolour keyed pixels to neighbour-free black
    rgba[key, :3] = 0
    crop = Image.fromarray(rgba).crop((x0, y0, x1, y1)).resize((W, H), Image.LANCZOS)
    crop.save(os.path.join(OUT, f"{rar}.png"), optimize=True)
    sx, sy = 240 / (x1 - x0), 336 / (y1 - y0)
    def rect(mask, take):
        l2, k = ndi.label(mask)
        sizes = ndi.sum(mask, l2, range(1, k + 1))
        order = np.argsort(sizes)[::-1][:take]
        out = []
        for i in order:
            yy, xx = np.where(l2 == i + 1)
            out.append([round((xx.min() - x0) * sx), round((yy.min() - y0) * sy), round((xx.max() + 1 - xx.min()) * sx), round((yy.max() + 1 - yy.min()) * sy)])
        return sorted(out, key=lambda q: q[1])
    m2 = rect(mag, 2); gb = rect(grn, 1)
    man["frames"][rar] = {"file": f"{rar}.png", "art": m2[0], "data": m2[1], "bar": gb[0]}
    print(rar, man["frames"][rar])
json.dump(man, open(os.path.join(OUT, "manifest.json"), "w"), indent=1)

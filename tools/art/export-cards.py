"""Phase 2: crop the cut card images to the card art panel aspect and write WebP + manifests.
Card art panel (src/styles/client.css): 203 x 148 normal, 203 x 196 compact; the compact panel is the largest,
so every image is centre-cropped to 203:196 (about 1.04:1) and the normal panel centre-crops further (object-fit: cover)."""
import json, os, glob
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
ASPECT = 203 / 196
for kind in ("rigs", "operators"):
    src = os.path.join(ROOT, "art", "cards", kind)
    out = os.path.join(ROOT, "public", "art", "cards", kind)
    os.makedirs(out, exist_ok=True)
    man = {}
    for f in sorted(glob.glob(os.path.join(src, "*.png"))):
        name = os.path.splitext(os.path.basename(f))[0]
        im = Image.open(f).convert("RGB")
        w, h = im.size
        if w / h > ASPECT:
            nw = round(h * ASPECT); l = (w - nw) // 2; im = im.crop((l, 0, l + nw, h))
        else:
            nh = round(w / ASPECT); t = (h - nh) // 2; im = im.crop((0, t, w, t + nh))
        im.save(os.path.join(out, name + ".webp"), "WEBP", quality=90, method=6)
        man[name] = name + ".webp"
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(man, fh, indent=1)
    print(kind, len(man))

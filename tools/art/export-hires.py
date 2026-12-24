"""Sharper-cards export: art/cards/hires/<id>.png (single renders for rigs, trimmed 2-up cuts for operators)
-> centre-crop to 203:196 -> public/art/cards/rigs|operators/<id>.webp (+ manifest.json). Rigs are the 24 chassis ids.
The first-pass art (about 400 px) is kept in art/cards/v1/ as the fallback source."""
import json, os, glob
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
ASPECT = 203 / 196
MAXW = 1200
RIGS = set(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(ROOT, "art", "cards", "rigs", "*.png")))
for kind in ("rigs", "operators"):
    out = os.path.join(ROOT, "public", "art", "cards", kind)
    man = json.load(open(os.path.join(out, "manifest.json")))
    n = 0
    for f in sorted(glob.glob(os.path.join(ROOT, "art", "cards", "hires", "*.png"))):
        name = os.path.splitext(os.path.basename(f))[0]
        if (name in RIGS) != (kind == "rigs"):
            continue
        im = Image.open(f).convert("RGB")
        w, h = im.size
        if w / h > ASPECT:
            nw = round(h * ASPECT); l = (w - nw) // 2; im = im.crop((l, 0, l + nw, h))
        else:
            nh = round(w / ASPECT); t = (h - nh) // 2; im = im.crop((0, t, w, t + nh))
        if im.size[0] > MAXW:
            im = im.resize((MAXW, round(MAXW / ASPECT)), Image.LANCZOS)
        im.save(os.path.join(out, name + ".webp"), "WEBP", quality=88, method=6)
        man[name] = name + ".webp"; n += 1
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(dict(sorted(man.items())), fh, indent=1)
    print(kind, n, "exported;", len(man), "in manifest")

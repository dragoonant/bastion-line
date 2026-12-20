"""Cut card-art sheets into single images by finding the white gutters.
usage: python tools/art/cut-cards.py  (edit JOBS below). Phase 1 sheets live in art/cards/sheets/."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art", "cards")


def runs(mask):
    """index ranges where mask is True"""
    out, start = [], None
    for i, v in enumerate(mask):
        if v and start is None:
            start = i
        elif not v and start is not None:
            out.append((start, i)); start = None
    if start is not None:
        out.append((start, len(mask)))
    return [r for r in out if r[1] - r[0] > 60]


def panels(im):
    a = np.asarray(im.convert("RGB")).astype(int)
    white = a.min(axis=2) > 235
    cols = runs(white.mean(axis=0) < 0.9)
    rows = runs(white.mean(axis=1) < 0.9)
    return rows, cols


JOBS = [
    # (sheet file, kind, ids in reading order); None = skip that panel
    ("rigs1.png", "rigs", [None, None, None, "barbican", "auger", "jackal"]),
    ("rigs1b.png", "rigs", ["mistral", "rampart"]),
    ("rigs2.png", "rigs", [None, "gannet", "harrier", "tern", "zephyr"]),
    ("rigs3.png", "rigs", [None, None, "basalt", "flint", "redoubt"]),
    ("rigs4.png", "rigs", ["scarp", "granite", "tarn-wall", "gimlet", "mattock"]),
    ("rigs5.png", "rigs", ["kestrel", None, "weasel", "cutworm", "rivet", "deepbore"]),
    ("rigs6.png", "rigs", ["albatross", "kestrel-zero"]),
    ("ops1v3.png", "operators", ["ilya-varen", "maren-solvik", "odalys-brandt", "vey-marrick", "renko-tal", "selene-arkos"]),
    ("ops2.png", "operators", ["livia-corvane", "thora-ekdal", "caius-merrow", "orrin-halvard", "bohdan-krall", "katarina-voss"]),
    ("ops3.png", "operators", ["wenzel-hroch", "mirek-stahl", "gerda-lindt", "dagmar-ostrow", "joss-harrow", "hask-brennan"]),
    ("ops4.png", "operators", ["dura-quill", "pim-ottoway", "nan-sable", "ilya-varen-alt", "odalys-brandt-alt"]),
]
if __name__ == "__main__":
    for f, kind, ids in JOBS:
        im = Image.open(os.path.join(ROOT, "sheets", f)).convert("RGB")
        rows, cols = panels(im)
        print(f, "rows", rows, "cols", cols)
        os.makedirs(os.path.join(ROOT, kind), exist_ok=True)
        k = 0
        for r in rows:
            for c in cols:
                if k < len(ids) and ids[k]:
                    im.crop((c[0], r[0], c[1], r[1])).save(os.path.join(ROOT, kind, ids[k] + ".png"))
                k += 1

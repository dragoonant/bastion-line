"""Tile screenshot sheets (system Python with Pillow):

    python tools/models/combine.py review <id> [<id> ...]   melee + shoot + guard sheets of a chassis in one image,
                                                            written to art/models/raw/<id>/review.png (for checking)
    python tools/models/combine.py turnarounds              every chassis in public/models/manifest.json, written to
                                                            docs/status/models/all-turnarounds-<count>.png
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHOTS = os.path.join(ROOT, 'docs', 'status', 'models')


def stack(paths, cols, scale):
    ims = [Image.open(p).convert('RGB') for p in paths]
    w, h = int(ims[0].width * scale), int(ims[0].height * scale)
    rows = (len(ims) + cols - 1) // cols
    out = Image.new('RGB', (w * cols, h * rows), (112, 120, 132))
    for i, im in enumerate(ims):
        out.paste(im.resize((w, h), Image.LANCZOS), ((i % cols) * w, (i // cols) * h))
    return out


if sys.argv[1] == 'review':
    for uid in sys.argv[2:]:
        out = os.path.join(ROOT, 'art', 'models', 'raw', uid, 'review.png')
        stack([os.path.join(SHOTS, f'{uid}-{c}.png') for c in ('melee', 'shoot', 'guard')], 1, 0.62).save(out)
        print(out)
else:
    ids = sorted(json.load(open(os.path.join(ROOT, 'public', 'models', 'manifest.json'), encoding='utf-8'))['models'])
    out = os.path.join(SHOTS, f'all-turnarounds-{len(ids)}.png')
    stack([os.path.join(SHOTS, f'{uid}-turnaround.png') for uid in ids], 3, 0.5).save(out, optimize=True)
    print(out, len(ids))

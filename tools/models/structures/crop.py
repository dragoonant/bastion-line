r"""Enlarge part of an inspect view:  python tools/models/structures/crop.py <id> <top|front|side> <h0> <v0> <h1> <v1> [scale]

h and v are in units along the image's right and up axes (as labelled on the grid). Writes inspect_crop.png beside
the inspect views. Needs the mesh bounds, which it reads back from the grid: the views carry 2 units of margin.
"""
import json
import os
import sys

from PIL import Image

uid, view = sys.argv[1], sys.argv[2]
h0, v0, h1, v1 = map(float, sys.argv[3:7])
scale = float(sys.argv[7]) if len(sys.argv) > 7 else 2
d = os.path.join('art', 'models', 'raw', 'structures', uid)
b = json.load(open(os.path.join(d, 'inspect_bounds.json')))
ih, iv = {'top': (0, 1), 'front': (1, 2), 'side': (0, 2)}[view]
im = Image.open(os.path.join(d, f'inspect_{view}.png'))
ppu = b['ppu']
ch, cv = (b['lo'][ih] + b['hi'][ih]) / 2, (b['lo'][iv] + b['hi'][iv]) / 2
X = lambda val: im.width / 2 + (val - ch) * ppu
Y = lambda val: im.height / 2 - (val - cv) * ppu
c = im.crop((int(X(h0)), int(Y(v1)), int(X(h1)), int(Y(v0))))
c = c.resize((int(c.width * scale), int(c.height * scale)), Image.LANCZOS)
c.save(os.path.join(d, 'inspect_crop.png'))
print(c.size)

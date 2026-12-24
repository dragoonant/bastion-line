"""Cut the 2-up operator sheets in art/cards/hires/sheets into art/cards/hires/<id>.png (long side ~704)."""
import os
import numpy as np
from PIL import Image
H = os.path.join(os.path.dirname(__file__), '..', '..', 'art', 'cards', 'hires')
JOBS = [('ops-a', 'ilya-varen', 'maren-solvik'), ('ops-b', 'odalys-brandt', 'vey-marrick'),
        ('ops-c', 'renko-tal', 'selene-arkos'), ('ops-d', 'livia-corvane', 'thora-ekdal'),
        ('ops-e', 'caius-merrow', 'orrin-halvard'), ('ops-f', 'bohdan-krall', 'katarina-voss'),
        ('ops-g', 'wenzel-hroch', 'mirek-stahl'), ('ops-h', 'gerda-lindt', 'dagmar-ostrow'),
        ('ops-i', 'joss-harrow', 'hask-brennan'), ('ops-j', 'dura-quill', 'pim-ottoway'),
        ('ops-k', 'nan-sable', 'ilya-varen-alt')]
def trim(c):
    g = np.array(c.convert('L')).astype(float)
    rows = np.where(g.mean(axis=1) < 235)[0]; cols = np.where(g.mean(axis=0) < 235)[0]
    return c.crop((cols[0] + 2, rows[0] + 2, cols[-1] - 1, rows[-1] - 1))
for sheet, a, b in JOBS:
    im = Image.open(os.path.join(H, 'sheets', sheet + '.png')).convert('RGB')
    w, h = im.size
    col = np.array(im.convert('L')).astype(float).mean(axis=0)
    mid = range(int(w * .4), int(w * .6))
    white = [x for x in mid if col[x] > 240]
    if white:
        l, r = min(white), max(white)
    else:
        l = r = w // 2
    for name, box in ((a, (0, 0, l, h)), (b, (r + 1, 0, w, h))):
        c = trim(im.crop(box))
        c.save(os.path.join(H, name + '.png'))
        print('  ', name, c.size)
    print(sheet, w, h, 'gutter', l, r)

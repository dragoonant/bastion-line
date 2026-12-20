"""Slice a 3x2 operator sheet (thin white gutters) into 512x512 portraits.
python -I tools/art/slice-operators.py <sheet.png> <out-dir> id1,id2,id3,id4,id5,id6
"""
import os, sys
import numpy as np
from PIL import Image

sheet, out, names = sys.argv[1], sys.argv[2], sys.argv[3].split(',')
im = Image.open(sheet).convert('RGB')
a = np.asarray(im).astype(int)
white = (a.min(axis=2) > 235)

def runs(frac_axis, n):
    # find n content spans separated by gutter lines that are mostly white
    gut = frac_axis > 0.9
    spans, start = [], None
    for i, g in enumerate(gut):
        if not g and start is None: start = i
        if g and start is not None:
            if i - start > 40: spans.append((start, i))
            start = None
    if start is not None and len(gut) - start > 40: spans.append((start, len(gut)))
    return spans

cols = runs(white.mean(axis=0), 3)
rows = runs(white.mean(axis=1), 2)
print('cols', cols, 'rows', rows)
if len(cols) != 3 or len(rows) != 2:
    W, H = im.size
    cols = [(round(i * W / 3), round((i + 1) * W / 3)) for i in range(3)]
    rows = [(round(i * H / 2), round((i + 1) * H / 2)) for i in range(2)]
    print('fallback equal grid')
os.makedirs(out, exist_ok=True)
for i, n in enumerate(names):
    c, r = cols[i % 3], rows[i // 3]
    p = im.crop((c[0] + 4, r[0] + 4, c[1] - 4, r[1] - 4))
    s = min(p.size)
    x, y = (p.width - s) // 2, (p.height - s) // 2
    p.crop((x, y, x + s, y + s)).resize((512, 512), Image.LANCZOS).save(os.path.join(out, n + '.png'))
    print(n, p.size)

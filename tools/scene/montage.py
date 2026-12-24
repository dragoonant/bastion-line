"""python tools/scene/montage.py out.png cols w h in1.png in2.png ...  (contact sheet of frames, scaled to w x h each)"""
import sys
from PIL import Image
out, cols, w, h, *ins = sys.argv[1:]
cols, w, h = int(cols), int(w), int(h)
rows = (len(ins) + cols - 1) // cols
sh = Image.new('RGB', (cols * w, rows * h))
for k, p in enumerate(ins):
    sh.paste(Image.open(p).convert('RGB').resize((w, h)), ((k % cols) * w, (k // cols) * h))
sh.save(out)

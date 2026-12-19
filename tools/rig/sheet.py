r"""Tile the inspect renders of one machine into contact sheets (art/models/raw/<id>/sheet_*.png), for review.

  %USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\rig\sheet.py <id>
"""
import glob
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
work = os.path.join(os.path.dirname(os.path.dirname(HERE)), 'art', 'models', 'raw', sys.argv[1])


def sheet(name, files, cols=4, cell=560, crop=None):
    files = [f for f in files if os.path.exists(f)]
    if not files:
        return
    rows = (len(files) + cols - 1) // cols
    im = Image.new('RGB', (cols * cell, rows * cell), 'white')
    for i, f in enumerate(files):
        tile = Image.open(f).convert('RGB')
        if crop:
            tile = tile.crop(crop)
        im.paste(tile.resize((cell, cell)), ((i % cols) * cell, (i // cols) * cell))
    im.save(os.path.join(work, name))
    print(os.path.join(work, name))


p = lambda n: os.path.join(work, n)
sheet('sheet_grid.png', [p('rig_grid_front.png'), p('rig_grid_side.png'), p('rig_grid_top.png')], cols=3, cell=800)
sheet('sheet_rig.png', [p('rig_joints_front.png'), p('rig_joints_side.png'), p('rig_weights_front.png'), p('rig_weights_side.png')], cols=2, cell=800)
front = sorted(glob.glob(p('rig_pose_*_front.png')))
side = sorted(glob.glob(p('rig_pose_*_side.png')))
sheet('sheet_poses.png', front + side, cols=len(front) or 1, cell=400, crop=(80, 100, 720, 740))

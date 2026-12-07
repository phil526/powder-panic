# Cut a four-figure turnaround sheet (front, three-quarter, side, back in one row on a plain background)
# into four 1024-pixel squares for the image-to-3D generator.
#   python3 cut_turnaround.py <sheet.png> <out-prefix>      ->  <out-prefix>-front.png, -threequarter.png, -side.png, -back.png
import sys
import numpy as np
from PIL import Image

src, prefix = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
a = np.array(im).astype(np.int32)
bg = np.median(a[:40].reshape(-1, 3), axis=0)
fig = (np.abs(a - bg).sum(axis=2) > 40)
cols = fig.sum(axis=0) > 3
runs, start = [], None
for x, on in enumerate(cols):
    if on and start is None: start = x
    if not on and start is not None:
        if x - start > 60: runs.append((start, x))
        start = None
if start is not None: runs.append((start, len(cols)))
assert len(runs) == 4, f'expected four figures, found {len(runs)}: {runs}'
boxes = []
for x0, x1 in runs:
    rows = np.where(fig[:, x0:x1].sum(axis=1) > 3)[0]
    boxes.append((x0, rows[0], x1, rows[-1] + 1))
scale = min(960 / max(b[3] - b[1] for b in boxes), 960 / max(b[2] - b[0] for b in boxes))
foot = max(b[3] for b in boxes)
for name, (x0, y0, x1, y1) in zip(['front', 'threequarter', 'side', 'back'], boxes):
    crop = im.crop((x0 - 6, y0 - 6, x1 + 6, foot + 6))
    crop = crop.resize((round(crop.width * scale), round(crop.height * scale)), Image.LANCZOS)
    sq = Image.new('RGB', (1024, 1024), tuple(int(v) for v in bg))
    sq.paste(crop, ((1024 - crop.width) // 2, 1024 - 32 - crop.height))
    sq.save(f'{prefix}-{name}.png')
    print(name, (x0, y0, x1, y1), crop.size)

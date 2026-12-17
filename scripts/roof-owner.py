"""uv run --with numpy --with pillow --with scipy python scripts/roof-owner.py"""
import json
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

base = Path(__file__).resolve().parents[1] / 'assets/victorian'
layout = json.loads((base / 'layout.json').read_text())
rects = {r['name']: r for r in layout['rects']}
full, start = [np.asarray(Image.open(base / name)) for name in ('depth.png', 'start-depth.png')]
changed = np.any(full[:, :, :2] != start[:, :, :2], axis=2)
y, x = np.where(changed)
h, w = changed.shape
z = .5 + (full[y, x, 0] / 255 + full[y, x, 1] / 65025) * 219.5 + .07
wx = ((x + .5) / w * 2 - 1) * z / 2.1109867
wz = 56 - z
owner = np.zeros((h, w), dtype=np.uint8)
# Only trust depth inside a missing house. Mixed edge samples belong to the nearest solid silhouette.
for i, door in enumerate(layout['doors']):
    if not i or i % 2:
        continue
    r = rects[door['house']]
    inside = ((wx >= r['x0'] - .65) & (wx <= r['x1'] + .65) &
              (wz >= -r['y1'] - .65) & (wz <= -r['y0'] + .65))
    assert inside.any(), door['house']
    owner[y[inside], x[inside]] = i + 1
print('Unassigned depth differences:', np.sum(changed & (owner == 0)))
dist, indices = distance_transform_edt(owner == 0, return_indices=True)
# Include the antialiased color fringe even where the depth sample hit the background.
mask = np.where(dist <= 4, owner[tuple(indices)], 0).astype(np.uint8)
print('Plots:', len(np.unique(mask)) - 1, 'uncovered:', np.sum(changed & (mask == 0)))
Image.fromarray(mask).save(base / 'roof-owner.png')

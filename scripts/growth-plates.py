#!/usr/bin/env python3
"""Build integer house IDs and approximate clean plates from the Victorian render.

Run with Python plus numpy, scipy, Pillow and opencv-python-headless installed.
No source render is changed. Hidden scenery cannot be recovered from a beauty pass.
"""
from pathlib import Path
import argparse
import json

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage


def make_mask(depth, layout):
    h, w = depth.shape[:2]
    # world.js PerspectiveCamera(30, 4/3, .5, 220); victorian.js uBias=.07.
    z = .5 + (depth[..., 0].astype(np.float32) / 255
              + depth[..., 1].astype(np.float32) / 65025) * 219.5 + .07
    yy, xx = np.mgrid[:h, :w].astype(np.float32)
    nx, ny = (xx + .5) / w * 2 - 1, 1 - (yy + .5) / h * 2
    wx = nx / 2.1109867 * z
    wy = 17 + (ny / 3.7531987 - .2027273) * z
    wz = 56 - z
    rects = {r['name']: r for r in layout['rects']}
    ids = np.zeros((h, w), np.uint8)
    distance = np.full((h, w), np.inf, np.float32)
    for i, door in enumerate(layout['doors'], 1):
        r = rects[door['house']]
        p = .65
        raw = ((wx >= r['x0'] - p) & (wx <= r['x1'] + p)
               & (wz >= -r['y1'] - p) & (wz <= -r['y0'] + p) & (wy > .22))
        # Close anti-alias stippling, not large foreground-tree occlusions.
        closed = cv2.morphologyEx(raw.astype(np.uint8), cv2.MORPH_CLOSE,
                                  cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))) > 0
        holes = ndimage.binary_fill_holes(closed) & ~closed
        comps, count = ndimage.label(holes)
        sizes = np.bincount(comps.ravel())
        closed |= holes & (sizes[comps] <= 96)
        dist = ndimage.distance_transform_edt(~closed)
        take = (dist <= 2) & (dist < distance)
        ids[take], distance[take] = i, dist[take]
    return ids, (wx, wy, wz)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets', type=Path, default=Path(__file__).resolve().parents[1] / 'assets/victorian')
    parser.add_argument('--preview', type=Path)
    args = parser.parse_args()
    p = args.assets
    layout = json.loads((p / 'layout.json').read_text())
    depth = np.asarray(Image.open(p / 'depth.png').convert('RGB'))
    ids, world = make_mask(depth, layout)
    rgb = np.zeros((*ids.shape, 3), np.uint8)
    rgb[..., 0] = ids
    Image.fromarray(rgb).save(p / 'growth-mask.png')
    mask = (ids > 0).astype(np.uint8) * 255
    for name in ('day', 'dusk', 'night'):
        source = np.asarray(Image.open(p / f'{name}.webp').convert('RGB'))
        result = cv2.inpaint(source, mask, 5, cv2.INPAINT_TELEA)
        Image.fromarray(result).save(p / f'growth-{name}.webp', lossless=True, method=6)
        if args.preview and name == 'day':
            args.preview.mkdir(parents=True, exist_ok=True)
            Image.fromarray(result).save(args.preview / 'growth-day.png')
            colors = np.random.default_rng(10).integers(50, 255, (256, 3), dtype=np.uint8)
            overlay = source.copy()
            overlay[ids > 0] = (source[ids > 0] * .3 + colors[ids[ids > 0]] * .7).astype(np.uint8)
            Image.fromarray(overlay).save(args.preview / 'mask-overlay.png')
    counts = np.bincount(ids.ravel(), minlength=len(layout['doors']) + 1)
    print(json.dumps({'size': list(ids.shape[::-1]), 'encoding': 'RGB8 PNG: R=door index+1; G=B=0; 0=keep',
                      'masked_pixels': int((ids > 0).sum()),
                      'houses': [{'id': i, 'house': d['house'], 'pixels': int(counts[i])}
                                 for i, d in enumerate(layout['doors'], 1)]}, indent=2))


if __name__ == '__main__':
    main()

"""
Cut the taskbar stage platforms out of a sheet into transparent PNGs.

The sheet holds a few long platforms stacked vertically on white paper. Each
band is trimmed and the paper around it made transparent; the pale clouds at
the ends are kept by only treating paper that touches the border as background.

    python scripts/stage_bg.py platforms.webp [--out client/public/pets/stage]
"""

from __future__ import annotations

import argparse
import pathlib

import numpy as np
from PIL import Image
from scipy import ndimage


def bands(sheet: Image.Image, min_h: int = 20) -> list[tuple[int, int]]:
    a = np.asarray(sheet.convert("RGB")).astype(np.int16)
    ink = (np.abs(a - 255).max(axis=2) > 24).sum(axis=1) > 3
    out, y = [], 0
    while y < len(ink):
        if ink[y]:
            start = y
            while y < len(ink) and ink[y]:
                y += 1
            if y - start >= min_h:
                out.append((start, y))
        else:
            y += 1
    return out


def cut(img: Image.Image, tol: int = 9, soft_lo: int = 5, soft_hi: int = 22) -> Image.Image:
    """White paper around the platform becomes transparent; pale clouds stay."""
    rgb = np.asarray(img.convert("RGB")).astype(np.int16)
    white = np.array([255, 255, 255], dtype=np.int16)
    bg = np.all(np.abs(rgb - white) <= tol, axis=2)
    lab, _ = ndimage.label(bg)
    border = set(lab[0].tolist()) | set(lab[-1].tolist()) | set(lab[:, 0].tolist()) | set(lab[:, -1].tolist())
    border.discard(0)
    outside = np.isin(lab, list(border)) if border else np.zeros_like(bg)
    dist = np.abs(rgb - white).max(axis=2).astype(np.float32)
    soft = np.clip((dist - soft_lo) / max(1, soft_hi - soft_lo), 0, 1)
    # Inside the platform everything stays opaque; the paper around it goes.
    inside = ~outside
    halo = ndimage.binary_dilation(inside, np.ones((7, 7))) & outside
    alpha = np.where(inside, 1.0, np.where(halo, soft, 0.0))
    alpha = np.clip(ndimage.gaussian_filter(alpha, 0.5), 0, 1)
    out = Image.fromarray(np.dstack([rgb.astype(np.uint8), (alpha * 255).astype(np.uint8)]))
    box = out.getbbox()
    return out.crop(box) if box else out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("--out", default="client/public/pets/stage")
    ap.add_argument("--height", type=int, default=110)
    ap.add_argument("--quality", type=int, default=86)
    args = ap.parse_args()

    sheet = Image.open(args.sheet).convert("RGB")
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    found = bands(sheet)
    for i, (y0, y1) in enumerate(found, start=1):
        band = cut(sheet.crop((0, y0, sheet.width, y1)))
        w = round(band.width * args.height / band.height)
        band.resize((w, args.height), Image.LANCZOS).save(out / f"stage-{i}.webp", quality=args.quality, method=6)
    print(f"saved {len(found)} platforms to", out.resolve())


if __name__ == "__main__":
    main()

"""
Cut the pet artwork out of the reference sheet into transparent PNGs.

The sheet is a 3x2 grid of panels; each panel holds one big hero portrait and a
row of four evolution icons. For every piece we drop the pastel background,
keep only the character (largest connected blob), trim and save a square PNG.

    python scripts/pet_art.py path/to/sheet.webp [--out client/public/pets]
"""

from __future__ import annotations

import argparse
import pathlib

import numpy as np
from PIL import Image
from scipy import ndimage

PETS = ["tomi", "bong", "mochi", "lumi", "kai", "sora"]
# Pale characters (Bông the cloud sheep) need a tighter background threshold.
TUNE = {"bong": dict(tol=10, pale=False, keep_frac=0.02, soft_lo=6, soft_hi=26)}
FORMS = ["f0", "f1", "f2", "f3"]  # baby -> legendary form

# Fractions of one panel. Tuned to the reference sheet layout.
HERO = (0.015, 0.02, 0.60, 0.73)
ROW_Y = (0.715, 0.945)
ROW_X = (0.02, 0.99)


def cut_background(img: Image.Image, tol: int = 26, keep_frac: float = 0.06, pale: bool = True, soft_lo: int = 10, soft_hi: int = 34) -> Image.Image | None:
    """Make the pastel background transparent and keep the character only."""
    rgb = np.asarray(img.convert("RGB")).astype(np.int16)
    h, w, _ = rgb.shape
    corners = np.array([rgb[0, 0], rgb[0, w - 1], rgb[h - 1, 0], rgb[h - 1, w - 1], rgb[2, w // 2]], dtype=np.int16)
    bg = np.zeros((h, w), dtype=bool)
    for c in corners:
        bg |= np.all(np.abs(rgb - c) <= tol, axis=2)
    # Pale pixels usually belong to the paper — but not for white characters.
    if pale:
        bg |= np.all(rgb > 243, axis=2)
    # Only background connected to the border counts (keeps white highlights in eyes).
    lab, n = ndimage.label(bg)
    border = set(lab[0].tolist()) | set(lab[-1].tolist()) | set(lab[:, 0].tolist()) | set(lab[:, -1].tolist())
    border.discard(0)
    outside = np.isin(lab, list(border)) if border else np.zeros_like(bg)

    fg = ~outside
    fg = ndimage.binary_closing(fg, np.ones((3, 3)))
    lab, n = ndimage.label(fg)
    if n == 0:
        return None
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    biggest = int(np.argmax(sizes)) + 1
    if sizes[biggest - 1] < fg.size * keep_frac:
        return None
    mask = ndimage.binary_fill_holes(lab == biggest)
    mask = ndimage.binary_closing(mask, np.ones((5, 5)))

    # Soft matte: the further a pixel is from the paper colour, the more opaque.
    dist = np.min(np.max(np.abs(rgb[:, :, None, :] - corners[None, None, :, :]), axis=3), axis=2).astype(np.float32)
    soft = np.clip((dist - soft_lo) / max(1, soft_hi - soft_lo), 0, 1)
    alpha = (np.where(mask, np.maximum(soft, 0.35), soft) * 255).astype(np.uint8)
    # Only around the character: everything far from it is fully transparent.
    near = ndimage.binary_dilation(mask, np.ones((9, 9)))
    alpha = np.where(near, alpha, 0)

    out = np.dstack([np.asarray(img.convert("RGB")), alpha])
    res = Image.fromarray(out)
    box = res.getbbox()
    return res.crop(box) if box else None


def square(img: Image.Image, size: int = 320, pad: float = 0.06) -> Image.Image:
    side = int(max(img.size) * (1 + pad * 2))
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(img, ((side - img.width) // 2, (side - img.height) // 2), img)
    return canvas.resize((size, size), Image.LANCZOS)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("--out", default="client/public/pets")
    ap.add_argument("--cols", type=int, default=3)
    ap.add_argument("--rows", type=int, default=2)
    args = ap.parse_args()

    sheet = Image.open(args.sheet).convert("RGB")
    pw, ph = sheet.width // args.cols, sheet.height // args.rows
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    for i, pet in enumerate(PETS):
        px, py = (i % args.cols) * pw, (i // args.cols) * ph
        panel = sheet.crop((px, py, px + pw, py + ph))

        hero = panel.crop((int(HERO[0] * pw), int(HERO[1] * ph), int(HERO[2] * pw), int(HERO[3] * ph)))
        tune = TUNE.get(pet, {})
        cut = cut_background(hero, **{"keep_frac": 0.06, **tune})
        if cut is None:
            print(f"!! {pet}: hero not found")
        else:
            square(cut, 384).save(out / f"{pet}.png")

        y0, y1 = int(ROW_Y[0] * ph), int(ROW_Y[1] * ph)
        x0, x1 = int(ROW_X[0] * pw), int(ROW_X[1] * pw)
        step = (x1 - x0) / 4
        for j, form in enumerate(FORMS):
            cell = panel.crop((int(x0 + j * step), y0, int(x0 + (j + 1) * step), y1))
            c = cut_background(cell, **{"tol": 30, "keep_frac": 0.03, **tune})
            if c is None:
                print(f"!! {pet}-{form}: not found")
                continue
            square(c, 192).save(out / f"{pet}-{form}.png")
    print("saved to", out.resolve())


if __name__ == "__main__":
    main()

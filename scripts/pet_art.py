"""
Cut the pet artwork out of a character sheet into transparent PNGs.

The sheet is a grid of cells; each cell holds one character in one form. The
background is plain paper, so a flood fill from the cell border removes it; the
largest remaining blob is the character, which is then trimmed and squared.

    python scripts/pet_art.py sheet.webp [--out client/public/pets]

Layout of the current sheet (8 columns x 3 rows): each row holds two
characters, four forms each, left to right.
"""

from __future__ import annotations

import argparse
import pathlib

import numpy as np
from PIL import Image
from scipy import ndimage

# Row by row, left half then right half.
ROWS = [("tomi", "bong"), ("mochi", "lumi"), ("kai", "sora")]
FORMS = ["f1", "f2", "f3", "f4"]  # baby -> legendary

# Pale characters need a tighter background threshold or they dissolve.
TUNE: dict[str, dict] = {"bong": dict(tol=10, pale=False, soft_lo=5, soft_hi=22, keep_frac=0.01)}


def cut_background(
    img: Image.Image,
    tol: int = 24,
    keep_frac: float = 0.02,
    pale: bool = True,
    soft_lo: int = 9,
    soft_hi: int = 30,
) -> Image.Image | None:
    """Make the paper transparent and keep the character only."""
    rgb = np.asarray(img.convert("RGB")).astype(np.int16)
    h, w, _ = rgb.shape
    corners = np.array(
        [rgb[0, 0], rgb[0, w - 1], rgb[h - 1, 0], rgb[h - 1, w - 1], rgb[2, w // 2], rgb[h - 3, w // 2]],
        dtype=np.int16,
    )
    bg = np.zeros((h, w), dtype=bool)
    for c in corners:
        bg |= np.all(np.abs(rgb - c) <= tol, axis=2)
    if pale:
        bg |= np.all(rgb > 244, axis=2)

    # Only paper connected to the border counts, so white highlights inside the
    # character (eyes, fur) stay opaque.
    lab, _ = ndimage.label(bg)
    border = set(lab[0].tolist()) | set(lab[-1].tolist()) | set(lab[:, 0].tolist()) | set(lab[:, -1].tolist())
    border.discard(0)
    outside = np.isin(lab, list(border)) if border else np.zeros_like(bg)

    fg = ndimage.binary_closing(~outside, np.ones((3, 3)))
    lab, n = ndimage.label(fg)
    if n == 0:
        return None
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    biggest = int(np.argmax(sizes)) + 1
    if sizes[biggest - 1] < fg.size * keep_frac:
        return None
    mask = ndimage.binary_closing(ndimage.binary_fill_holes(lab == biggest), np.ones((5, 5)))

    # The character itself is fully opaque — white fur and pale clothes must not
    # turn see-through. Only just outside it does the matte soften, so wisps of
    # fur, flame and glow fade out instead of ending in a hard edge.
    dist = np.min(np.max(np.abs(rgb[:, :, None, :] - corners[None, None, :, :]), axis=3), axis=2).astype(np.float32)
    soft = np.clip((dist - soft_lo) / max(1, soft_hi - soft_lo), 0, 1)
    halo = ndimage.binary_dilation(mask, np.ones((15, 15))) & ~mask
    alpha = np.where(mask, 1.0, np.where(halo, soft, 0.0))
    alpha = np.clip(ndimage.gaussian_filter(alpha, 0.6), 0, 1)

    res = Image.fromarray(np.dstack([np.asarray(img.convert("RGB")), (alpha * 255).astype(np.uint8)]))
    box = res.getbbox()
    return res.crop(box) if box else None


def square(img: Image.Image, size: int, pad: float = 0.05) -> Image.Image:
    """Centre on a transparent square, feet near the bottom edge."""
    side = int(max(img.size) * (1 + pad * 2))
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(img, ((side - img.width) // 2, side - img.height - int(side * pad)), img)
    return canvas.resize((size, size), Image.LANCZOS)


def find_cells(sheet: Image.Image, rows: int = 3, cols: int = 8, search: int = 62) -> list[tuple[int, int, int, int]]:
    """
    Locate every character on the sheet, in reading order.

    A rigid grid clips characters whose cape or wings overflow their cell, and
    plain gap-finding merges neighbours that touch. So the grid is used only as
    a hint: each nominal boundary slides to the emptiest column near it, and
    each cell is then trimmed to its own ink.
    """
    rgb = np.asarray(sheet.convert("RGB")).astype(np.int16)
    paper = np.array(rgb[2, 2], dtype=np.int16)
    fg = ndimage.binary_opening(~np.all(np.abs(rgb - paper) <= 18, axis=2), np.ones((3, 3)))
    band = sheet.height // rows
    out: list[tuple[int, int, int, int]] = []
    for r in range(rows):
        strip = fg[r * band : (r + 1) * band]
        profile = strip.sum(axis=0)
        cuts = [0]
        for k in range(1, cols):
            nominal = round(k * sheet.width / cols)
            lo, hi = max(cuts[-1] + 20, nominal - search), min(sheet.width - 20, nominal + search)
            cuts.append(lo + int(np.argmin(profile[lo:hi])) if hi > lo else nominal)
        cuts.append(sheet.width)
        for k in range(cols):
            x0, x1 = cuts[k], cuts[k + 1]
            cell = strip[:, x0:x1]
            xs = np.where(cell.sum(axis=0) > 1)[0]
            ys = np.where(cell.sum(axis=1) > 1)[0]
            if not len(xs) or not len(ys):
                out.append((x0, r * band, x1, (r + 1) * band))
                continue
            out.append((x0 + int(xs[0]), r * band + int(ys[0]), x0 + int(xs[-1]) + 1, r * band + int(ys[-1]) + 1))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("--out", default="client/public/pets")
    ap.add_argument("--size", type=int, default=320)
    ap.add_argument("--quality", type=int, default=86)
    args = ap.parse_args()

    sheet = Image.open(args.sheet).convert("RGB")
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    names = [f"{pet}-{form}" for pair in ROWS for pet in pair for form in FORMS]
    # Reading order on the sheet: row by row, left character's four forms then
    # the right character's four.
    order = []
    for pair in ROWS:
        for pet in pair:
            order.extend(f"{pet}-{form}" for form in FORMS)
    reading = []
    for r in range(len(ROWS)):
        left, right = ROWS[r]
        reading.extend(f"{left}-{f}" for f in FORMS)
        reading.extend(f"{right}-{f}" for f in FORMS)

    boxes = find_cells(sheet)
    if len(boxes) != len(reading):
        print(f"!! found {len(boxes)} characters, expected {len(reading)}")
    pad = 6
    for name, (x0, y0, x1, y1) in zip(reading, boxes):
        cell = sheet.crop((max(0, x0 - pad), max(0, y0 - pad), min(sheet.width, x1 + pad), min(sheet.height, y1 + pad)))
        pet = name.split("-")[0]
        cut = cut_background(cell, **TUNE.get(pet, {}))
        if cut is None:
            print(f"!! {name}: not found")
            continue
        square(cut, args.size).save(out / f"{name}.webp", quality=args.quality, method=6)
    print(f"saved {len(boxes)} to", out.resolve())
    assert names  # names kept for reference


if __name__ == "__main__":
    main()

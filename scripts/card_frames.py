"""
Cut the card frames out of a frame sheet and reshape them to a 5:7 card.

The sheet is 4 columns (one per rarity) by 6 rows (one per pet). A sheet that
already carries transparency is used as is; otherwise the paper, outside the
frame and inside its window alike, is made transparent. Each frame is then
trimmed and stretched to 5:7 by a three-slice: the top and bottom bands keep their shape and only the plain
middle is stretched, so the corner ornaments are not squashed.

    python scripts/card_frames.py frames.webp [--out client/public/pets/frames]
"""

from __future__ import annotations

import argparse
import pathlib

import numpy as np
from PIL import Image
from scipy import ndimage

PETS = ["tomi", "bong", "mochi", "lumi", "kai", "sora"]
RARITIES = ["common", "rare", "epic", "legendary"]


def to_transparent(cell: Image.Image, tol: int = 14, soft: int = 26) -> Image.Image:
    """
    Make the paper transparent, around the frame and inside its window alike.
    A sheet that already has an alpha channel is kept as it is.
    """
    if cell.mode == "RGBA" and np.asarray(cell)[:, :, 3].min() < 250:
        out = cell
    else:
        rgb = np.asarray(cell.convert("RGB")).astype(np.int16)
        paper = np.array(rgb[1, 1], dtype=np.int16)
        dist = np.abs(rgb - paper).max(axis=2).astype(np.float32)
        alpha = np.clip((dist - tol) / max(1, soft - tol), 0, 1)
        out = Image.fromarray(np.dstack([rgb.astype(np.uint8), (alpha * 255).astype(np.uint8)]))
    box = out.getbbox()
    return out.crop(box) if box else out


def to_card(frame: Image.Image, width: int = 500, ratio: float = 7 / 5, keep: float = 0.42) -> Image.Image:
    """
    Stretch a square frame into a 5:7 card.

    `keep` is the share of the height kept unstretched at the top and at the
    bottom; everything between is the band that grows.
    """
    f = frame.resize((width, round(width * frame.height / frame.width)), Image.LANCZOS)
    height = round(width * ratio)
    if height <= f.height:
        return f.resize((width, height), Image.LANCZOS)
    band = round(f.height * keep)
    middle_src = f.crop((0, band, width, f.height - band))
    middle_h = height - 2 * band
    out = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    out.paste(f.crop((0, 0, width, band)), (0, 0))
    out.paste(middle_src.resize((width, middle_h), Image.LANCZOS), (0, band))
    out.paste(f.crop((0, f.height - band, width, f.height)), (0, height - band))
    return out


def find_frames(sheet: Image.Image) -> list[tuple[int, int, int, int]]:
    """Find every frame on the sheet by its own ink, in reading order."""
    rgba = np.asarray(sheet.convert("RGBA"))
    if rgba[:, :, 3].min() < 250:
        ink = rgba[:, :, 3] > 150
    else:
        a = rgba[:, :, :3].astype(np.int16)
        ink = np.abs(a - np.array(a[1, 1], dtype=np.int16)).max(axis=2) > 22
    ink = ndimage.binary_closing(ink, np.ones((3, 3)))
    rows = []
    prof = ink.sum(axis=1) > 10
    y = 0
    while y < len(prof):
        if prof[y]:
            start = y
            while y < len(prof) and prof[y]:
                y += 1
            if y - start > 30:
                rows.append((start, y))
        else:
            y += 1
    out: list[tuple[int, int, int, int]] = []
    for y0, y1 in rows:
        band = ink[y0:y1]
        cols = band.sum(axis=0) > 2
        x = 0
        while x < len(cols):
            if cols[x]:
                start = x
                while x < len(cols) and cols[x]:
                    x += 1
                if x - start > 30:
                    seg = band[:, start:x]
                    ys = np.where(seg.sum(axis=1) > 1)[0]
                    out.append((start, y0 + int(ys[0]), x, y0 + int(ys[-1]) + 1))
            else:
                x += 1
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("--out", default="client/public/pets/frames")
    ap.add_argument("--width", type=int, default=340)
    ap.add_argument("--quality", type=int, default=84)
    args = ap.parse_args()

    sheet = Image.open(args.sheet)
    sheet = sheet.convert("RGBA") if sheet.mode in ("RGBA", "LA", "P") else sheet.convert("RGB")
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    names = [f"{pet}-{rarity}" for pet in PETS for rarity in RARITIES]
    boxes = find_frames(sheet)
    if len(boxes) != len(names):
        print(f"!! found {len(boxes)} frames, expected {len(names)}")
    for name, box in zip(names, boxes):
        cell = sheet.crop(box)
        to_card(to_transparent(cell), width=args.width).save(out / f"{name}.webp", quality=args.quality, method=6)
    print(f"saved {min(len(boxes), len(names))} frames to", out.resolve())


if __name__ == "__main__":
    main()

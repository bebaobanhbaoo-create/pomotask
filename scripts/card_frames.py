"""
Cut the card frames out of a frame sheet and reshape them to a 5:7 card.

The sheet is 4 columns (one per rarity) by 6 rows (one per pet) on black, with
the window in the middle of each frame also black. Black becomes transparent,
each frame is trimmed, then stretched to 5:7 by a three-slice: the top and
bottom bands keep their shape and only the plain middle is stretched, so the
corner ornaments are not squashed.

    python scripts/card_frames.py frames.webp [--out client/public/pets/frames]
"""

from __future__ import annotations

import argparse
import pathlib

import numpy as np
from PIL import Image

PETS = ["tomi", "bong", "mochi", "lumi", "kai", "sora"]
RARITIES = ["common", "rare", "epic", "legendary"]


def to_transparent(cell: Image.Image, lo: int = 16, hi: int = 52) -> Image.Image:
    """Black paper and the black window become transparent, with a soft edge."""
    rgb = np.asarray(cell.convert("RGB")).astype(np.float32)
    lum = rgb.max(axis=2)
    alpha = np.clip((lum - lo) / max(1, hi - lo), 0, 1)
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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("--out", default="client/public/pets/frames")
    ap.add_argument("--width", type=int, default=460)
    args = ap.parse_args()

    sheet = Image.open(args.sheet).convert("RGB")
    cw, ch = sheet.width // len(RARITIES), sheet.height // len(PETS)
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    for r, pet in enumerate(PETS):
        for c, rarity in enumerate(RARITIES):
            cell = sheet.crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch))
            card = to_card(to_transparent(cell), width=args.width)
            card.save(out / f"{pet}-{rarity}.png")
    print(f"saved {len(PETS) * len(RARITIES)} frames to", out.resolve())


if __name__ == "__main__":
    main()

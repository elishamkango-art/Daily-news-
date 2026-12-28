#!/usr/bin/env python3
"""Generate the PWA icon PNGs into public/icons/ using only the Python standard library.

    python3 scripts/generate_icons.py          (or: npm run icons)

The design is a simple blue square with a white "newspaper" glyph - no logos, no photos.
You can replace the PNG files with your own artwork at any time (keep the file names).
"""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

BLUE = (29, 78, 216)      # #1d4ed8
LIGHT = (147, 197, 253)   # #93c5fd
WHITE = (255, 255, 255)

# glyph rectangles in unit coordinates (x0, y0, x1, y1, corner_radius, colour)
GLYPH = [
    (0.25, 0.22, 0.75, 0.78, 0.055, WHITE),   # page
    (0.31, 0.29, 0.69, 0.38, 0.015, BLUE),    # headline block
    (0.31, 0.46, 0.69, 0.50, 0.020, LIGHT),   # text line
    (0.31, 0.55, 0.69, 0.59, 0.020, LIGHT),   # text line
    (0.31, 0.64, 0.56, 0.68, 0.020, LIGHT),   # short text line
]


def in_round_rect(x, y, x0, y0, x1, y1, r):
    if not (x0 <= x <= x1 and y0 <= y <= y1):
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def render(size, *, rounded_background, glyph_scale=1.0, background=True, glyph_colour=None):
    """Return RGBA bytes. 2x2 supersampling gives smooth edges."""
    rows = []
    samples = 2
    for py in range(size):
        row = bytearray()
        for px in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(samples):
                for sx in range(samples):
                    x = (px + (sx + 0.5) / samples) / size
                    y = (py + (sy + 0.5) / samples) / size
                    colour = None
                    if background:
                        if not rounded_background or in_round_rect(x, y, 0, 0, 1, 1, 0.22):
                            colour = BLUE
                    gx = 0.5 + (x - 0.5) / glyph_scale
                    gy = 0.5 + (y - 0.5) / glyph_scale
                    for x0, y0, x1, y1, r, c in GLYPH:
                        if in_round_rect(gx, gy, x0, y0, x1, y1, r):
                            colour = glyph_colour or c
                    if colour is None:
                        pixel = (0, 0, 0, 0)
                    else:
                        pixel = (*colour, 255)
                    for i in range(4):
                        acc[i] += pixel[i]
            n = samples * samples
            alpha = acc[3] // n
            if alpha == 0:
                row += bytes((0, 0, 0, 0))
            else:
                # average colour only over covered samples (premultiplied -> straight)
                row += bytes((min(255, acc[0] * 255 // acc[3] if acc[3] else 0),
                              min(255, acc[1] * 255 // acc[3] if acc[3] else 0),
                              min(255, acc[2] * 255 // acc[3] if acc[3] else 0), alpha))
        rows.append(bytes(row))
    return rows


def write_png(path: Path, rows):
    height = len(rows)
    width = len(rows[0]) // 4
    raw = b"".join(b"\x00" + row for row in rows)

    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)
    print(f"wrote {path} ({width}x{height})")


def main():
    out = Path(__file__).resolve().parent.parent / "public" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    write_png(out / "icon-192.png", render(192, rounded_background=True))
    write_png(out / "icon-512.png", render(512, rounded_background=True))
    # maskable: full-bleed background, glyph kept inside the central safe zone
    write_png(out / "icon-maskable-512.png", render(512, rounded_background=False, glyph_scale=0.8))
    write_png(out / "apple-touch-icon.png", render(180, rounded_background=False, glyph_scale=0.9))
    # notification badge: white glyph on transparent (Android tints it)
    write_png(out / "badge-72.png", render(72, rounded_background=False, background=False, glyph_scale=1.15, glyph_colour=WHITE))


if __name__ == "__main__":
    main()

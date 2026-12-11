#!/usr/bin/env python3
"""Draw the extension icons: three rising bars for the velocity tiers."""

import struct
import zlib
from pathlib import Path


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path, size, pixel):
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            raw.extend(pixel(x, y, size))
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


def icon_pixel(x, y, size):
    nx = (x + 0.5) / size
    ny = (y + 0.5) / size
    px = abs(nx - 0.5) / 0.5
    py = abs(ny - 0.5) / 0.5
    radius = 0.34
    qx = max(px - (1 - radius), 0)
    qy = max(py - (1 - radius), 0)
    if qx * qx + qy * qy > radius * radius:
        return (0, 0, 0, 0)

    bars = (
        (0.28, 0.62, (22, 101, 52, 255)),
        (0.50, 0.42, (154, 52, 18, 255)),
        (0.72, 0.24, (153, 27, 27, 255)),
    )
    half = 0.075
    for center, top, color in bars:
        if abs(nx - center) <= half and top <= ny <= 0.78:
            return color
    return (22, 24, 28, 255)


def main():
    out = Path(__file__).resolve().parent / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for size in (16, 48, 128):
        write_png(out / f"icon{size}.png", size, icon_pixel)


if __name__ == "__main__":
    main()

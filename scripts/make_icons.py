#!/usr/bin/env python3
"""Generate PWA PNG icons (192/512) with only the Python standard library.

The repository is pushed through a text-only snapshot channel, so binary PNGs
are not committed; the Pages workflow runs this script at deploy time to
create icons/icon-192.png and icons/icon-512.png inside the staged site.
Usage: python3 scripts/make_icons.py [output_dir]   (default: icons)
"""
import math
import os
import struct
import sys
import zlib

BG = (238, 246, 251)
CIRCLE_A = (220, 238, 247)
CIRCLE_B = (230, 228, 240)
LINE = (74, 134, 173)
CENTER = (127, 184, 216)


def _chunk(tag, data):
    return (struct.pack(">I", len(data)) + tag + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))


def write_png(path, size, pixels):
    raw = b"".join(b"\x00" + bytes(pixels[y * size * 3:(y + 1) * size * 3])
                   for y in range(size))
    png = (b"\x89PNG\r\n\x1a\n"
           + _chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
           + _chunk(b"IDAT", zlib.compress(raw, 9))
           + _chunk(b"IEND", b""))
    with open(path, "wb") as fh:
        fh.write(png)


def render(size):
    s = size / 512.0
    px = bytearray(size * size * 3)
    cx = cy = 256 * s
    # snowflake arms: 6 directions, main arm + two branch pairs each
    segments = []
    for k in range(6):
        ang = math.radians(90 + 60 * k)
        dx, dy = math.cos(ang), -math.sin(ang)
        tip = (cx + dx * 164 * s, cy + dy * 164 * s)
        segments.append(((cx, cy), tip))
        for dist, blen in ((164, 62), (104, 44)):
            base = (cx + dx * dist * s, cy + dy * dist * s)
            for sign in (1, -1):
                ba = ang + sign * math.radians(140)
                end = (base[0] + math.cos(ba) * blen * s,
                       base[1] - math.sin(ba) * blen * s)
                segments.append((base, end))
    half = 8.5 * s

    def seg_dist(x, y, a, b):
        vx, vy = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((x - a[0]) * vx + (y - a[1]) * vy)
                         / (vx * vx + vy * vy)))
        return math.hypot(x - (a[0] + t * vx), y - (a[1] + t * vy))

    for y in range(size):
        for x in range(size):
            r, g, b = BG
            if math.hypot(x - 392 * s, y - 104 * s) < 120 * s:
                r, g, b = CIRCLE_A
            if math.hypot(x - 84 * s, y - 436 * s) < 96 * s:
                r, g, b = CIRCLE_B
            for a, bb in segments:
                if seg_dist(x, y, a, bb) <= half:
                    r, g, b = LINE
                    break
            if math.hypot(x - cx, y - cy) < 26 * s:
                r, g, b = CENTER
            i = (y * size + x) * 3
            px[i:i + 3] = bytes((r, g, b))
    return px


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "icons"
    os.makedirs(out, exist_ok=True)
    for size in (192, 512):
        write_png(os.path.join(out, f"icon-{size}.png"), size, render(size))
        print(f"wrote {out}/icon-{size}.png")


if __name__ == "__main__":
    main()

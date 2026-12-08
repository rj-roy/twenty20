#!/usr/bin/env python3
"""Generate all app icons (PNG) for the 20·20·20 timer.

Run:  python3 tools/make_icons.py
Requires Pillow.
"""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
ICONS.mkdir(parents=True, exist_ok=True)

S = 1024  # master size
TEAL = (56, 189, 248)
INDIGO = (129, 140, 248)
BG_TOP = (16, 25, 48)
BG_BOTTOM = (5, 8, 18)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def background(size: int) -> Image.Image:
    """Vertical gradient."""
    img = Image.new("RGB", (size, size), BG_BOTTOM)
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / (size - 1)
        # ease so the glow sits near the top
        tt = t ** 0.85
        draw.line([(0, y), (size, y)], fill=lerp(BG_TOP, BG_BOTTOM, tt))
    return img


def almond(draw: ImageDraw.ImageDraw, cx, cy, w, h, fill, outline=None, width=0):
    """Draw a lens/eye shape from two elliptic arcs."""
    upper = [(cx + w * math.cos(a), cy - h * math.sin(a)) for a in
             [math.pi * i / 60 for i in range(61)]]
    lower = [(cx + w * math.cos(a), cy + h * 0.82 * math.sin(a)) for a in
             [math.pi * i / 60 for i in range(60, -1, -1)]]
    draw.polygon(upper + lower, fill=fill, outline=outline, width=width)


def art(size: int = S, rounded: bool = True, padding: float = 0.0) -> Image.Image:
    img = background(size).convert("RGBA")

    # --- soft glow behind the ring ---
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    inset = int(size * 0.17)
    gd.arc(
        [inset, inset, size - inset, size - inset],
        start=-96, end=250, width=int(size * 0.085),
        fill=TEAL + (150,),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(int(size * 0.045)))
    img = Image.alpha_composite(img, glow)

    # --- progress ring, painted in small segments for a gradient ---
    ring = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rd = ImageDraw.Draw(ring)
    bbox = [inset, inset, size - inset, size - inset]
    stroke = int(size * 0.072)
    start_angle, end_angle = -90, 205
    steps = 120
    for i in range(steps):
        a0 = start_angle + (end_angle - start_angle) * i / steps
        a1 = a0 + (end_angle - start_angle) / steps + 0.6
        color = lerp(TEAL, INDIGO, i / (steps - 1))
        rd.arc(bbox, start=a0, end=a1, width=stroke, fill=color + (255,))
    img = Image.alpha_composite(img, ring)

    # --- eye ---
    eye = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ed = ImageDraw.Draw(eye)
    cx = cy = size / 2
    w = size * 0.235
    h = size * 0.135

    # eye white
    almond(ed, cx, cy, w, h, (232, 242, 255, 255))

    # iris + pupil
    iris_r = size * 0.088
    ed.ellipse([cx - iris_r, cy - iris_r, cx + iris_r, cy + iris_r], fill=lerp(TEAL, INDIGO, 0.35) + (255,))
    pupil_r = size * 0.050
    ed.ellipse([cx - pupil_r, cy - pupil_r, cx + pupil_r, cy + pupil_r], fill=(8, 14, 30, 255))
    hl_r = size * 0.018
    ed.ellipse(
        [cx - iris_r * 0.42 - hl_r, cy - iris_r * 0.42 - hl_r,
         cx - iris_r * 0.42 + hl_r, cy - iris_r * 0.42 + hl_r],
        fill=(255, 255, 255, 235),
    )

    # upper lid accent
    lid = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lid)
    upper = [(cx + w * math.cos(a), cy - h * math.sin(a)) for a in
             [math.pi * i / 60 for i in range(61)]]
    ld.line(upper, fill=TEAL + (220,), width=int(size * 0.011), joint="curve")
    eye = Image.alpha_composite(eye, lid)

    img = Image.alpha_composite(img, eye)

    # --- optional corner rounding (for "any" icons) ---
    if rounded:
        radius = int(size * 0.22)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
        img.putalpha(mask)

    # --- optional safe-zone padding (for maskable icons) ---
    if padding > 0:
        inner = int(size * (1 - 2 * padding))
        offset = (size - inner) // 2
        scaled = img.resize((inner, inner), Image.LANCZOS)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        # fill the bleed area with the background gradient
        canvas = Image.alpha_composite(canvas, background(size).convert("RGBA"))
        canvas.alpha_composite(scaled, (offset, offset))
        img = canvas

    return img


def monochrome_badge(size: int = 72) -> Image.Image:
    """White silhouette eye on transparent, for Android notification badges."""
    big = 512
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx = cy = big / 2
    w = big * 0.40
    h = big * 0.235
    almond(d, cx, cy, w, h, (255, 255, 255, 255))
    # punch the pupil out so it reads at tiny sizes only as a shape; keep it solid
    return img.resize((size, size), Image.LANCZOS)


def save(image: Image.Image, name: str):
    path = ICONS / name
    image.save(path, "PNG", optimize=True)
    print(f"  wrote {path.relative_to(ROOT)} ({image.width}x{image.height})")


def save_to(image: Image.Image, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "PNG", optimize=True)
    print(f"  wrote {path.relative_to(ROOT)} ({image.width}x{image.height})")


def main():
    print("Generating icons…")
    master = art(S, rounded=True)
    save(master.resize((512, 512), Image.LANCZOS), "icon-512.png")
    save(master.resize((192, 192), Image.LANCZOS), "icon-192.png")
    save(master.resize((180, 180), Image.LANCZOS), "apple-touch-icon.png")
    save(master.resize((64, 64), Image.LANCZOS), "favicon-64.png")
    save(art(S, rounded=False, padding=0.10).resize((512, 512), Image.LANCZOS), "icon-maskable-512.png")
    save(monochrome_badge(72), "badge-72.png")

    # Browser-extension icons (Chrome/Edge toolbar + store).
    ext_icons = ROOT / "extension" / "icons"
    for size in (16, 32, 48, 128):
        save_to(master.resize((size, size), Image.LANCZOS), ext_icons / f"icon-{size}.png")
    print("Done.")


if __name__ == "__main__":
    main()

"""Draws the app icons (a walnut radio inside a passport stamp). Run: python3 tools/gen-icons.py"""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')
S = 1024
BG, PAPER, INK, WOOD, WOOD2, DIAL, AMBER, NEEDLE = '#2a1c10', '#f3e7cf', '#b3322b', '#7a4e2c', '#4a2e18', '#f6e1a8', '#ffbf5a', '#d23a1a'

def art(scale):
    """scale < 1 shrinks the artwork toward the center (maskable icons need a safe zone)."""
    im = Image.new('RGB', (S, S), BG)
    d = ImageDraw.Draw(im)
    c = S / 2
    k = lambda v: c + (v - c) * scale
    box = lambda x0, y0, x1, y1: [k(x0), k(y0), k(x1), k(y1)]
    w = lambda v: max(1, round(v * scale))
    # cream stamp disc with double ink ring and perforation dots
    d.ellipse(box(92, 92, 932, 932), fill=PAPER)
    d.ellipse(box(132, 132, 892, 892), outline=INK, width=w(16))
    d.ellipse(box(172, 172, 852, 852), outline=INK, width=w(6))
    import math
    for i in range(36):
        a = i / 36 * 2 * math.pi
        x, y = c + 420 * math.cos(a), c + 420 * math.sin(a)
        d.ellipse(box(x - 14, y - 14, x + 14, y + 14), fill=BG)
    # antenna
    d.line([k(560), k(330), k(690), k(220)], fill=WOOD2, width=w(18))
    d.ellipse(box(674, 204, 706, 236), fill=AMBER)
    # radio body
    d.rounded_rectangle(box(262, 330, 762, 700), radius=w(70), fill=WOOD, outline=WOOD2, width=w(14))
    # dial window + ticks + needle
    d.rounded_rectangle(box(312, 380, 712, 480), radius=w(22), fill=DIAL, outline=WOOD2, width=w(10))
    for i in range(11):
        x = 342 + i * 34
        d.line([k(x), k(452 if i % 5 else 430), k(x), k(468)], fill=WOOD2, width=w(6))
    d.line([k(540), k(392), k(540), k(470)], fill=NEEDLE, width=w(10))
    # speaker grille
    for r in range(4):
        for col in range(5):
            x, y = 340 + col * 36, 530 + r * 36
            d.ellipse(box(x - 9, y - 9, x + 9, y + 9), fill=WOOD2)
    # knob
    d.ellipse(box(560, 510, 700, 650), fill='#c9a46c', outline=WOOD2, width=w(12))
    d.ellipse(box(614, 530, 640, 556), fill=DIAL)
    # feet
    d.rounded_rectangle(box(310, 690, 370, 730), radius=w(10), fill=WOOD2)
    d.rounded_rectangle(box(654, 690, 714, 730), radius=w(10), fill=WOOD2)
    return im

def save(im, name, size):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)

full, safe = art(1.0), art(0.78)
save(full, 'icon-192.png', 192)
save(full, 'icon-512.png', 512)
save(safe, 'maskable-512.png', 512)
save(safe, 'apple-touch-icon.png', 180)   # iOS rounds the corners itself, so keep the stamp clear of them
save(full, 'favicon-64.png', 64)
print('icons written to', os.path.abspath(OUT))

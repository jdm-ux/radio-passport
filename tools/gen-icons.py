"""Draws the app icons: the receiver's tuning knob seen from above, with an amber plane as its pointer,
on the dark chassis. Run: python3 tools/gen-icons.py"""
from PIL import Image, ImageDraw
import math, os
OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')
S = 2048  # drawn large, then shrunk (smooth edges)
BG, PANEL, LINE, DIM, AMBER = '#15120d', '#211b14', '#3a3226', '#a8977c', '#ffb547'

# half a plane seen from above, nose up, in units of its length; mirrored for the other half
HALF = [(0, -1), (.075, -.9), (.095, -.62), (.095, -.28), (.98, .16), (.98, .3), (.095, .1), (.085, .6), (.38, .83), (.38, .95), (.05, .88), (0, .92)]
PLANE = HALF + [(-x, y) for x, y in reversed(HALF)]
HEADING = 0.7  # radians clockwise from straight up: where the knob points

def art(scale, small=False):
    """scale < 1 pulls the artwork toward the middle (maskable icons need a safe zone).
    small drops the fine outer dial, which turns to noise at favicon size."""
    im = Image.new('RGB', (S, S), BG)
    d = ImageDraw.Draw(im)
    c = S / 2
    pol = lambda r, a: (c + r * scale * math.cos(a), c + r * scale * math.sin(a))
    ring = lambda r: [c - r * scale, c - r * scale, c + r * scale, c + r * scale]
    w = lambda v: max(1, round(v * scale))
    if not small:  # the dial printed around the knob: 60 marks, every fifth one longer
        for i in range(60):
            a = i / 60 * 2 * math.pi
            big = i % 5 == 0
            d.line([pol(800 if big else 824, a), pol(880, a)], fill=DIM if big else LINE, width=w(22 if big else 14))
    r_out, r_in = (680, 440) if not small else (900, 560)
    d.ellipse(ring(r_out), fill=PANEL, outline=LINE, width=w(20))
    for i in range(48 if not small else 32):  # grip ridges
        a = i / (48 if not small else 32) * 2 * math.pi
        d.line([pol(r_in + 20, a), pol(r_out - 30, a)], fill=LINE, width=w(20 if not small else 30))
    d.ellipse(ring(r_in), fill=BG, outline=LINE, width=w(16))
    size = (330 if not small else 470) * scale
    ang = HEADING
    ca, sa = math.cos(ang), math.sin(ang)
    d.polygon([(c + (x * ca - y * sa) * size, c + (x * sa + y * ca) * size) for x, y in PLANE], fill=AMBER)
    return im

def save(im, name, size):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)

full = art(1.0)
save(full, 'icon-192.png', 192)
save(full, 'icon-512.png', 512)
save(art(0.8), 'maskable-512.png', 512)
save(full, 'apple-touch-icon.png', 180)   # iOS rounds the corners; nothing important sits near them
save(art(1.0, small=True), 'favicon-64.png', 64)
print('icons written to', os.path.abspath(OUT))

"""Draws the app icons: the receiver's tuning band (ticks, three stations, the needle) on the dark
chassis, with an air-mail stripe along the bottom. Run: python3 tools/gen-icons.py"""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')
S = 2048  # drawn large, then shrunk (smooth edges)
BG, PANEL, LINE, DIM, AMBER, NEEDLE, RED, NAVY, WHITE = '#15120d', '#1f1a14', '#3a3226', '#a8977c', '#ffb547', '#ff6a3d', '#e63b2e', '#1d2b53', '#f3e6cf'

def art(scale):
    """scale < 1 pulls the artwork toward the middle (maskable / iOS icons need a safe zone)."""
    im = Image.new('RGB', (S, S), BG)
    d = ImageDraw.Draw(im)
    c = S / 2
    k = lambda v: c + (v - c) * scale
    box = lambda x0, y0, x1, y1: [k(x0), k(y0), k(x1), k(y1)]
    # the band: a panel with a scale
    d.rectangle(box(170, 520, 1878, 1400), fill=PANEL, outline=LINE, width=round(14 * scale))
    for i in range(11):
        x = 300 + i * 144.8
        major = i % 2 == 0
        d.rectangle(box(x - (14 if major else 9), 1300 - (230 if major else 130), x + (14 if major else 9), 1300), fill=DIM if major else LINE)
    # three stations found on the band
    for x in (520, 1170, 1600):
        d.rectangle(box(x - 80, 700, x + 80, 860), fill=AMBER)
    # the needle, tuned onto the middle station
    d.rectangle(box(1140, 420, 1200, 1500), fill=NEEDLE)
    d.rectangle(box(1090, 420, 1250, 500), fill=NEEDLE)
    # air-mail stripe
    stripe = Image.new('RGB', (S, 150), WHITE)
    sd = ImageDraw.Draw(stripe)
    for i in range(-4, 40):
        x0 = i * 160
        sd.polygon([(x0, 150), (x0 + 60, 150), (x0 + 210, 0), (x0 + 150, 0)], fill=RED if i % 2 else NAVY)
    stripe = stripe.resize((round(S * scale), round(150 * scale)))
    im.paste(stripe, (round(c - S * scale / 2), round(k(1700))))
    return im

def save(im, name, size):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)

full, safe = art(1.0), art(0.8)
save(full, 'icon-192.png', 192)
save(full, 'icon-512.png', 512)
save(safe, 'maskable-512.png', 512)
save(full, 'apple-touch-icon.png', 180)   # iOS rounds the corners; nothing important sits near them
save(full, 'favicon-64.png', 64)
print('icons written to', os.path.abspath(OUT))

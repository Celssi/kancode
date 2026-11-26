"""Draws the Kancode brand source (1024px): three kanban columns, the last one done."""
from pathlib import Path
from PIL import Image, ImageDraw

S = 1024
img = Image.new("RGBA", (S, S), (13, 16, 23, 255))
d = ImageDraw.Draw(img)
# soft violet glow
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
for r in range(420, 0, -6):
    a = int(70 * (1 - r / 420))
    gd.ellipse((S / 2 - r, S / 2 - r, S / 2 + r, S / 2 + r), fill=(124, 58, 237, a))
img = Image.alpha_composite(img, glow)
d = ImageDraw.Draw(img)
col_w, gap, top = 196, 52, 250
x0 = (S - (3 * col_w + 2 * gap)) // 2
cards = [[150, 110, 130], [130, 170], [210]]
colors = [(139, 148, 170), (167, 139, 250), (52, 211, 153)]
for i, stack in enumerate(cards):
    x = x0 + i * (col_w + gap)
    y = top
    for h in stack:
        d.rounded_rectangle((x, y, x + col_w, y + h), radius=34, fill=colors[i])
        y += h + 34
# check mark on the done card
cx, cy = x0 + 2 * (col_w + gap) + col_w // 2, top + 105
d.line([(cx - 52, cy), (cx - 12, cy + 40), (cx + 58, cy - 44)], fill=(13, 16, 23), width=30, joint="curve")
img.convert("RGB").save(Path(__file__).with_name("kancode-source.png"))

"""Render the 1024px app icon: a knight silhouette over a red light beam."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import sys

S = 1024
out = sys.argv[1]
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

# Rounded dark tile.
tile = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(tile)
d.rounded_rectangle([40, 40, S - 40, S - 40], radius=200, fill=(12, 11, 10, 255))
img.alpha_composite(tile)

# Diagonal light beam (warm red), blurred.
beam = Image.new("RGBA", (S, S), (0, 0, 0, 0))
bd = ImageDraw.Draw(beam)
bd.polygon([(560, 40), (760, 40), (420, S - 40), (220, S - 40)], fill=(255, 59, 47, 150))
beam = beam.filter(ImageFilter.GaussianBlur(40))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([40, 40, S - 40, S - 40], radius=200, fill=255)
beam.putalpha(Image.composite(beam.getchannel("A"), Image.new("L", (S, S), 0), mask))
img.alpha_composite(beam)

# Knight glyph with a soft glow.
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 720)
glyph = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glyph)
bbox = gd.textbbox((0, 0), "♞", font=font)
w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
pos = ((S - w) / 2 - bbox[0], (S - h) / 2 - bbox[1] + 10)
gd.text(pos, "♞", font=font, fill=(236, 228, 212, 255))
glow = glyph.filter(ImageFilter.GaussianBlur(28))
img.alpha_composite(glow)
img.alpha_composite(glyph)

# Gold underline.
ImageDraw.Draw(img).rectangle([330, 880, 694, 892], fill=(245, 184, 61, 255))
img.save(out)
print("wrote", out)

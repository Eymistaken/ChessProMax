"""Builds public/assets/evil/*.webp from the Evil Gotham artwork.

Usage: python3 evil_images.py <folder with the source PNGs> <assets_root>

The six portraits share one silhouette (transparent background), so the game
can swap them in a single frame; the full-screen scenes sit on pure black.
Needs Pillow.
"""
import os
import sys

from PIL import Image

PORTRAITS = {
    "idle": "Kırmızı kapüşonlu nötr bakışlı avatar.png",
    "angry": "Kızgın bakışlı kırmızı kapüşonlu avatar.png",
    "fire": "Çift gözden kızıl lazer.png",
    "rage": "Kırmızı alt ışıklı çığlıkçı avatar.png",
    "grin": "Ürpertici geniş gülümsemeli avatar.png",
    "defeat": "Çatlak camlı kırmızı gözlü şaşkın avatar.png",
}
SCENES = {
    "scream": "Kızıl ışıkta çığlık atan yüz.png",
    "shadow": "avatar_darkness_1024.png",
    "glass": "avatar_glass_1024.png",
    "king": "avatar_king_1024.png",
    "eye": "avatar_eye_1024.png",
}


def main():
    src, assets = sys.argv[1:3]
    out = os.path.join(assets, "evil")
    os.makedirs(out, exist_ok=True)
    for name, file in PORTRAITS.items():
        im = Image.open(os.path.join(src, file)).convert("RGBA").resize((640, 640), Image.LANCZOS)
        im.save(os.path.join(out, name + ".webp"), quality=84, alpha_quality=90, method=6)
    for name, file in SCENES.items():
        im = Image.open(os.path.join(src, file)).convert("RGB").resize((960, 960), Image.LANCZOS)
        im.save(os.path.join(out, name + ".webp"), quality=80, method=6)


if __name__ == "__main__":
    main()

"""Builds public/assets/evil/*.webp from the Evil Gotham artwork.

Usage: python3 evil_images.py <folder with the source PNGs> <assets_root>

The portraits share one silhouette (transparent background) with the eyes on
the same spot, so the game can swap them in a single frame. The full-screen
scenes sit on pure black and are composed here from the portraits: the face
in the dark, the one that comes too close, the one behind the glass and the
one holding the king. Nobody is angry in any of them: they are calm, and that
is the point. The pictures of the jump (his mouth) are used nearly as they were
drawn. Needs Pillow and numpy.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 1254  # the size of the new portraits
SOURCES = {
    "idle": "Kırmızı kapüşonlu nötr bakışlı avatar.png",
    "grin": "Ürpertici geniş gülümsemeli avatar.png",
    "stare": "avatar_stare_1024.png",
    "beam": "avatar_beam_1024.png",
    "gape": "avatar_gape_1024.png",
    "lamps": "avatar_lamps_1024.png",
    "mad": "avatar_mad_1024.png",
    "teacher": "avatar_teacher_1024.png",
}
OLD_GLASS = "avatar_glass_1024.png"
OLD_KING = "avatar_king_1024.png"
OLD_EYE = "avatar_eye_1024.png"
# The jump: two moments of the same mouth, and the way down. Shown larger than the rest, so kept as they are.
JUMP = {"maw": "scene_maw_1024.png", "maw2": "scene_maw2_1024.png", "throat": "scene_throat_1024.png"}
OTHER = "avatar_maw_1024.png"
# Fingers over the edge of the board (the top border of the picture is that edge).
HAND = "hand_edge_1024.png"
EYES = ((0.3965, 0.378), (0.6035, 0.378))


def load(src, name, size=S):
    im = Image.open(os.path.join(src, name)).convert("RGBA").resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255


def image(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def blur(a, r):
    """Gaussian blur of a mask or a picture (floats 0 to 1)."""
    if a.ndim == 3:
        return np.stack([blur(a[..., i], r) for i in range(a.shape[2])], 2)
    return np.asarray(image(a).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255


def grid(n=S):
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    return x, y


def smooth(a, lo, hi):
    k = np.clip((a - lo) / (hi - lo), 0, 1)
    return k * k * (3 - 2 * k)


def ellipse(cx, cy, rx, ry, soft, n=S):
    """1 inside, 0 outside, over `soft` (a fraction of the radius)."""
    x, y = grid(n)
    d = np.hypot((x - cx) / rx, (y - cy) / ry)
    return 1 - smooth(d, 1 - soft, 1 + soft)


def polygon(points, soft=2, n=S):
    m = Image.new("L", (n, n))
    ImageDraw.Draw(m).polygon([(x * n, y * n) for x, y in points], fill=255)
    return blur(np.asarray(m).astype(np.float32) / 255, soft)


def lum(a):
    return a[..., 0] * 0.3 + a[..., 1] * 0.59 + a[..., 2] * 0.11


def remap(a, x, y):
    """Samples `a` at the fractions x, y (bilinear; outside is empty)."""
    n = a.shape[0]
    px, py = x * n - 0.5, y * n - 0.5
    x0, y0 = np.floor(px).astype(int), np.floor(py).astype(int)
    fx, fy = (px - x0)[..., None], (py - y0)[..., None]
    out = 0
    for dx, wx in ((0, 1 - fx), (1, fx)):
        for dy, wy in ((0, 1 - fy), (1, fy)):
            xi, yi = x0 + dx, y0 + dy
            ok = (xi >= 0) & (yi >= 0) & (xi < n) & (yi < n)
            out = out + a[np.clip(yi, 0, n - 1), np.clip(xi, 0, n - 1)] * wx * wy * ok[..., None]
    return out


def place(a, scale, cx, cy, turn=0.0, n=S):
    """The picture scaled and turned (degrees) with its point (0.5, 0.45) at cx, cy."""
    x, y = grid(n)
    t = np.deg2rad(turn)
    dx, dy = (x - cx) / scale, (y - cy) / scale
    return remap(a, 0.5 + dx * np.cos(t) + dy * np.sin(t), 0.45 - dx * np.sin(t) + dy * np.cos(t))


def cold(a, amount=0.6, tint=(0.92, 1.0, 1.08)):
    """Drains the color; what is left is moonlight."""
    g = lum(a)[..., None] * np.array(tint, np.float32)
    out = a.copy()
    out[..., :3] = a[..., :3] * (1 - amount) + g * amount
    return out


def over_black(a, light):
    return a[..., :3] * a[..., 3:4] * light[..., None]


# ----------------------------------------------------------------------
# Portraits made from the others
# ----------------------------------------------------------------------


def lenses(src, dst):
    """The eyes of one portrait in the face of another."""
    m = sum(ellipse(x, y, 0.083, 0.06, 0.18) for x, y in EYES)
    m = np.clip(m, 0, 1)[..., None]
    return src * m + dst * (1 - m)


def shatter(rng, cx, cy, count):
    """Cells of a broken plate around the point that was hit: which cell every
    pixel belongs to, how far it is from the nearest crack, and the cells' centers."""
    r = 0.42 * rng.random(count) ** 1.25 + 0.012
    t = rng.random(count) * 2 * np.pi
    px, py = cx + r * np.cos(t), cy + r * np.sin(t) * 1.25
    x, y = grid(S // 2)
    n = [blur(np.asarray(image(rng.random((24, 24))).resize((S // 2, S // 2), Image.BICUBIC)).astype(np.float32) / 255, 2) - 0.5 for _ in range(4)]
    fine = [np.asarray(image(rng.random((110, 110))).resize((S // 2, S // 2), Image.BICUBIC)).astype(np.float32) / 255 - 0.5 for _ in range(2)]
    x, y = x + n[0] * 0.05 + fine[0] * 0.007, y + n[1] * 0.05 + fine[1] * 0.007
    d = np.sqrt((x[..., None] - px) ** 2 + (y[..., None] - py) ** 2)
    two = np.sort(np.partition(d, 1, axis=2)[..., :2], axis=2)
    cell = np.argmin(d, axis=2)
    gap = np.asarray(Image.fromarray((two[..., 1] - two[..., 0]).astype(np.float32)).resize((S, S), Image.BICUBIC))
    return cell, gap, np.stack([px, py], 1)


def porcelain(beam):
    """The smile froze and the face is coming off. Something behind it looks out."""
    rng = np.random.default_rng(21)
    out = cold(beam, 0.4, (1.0, 1.0, 1.03))
    x, y = grid()
    hx, hy = 0.598, 0.196
    cell, gap, centers = shatter(rng, hx, hy, 46)
    far = np.hypot(x - hx, (y - hy) * 0.8)
    width = 0.0052 * np.clip(1 - far / 0.44, 0, 1) ** 0.8
    lines = 1 - smooth(gap, width * 0.45, width + 1e-5)
    lines = np.where(width > 0.0007, lines, 0)
    # The pieces around the hit are gone.
    order = np.argsort(np.hypot(centers[:, 0] - hx, centers[:, 1] - hy))
    gone = np.isin(cell, order[:9]).astype(np.float32)
    gone = np.asarray(image(gone).resize((S, S), Image.BICUBIC)).astype(np.float32) / 255
    gone = smooth(gone, 0.42, 0.58) * ellipse(hx, hy, 0.066, 0.060, 0.04)
    # Cracks run through the skin only: not the hair, the eyes or the teeth.
    skin = smooth(blur(smooth(lum(beam), 0.34, 0.5) * beam[..., 3], 4), 0.45, 0.8)
    face = polygon(((0.315, 0.14), (0.40, 0.125), (0.60, 0.125), (0.685, 0.14), (0.70, 0.30), (0.70, 0.45), (0.64, 0.66), (0.60, 0.95), (0.40, 0.95), (0.36, 0.66), (0.30, 0.45), (0.30, 0.30)), 5)
    eyes = np.clip(sum(ellipse(ex, ey, 0.052, 0.046, 0.06) for ex, ey in EYES), 0, 1)
    teeth = teeth_and_eyes(beam)[0]
    m = np.maximum(lines * skin * face * (1 - eyes) * (1 - blur(teeth, 2)), gone)
    # The broken edge has a thickness, lit from below.
    rim = np.clip(m - np.roll(np.roll(m, -5, 0), 3, 1), 0, 1) * smooth(gone, 0.2, 0.8)
    edge = np.clip(np.roll(np.roll(m, 2, 0), 2, 1) - m, 0, 1) * 0.6
    rgb = out[..., :3] * (1 - 0.5 * blur(m, 6)[..., None])
    rgb = rgb * (1 - edge[..., None]) + edge[..., None] * np.array((1.0, 0.98, 0.96), np.float32)
    rgb = rgb * (1 - m[..., None]) + m[..., None] * 0.01
    rgb = rgb * (1 - rim[..., None]) + rim[..., None] * np.array((0.80, 0.78, 0.78), np.float32)
    # There is somebody in there.
    ball = (ellipse(hx + 0.004, hy + 0.006, 0.0215, 0.0215, 0.12) * gone * (0.55 + 0.45 * smooth(y, hy - 0.02, hy + 0.025)))[..., None]
    rgb = rgb * (1 - ball) + ball * np.array((0.82, 0.80, 0.78), np.float32)
    dot = ellipse(hx + 0.004, hy + 0.006, 0.0042, 0.0042, 0.25)[..., None]
    rgb = rgb * (1 - dot)
    # His own eye has drifted off.
    ex, ey = EYES[1]
    white = ellipse(ex, ey, 0.020, 0.020, 0.25)[..., None]
    rgb = rgb * (1 - white) + white * np.array((0.86, 0.85, 0.86), np.float32)
    pupil = ellipse(ex + 0.021, ey + 0.017, 0.0062, 0.0062, 0.25)[..., None]
    rgb = rgb * (1 - pupil) + pupil * 0.02
    out[..., :3] = rgb
    return out


# ----------------------------------------------------------------------
# Scenes
# ----------------------------------------------------------------------


def teeth_and_eyes(beam):
    """Masks of what stays visible in the dark."""
    y = lum(beam)
    sat = beam[..., :3].max(2) - beam[..., :3].min(2)
    mouth = polygon(((0.276, 0.446), (0.32, 0.497), (0.37, 0.524), (0.43, 0.539), (0.5, 0.543), (0.57, 0.539), (0.63, 0.524), (0.68, 0.497), (0.724, 0.446), (0.70, 0.53), (0.62, 0.61), (0.5, 0.632), (0.38, 0.61), (0.30, 0.53)), 2)
    teeth = mouth * smooth(y, 0.30, 0.62) * (1 - smooth(sat, 0.14, 0.26))
    eyes = np.clip(sum(ellipse(ex, ey - 0.001, 0.0455, 0.0405, 0.05) for ex, ey in EYES), 0, 1)
    return teeth, eyes


def dark(beam):
    """Charcoal on black: two round eyes and too many teeth."""
    rng = np.random.default_rng(3)
    teeth, eyes = teeth_and_eyes(beam)
    a = np.dstack([beam[..., :3], beam[..., 3]])
    y = lum(a) * a[..., 3]
    x, yy = grid()
    # Strokes of charcoal: noise pulled downwards.
    n = rng.random((S, S)).astype(np.float32)
    n = blur(np.asarray(image(n).resize((S, S // 26)).resize((S, S), Image.BICUBIC)).astype(np.float32) / 255, 1.5)
    n = np.clip((n - 0.5) * 4 + 0.5, 0, 1)
    body = (0.040 + 0.13 * y) * a[..., 3] * (0.35 + 1.0 * n) * (1 - 0.75 * smooth(yy, 0.62, 0.98))
    frame = smooth(blur(y, 1), 0.5, 0.95) * a[..., 3] * 0.05
    g = body + frame
    white = np.clip(teeth * (0.30 + 0.78 * y) + eyes * smooth(y, 0.05, 0.5) * (0.42 + 0.62 * y), 0, 1)
    halo = blur(np.clip(teeth + eyes, 0, 1), 26) * 0.085
    g = np.clip(np.maximum(g + halo * a[..., 3], white), 0, 1)
    pic = np.dstack([g, g, g, np.ones_like(g)])
    # Rubbed with a thumb: a faint second face, slipped to the side.
    pic = place(pic, 1.06, 0.5, 0.49, -9)
    ghost = blur(place(pic, 1.0, 0.523, 0.462, 2)[..., :3], 5)
    out = np.maximum(pic[..., :3], ghost * 0.33)
    out += (rng.random((S, S))[..., None].astype(np.float32) - 0.5) * 0.05 * smooth(lum(out), 0.02, 0.2)[..., None]
    return out * ellipse(0.5, 0.47, 0.5, 0.52, 0.22)[..., None] * np.array((1.0, 0.985, 0.95), np.float32)


def lunge(gape):
    """Far too close: the middle of the face comes out of the screen."""
    x, y = grid()
    cx, cy = 0.5, 0.50
    # The eyes stay round and get bigger than they should be.
    u, v = 0.5 + (x - 0.5) / 1.42, cy + (y - 0.52) / 1.42
    dx, dy = u - cx, v - cy
    r = np.hypot(dx * 1.05, dy * 0.9) / 0.46
    k = 0.62 + 0.38 * np.clip(r, 0, 1.4) ** 1.25
    u, v = cx + dx * k, cy + dy * k
    for ex, ey in EYES:
        d = np.hypot(u - ex, v - ey) / 0.088
        s = 1 - 0.34 * (1 - smooth(d, 0.25, 1.0))
        u, v = ex + (u - ex) * s, ey + (v - ey) * s
    a = cold(remap(gape, u, v), 0.62)
    a[..., :3] = np.clip((a[..., :3] - 0.10) * 1.30, 0, 1)
    light = ellipse(0.5, 0.53, 0.47, 0.50, 0.38) * (0.62 + 0.5 * smooth(y, 0.15, 0.75))
    out = over_black(a, light)
    out = out * (1 - smooth(y, 0.88, 0.995))[..., None]
    return np.asarray(image(out).filter(ImageFilter.UnsharpMask(3, 90, 2))).astype(np.float32) / 255


def jump(a):
    """The mouth: harder light, and nothing else in the picture is as bright as the teeth."""
    x, y = grid(a.shape[0])
    a = a[..., :3]
    red = smooth(a[..., 0] - np.maximum(a[..., 1], a[..., 2]), 0.12, 0.4) * smooth(y, 0.55, 0.7)
    a = np.clip((a - 0.03) * 1.14, 0, 1) * (1 - 0.45 * red)[..., None]
    a = a * (1 - 0.8 * smooth(np.abs(x - 0.5), 0.36, 0.5) * smooth(y, 0.5, 0.75))[..., None]
    return np.asarray(image(a).filter(ImageFilter.UnsharpMask(2, 70, 2))).astype(np.float32) / 255


def glass(stare, old):
    """He looks in from the other side of the screen, and he is not in a hurry."""
    rng = np.random.default_rng(5)
    x, y = grid()
    face = cold(place(stare, 1.0, 0.504, 0.452), 0.72)
    out = over_black(face, ellipse(0.5, 0.42, 0.44, 0.60, 0.42) * (0.62 + 0.42 * smooth(y, 0.1, 0.6)))
    # The breath on the pane.
    fog = blur(rng.random((S, S)).astype(np.float32), 9)
    fog = 0.75 + 0.5 * np.clip((fog - 0.5) * 9, -0.5, 0.5)
    mist = (ellipse(0.5, 0.56, 0.23, 0.13, 0.85) * 0.50 * fog)[..., None]
    out = out * (1 - mist) + np.array((0.72, 0.79, 0.86), np.float32) * mist
    # The hands are on the glass, in front of everything.
    red = old[..., 0]
    hands = np.maximum(
        polygon(((0.01, 0.42), (0.07, 0.30), (0.14, 0.25), (0.24, 0.27), (0.30, 0.355), (0.335, 0.38), (0.33, 0.45), (0.285, 0.55), (0.29, 0.625), (0.36, 0.615), (0.402, 0.63), (0.40, 0.69), (0.31, 0.76), (0.25, 0.80), (0.10, 0.80), (0.04, 0.70), (0.03, 0.56)), 3),
        polygon(((0.99, 0.42), (0.93, 0.31), (0.84, 0.27), (0.76, 0.28), (0.735, 0.38), (0.67, 0.375), (0.675, 0.44), (0.715, 0.55), (0.71, 0.625), (0.64, 0.61), (0.595, 0.625), (0.595, 0.68), (0.68, 0.75), (0.75, 0.80), (0.89, 0.80), (0.95, 0.70), (0.975, 0.56)), 3),
    )
    key = hands * smooth(blur(red, 1.2), 0.17, 0.33) * (1 - smooth(y, 0.74, 0.83))
    skin = np.clip(lum(old)[..., None] * 1.0 + red[..., None] * 0.62, 0, 1) * np.array((0.86, 0.95, 1.04), np.float32)
    shadow = blur(key, 14)[..., None]
    out = out * (1 - 0.6 * shadow)
    out = out * (1 - key[..., None]) + skin * key[..., None]
    return out * ellipse(0.5, 0.48, 0.52, 0.52, 0.18)[..., None]


def king(smile, old):
    """The last picture: he has your king, and he is looking at you."""
    x, y = grid()
    face = cold(place(smile, 0.70, 0.5, 0.315), 0.6)
    out = over_black(face, ellipse(0.5, 0.27, 0.34, 0.40, 0.55) * 0.80)
    m = polygon(((0.482, 0.389), (0.517, 0.389), (0.514, 0.416), (0.541, 0.413), (0.541, 0.446), (0.514, 0.445), (0.518, 0.462), (0.552, 0.466), (0.592, 0.480), (0.594, 0.512), (0.565, 0.565), (0.582, 0.618), (0.62, 0.622), (0.665, 0.65), (0.682, 0.70), (0.66, 0.765), (0.615, 0.80), (0.622, 0.86), (0.665, 0.93), (0.67, 1.0), (0.30, 1.0), (0.07, 0.94), (0.07, 0.62), (0.15, 0.582), (0.203, 0.565), (0.203, 0.49), (0.24, 0.452), (0.29, 0.445), (0.35, 0.48), (0.402, 0.55), (0.400, 0.495), (0.415, 0.476), (0.445, 0.466), (0.474, 0.463), (0.484, 0.445), (0.455, 0.447), (0.455, 0.413), (0.485, 0.416)), 1)
    a = np.clip(old[..., :3], 0, 1) ** 0.62
    # The glowing cracks go out: only the gaps are left.
    glow = smooth(old[..., 0] - old[..., 1], 0.24, 0.5) * smooth(x, 0.30, 0.42) * (1 - smooth(x, 0.60, 0.70)) * (1 - ellipse(0.31, 0.62, 0.13, 0.13, 0.1)) * (1 - ellipse(0.615, 0.70, 0.075, 0.09, 0.1))
    g = lum(a)[..., None] * np.array((0.96, 1.0, 1.05), np.float32)
    a = a * 0.12 + g * 0.88
    a = a * (1 - 0.92 * glow[..., None])
    out = out * (1 - 0.7 * blur(m, 22)[..., None])
    out = out * (1 - m[..., None]) + a * m[..., None]
    return out * ellipse(0.5, 0.50, 0.54, 0.53, 0.16)[..., None]


def main():
    src, assets = sys.argv[1:3]
    out = os.path.join(assets, "evil")
    os.makedirs(out, exist_ok=True)
    pic = {name: load(src, file) for name, file in SOURCES.items()}
    pic["smile"] = lenses(pic["stare"], pic["lamps"])
    pic["broken"] = porcelain(pic["beam"])
    for name in ("idle", "stare", "smile", "grin", "beam", "gape", "lamps", "mad", "teacher", "broken"):
        image(pic[name]).resize((640, 640), Image.LANCZOS).save(os.path.join(out, name + ".webp"), quality=84, alpha_quality=90, method=6)
    scenes = {
        "dark": dark(pic["beam"]),
        "lunge": lunge(lenses(pic["stare"], pic["gape"])),
        "glass": glass(pic["stare"], load(src, OLD_GLASS)),
        "king": king(pic["smile"], load(src, OLD_KING)),
        "eye": load(src, OLD_EYE)[..., :3],
    }
    for name, file in JUMP.items():
        a = load(src, file, 1024)
        image(a[..., :3] if name == "throat" else jump(a)).save(os.path.join(out, name + ".webp"), quality=84, method=6)
    # The portrait that is there for the blink of an eye.
    image(load(src, OTHER)).resize((640, 640), Image.LANCZOS).save(os.path.join(out, "other.webp"), quality=84, alpha_quality=90, method=6)
    # Little light reaches it, and least of all where it comes over the edge.
    hand = cold(load(src, HAND, 1024), 0.45)
    hand[..., :3] *= (0.42 + 0.5 * smooth(grid(1024)[1], 0.0, 0.5))[..., None]
    image(hand).resize((512, 512), Image.LANCZOS).save(os.path.join(out, "hand.webp"), quality=84, alpha_quality=90, method=6)
    for name, a in scenes.items():
        image(a).resize((960, 960), Image.LANCZOS).save(os.path.join(out, name + ".webp"), quality=82, method=6)


if __name__ == "__main__":
    main()

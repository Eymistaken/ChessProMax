"""Turn the 32x32 pixel grids from xmas_pixel_port.py into framed SVG pieces.

Usage: python3 -I build_xmas_svgs.py <grids_json> <out_dir> <preview_png_dir>

Every piece uses the same pixel size (viewBox V x V art pixels). Each piece's lowest
row sits on the baseline at 92% of the height and its bounding box is centered
horizontally, so the tallest pieces reach ~10% from the top. Same-colored horizontal
runs are merged into one <path> per color; shape-rendering="crispEdges" keeps the
pixel art sharp without hairline seams between colors.
Also writes 256x256 RGBA PNG previews of exactly the same framing (nearest sampling).
"""
import json
import os
import sys

from PIL import Image

V = 39.0          # viewBox size in art pixels: 32 rows tallest piece -> 82% of the height
BASELINE = 0.92   # bottom edge of every piece


def bbox(g):
    rows = [y for y in range(32) if any(g[y])]
    cols = [x for x in range(32) if any(g[y][x] for y in range(32))]
    return cols[0], rows[0], cols[-1], rows[-1]


def frame(g):
    c0, r0, c1, r1 = bbox(g)
    cx = (c0 + c1 + 1) / 2.0
    x0 = cx - V / 2.0
    y0 = (r1 + 1) - BASELINE * V
    return x0, y0


def fmt(v):
    s = ("%.3f" % v).rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def to_svg(g):
    x0, y0 = frame(g)
    runs = {}
    order = []
    for y in range(32):
        x = 0
        while x < 32:
            c = g[y][x]
            if c is None:
                x += 1
                continue
            w = 1
            while x + w < 32 and g[y][x + w] == c:
                w += 1
            if c not in runs:
                runs[c] = []
                order.append(c)
            runs[c].append("M%d %dh%dv1h-%dz" % (x, y, w, w))
            x += w
    # Draw the outline color first so nothing depends on paint order anyway (runs never overlap).
    paths = "".join('<path fill="%s" d="%s"/>' % (c, "".join(runs[c])) for c in order)
    return ('<svg xmlns="http://www.w3.org/2000/svg" style="color-scheme:light only" '
            'viewBox="%s %s %s %s" shape-rendering="crispEdges">%s</svg>\n'
            % (fmt(x0), fmt(y0), fmt(V), fmt(V), paths))


def to_png(g, size=256):
    x0, y0 = frame(g)
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = im.load()
    s = V / size
    for j in range(size):
        fy = y0 + (j + 0.5) * s
        iy = int(fy // 1)
        if not 0 <= iy < 32:
            continue
        for i in range(size):
            fx = x0 + (i + 0.5) * s
            ix = int(fx // 1)
            if 0 <= ix < 32:
                c = g[iy][ix]
                if c:
                    px[i, j] = (int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16), 255)
    return im


def main():
    grids = json.load(open(sys.argv[1]))
    out_dir, prev_dir = sys.argv[2], sys.argv[3]
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(prev_dir, exist_ok=True)
    for name, g in grids.items():
        svg = to_svg(g)
        with open(os.path.join(out_dir, name + ".svg"), "w") as f:
            f.write(svg)
        to_png(g).save(os.path.join(prev_dir, name + ".png"))
        x0, y0 = frame(g)
        c0, r0, c1, r1 = bbox(g)
        print("%s  %5d bytes  top %.1f%%  base %.1f%%  left %.1f%%  right %.1f%%" % (
            name, len(svg), 100 * (r0 - y0) / V, 100 * (r1 + 1 - y0) / V, 100 * (c0 - x0) / V, 100 * (c1 + 1 - x0) / V))


if __name__ == "__main__":
    main()

"""Python port of the 32x32 "xmas" pixel-art chess pieces from
rescatorcz74-collab/Xmass-chess (index.html, GPL-3.0), transcribed by hand from the
drawing code (XPAL, xmasGrid, angelBase, XMAS_DRAW, drawXmasPiece) so that the
downloaded JavaScript never has to be executed.

Usage: python3 -I xmas_pixel_port.py <out_json>
Writes {"wK": [[color-or-null]*32]*32, ...} (rows top to bottom).
Side mapping (from the source engine: WHITE = 0, BLACK = 1):
  white = 0 = Ice Kingdom ("Ledové království"), black = 1 = Santa and friends.
"""
import json
import math
import sys

XPAL = {
    0: dict(
        ol='#13213f', snow='#ffffff', snowS='#c9dcf2', snowH='#ffffff',
        ice='#c4e8ff', iceS='#78b9e8', iceD='#3a7fc2', iceH='#f4fcff',
        robe='#5b93e0', robeS='#3462b0', robeH='#9cc4ff',
        gown='#a9d6ff', gownS='#5f9fe0', gownH='#e4f4ff',
        skin='#f6e2d8', skinS='#d9b7aa', coal='#1a1c2c', carrot='#ff8a2a', carrotS='#c95a10',
        twig='#7a4e2a', gem='#b98cff', silver='#eef6ff', silverS='#a9bfdc',
        scarf='#4fa3ff', scarfS='#2a6fc9', eye='#1d4f9c', hair='#f4f8ff', hairS='#bfd0e8', lips='#c06a86'),
    1: dict(
        ol='#2b0a0a', red='#d9252f', redS='#911219', redH='#ff6b5f',
        white='#ffffff', whiteS='#d0d7e2', skin='#f7c49c', skinS='#d8926a', cheek='#ef7f76',
        ging='#c46c2c', gingS='#88431a', gingH='#eb9d52',
        green='#2fa84f', greenS='#17702f', greenH='#74e08c',
        gold='#ffd23f', goldS='#c9921a', black='#1c1414', blackH='#4a3c3c',
        brick='#bd4a2e', brickS='#7d2a18', brickH='#e0734f', mortar='#ecd2b0',
        fur='#a86a2f', furS='#704217', furH='#d9a35e', antler='#ead09a', antlerS='#b08c52', nose='#ff2424',
        smoke='#e8e8ee', smokeS='#b6bac6', wood='#8a5526', eye='#1c1414', hair='#ffd66b', hairS='#d9a33a',
        wing='#ffffff', wingS='#c9d4e6'),
}


class P:
    """Attribute access to a palette; a missing color raises instead of silently passing."""

    def __init__(self, d):
        self.__dict__.update(d)


def jsround(v):
    return math.floor(v + 0.5)


def ceil(v):
    return math.ceil(v)


class Grid:
    def __init__(self):
        self.G = [None] * (32 * 32)

    def px(self, x, y, c):
        assert c is not None
        x = math.floor(x)
        y = math.floor(y)
        if 0 <= x < 32 and 0 <= y < 32:
            self.G[y * 32 + x] = c

    def clear(self, x, y):
        if 0 <= x < 32 and 0 <= y < 32:
            self.G[y * 32 + x] = None

    def rect(self, x, y, w, h, c):
        j = y
        while j < y + h:
            i = x
            while i < x + w:
                self.px(i, j, c)
                i += 1
            j += 1

    def srect(self, x, y, w, h, c, s, hi=None):
        j = y
        while j < y + h:
            i = x
            while i < x + w:
                f = (i - x) / max(1, w - 1)
                self.px(i, j, s if f > 0.72 else (hi if (hi and f < 0.16) else c))
                i += 1
            j += 1

    def ell(self, cx, cy, rx, ry, c):
        y = math.floor(cy - ry - 1)
        while y <= cy + ry + 1:
            x = math.floor(cx - rx - 1)
            while x <= cx + rx + 1:
                dx = (x + 0.5 - cx) / rx
                dy = (y + 0.5 - cy) / ry
                if dx * dx + dy * dy <= 1:
                    self.px(x, y, c)
                x += 1
            y += 1

    def sell(self, cx, cy, rx, ry, c, s, hi=None):
        y = math.floor(cy - ry - 1)
        while y <= cy + ry + 1:
            x = math.floor(cx - rx - 1)
            while x <= cx + rx + 1:
                dx = (x + 0.5 - cx) / rx
                dy = (y + 0.5 - cy) / ry
                if dx * dx + dy * dy <= 1:
                    col = c
                    if dx * 0.8 + dy * 0.45 > 0.5:
                        col = s
                    elif hi and -dx * 0.6 - dy * 0.7 > 0.5:
                        col = hi
                    self.px(x, y, col)
                x += 1
            y += 1

    @staticmethod
    def in_poly(pts, x, y):
        ins = False
        j = len(pts) - 1
        for i in range(len(pts)):
            xi, yi = pts[i]
            xj, yj = pts[j]
            if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
                ins = not ins
            j = i
        return ins

    def poly(self, pts, c):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        for y in range(math.floor(min(ys)), ceil(max(ys)) + 1):
            for x in range(math.floor(min(xs)), ceil(max(xs)) + 1):
                if self.in_poly(pts, x + 0.5, y + 0.5):
                    self.px(x, y, c)

    def spoly(self, pts, c, s, hi=None):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        x0, x1 = math.floor(min(xs)), ceil(max(xs))
        for y in range(math.floor(min(ys)), ceil(max(ys)) + 1):
            mn, mx = 99, -1
            for x in range(x0, x1 + 1):
                if self.in_poly(pts, x + 0.5, y + 0.5):
                    mn = min(mn, x)
                    mx = max(mx, x)
            if mx < 0:
                continue
            for x in range(mn, mx + 1):
                if not self.in_poly(pts, x + 0.5, y + 0.5):
                    continue
                f = (x - mn) / max(1, mx - mn)
                self.px(x, y, s if f > 0.7 else (hi if (hi and f < 0.17) else c))

    def line(self, x0, y0, x1, y1, c):
        x0, y0, x1, y1 = jsround(x0), jsround(y0), jsround(x1), jsround(y1)
        dx = abs(x1 - x0)
        dy = -abs(y1 - y0)
        sx = 1 if x0 < x1 else -1
        sy = 1 if y0 < y1 else -1
        err = dx + dy
        while True:
            self.px(x0, y0, c)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def dots(self, lst, c):
        for x, y in lst:
            self.px(x, y, c)


def angel_base(d, P, fur):
    GH = '#ffe98a'
    d.spoly([[13, 14], [9.5, 3.5], [6, 4.5], [3.5, 10], [4.5, 17], [8, 22], [12, 23], [13.5, 19]], P.gold, P.goldS, GH)
    d.line(9, 6, 12, 15, P.goldS); d.line(6, 10, 11, 18, P.goldS); d.line(5, 15, 10, 21, P.goldS)
    d.spoly([[19, 14], [22.5, 3.5], [26, 4.5], [28.5, 10], [27.5, 17], [24, 22], [20, 23], [18.5, 19]], P.gold, P.goldS, GH)
    d.line(23, 6, 20, 15, P.goldS); d.line(26, 10, 21, 18, P.goldS); d.line(27, 15, 22, 21, P.goldS)
    d.spoly([[13.5, 12.5], [18.5, 12.5], [19.5, 19], [24.5, 30], [7.5, 30], [12.5, 19]], P.red, P.redS, P.redH)
    if fur:
        d.rect(8, 28, 16, 3, P.white); d.rect(20, 28, 4, 3, P.whiteS); d.rect(13, 12, 6, 2, P.white)
    else:
        d.rect(8, 29, 16, 2, P.gold); d.rect(20, 29, 4, 2, P.goldS); d.rect(13, 12, 6, 1, P.gold)
    d.rect(13, 18, 7, 1, P.gold)
    d.line(16, 19, 16, 27 if fur else 28, P.gold)
    d.poly([[13, 13.5], [10.5, 20], [13, 20.5]], P.redS)
    d.poly([[19, 13.5], [21.5, 20], [19, 20.5]], P.redS)
    d.rect(12, 7, 2, 7, P.hair); d.rect(18, 7, 2, 7, P.hairS)
    d.sell(16, 7.6, 3.6, 3.6, P.hair, P.hairS)
    d.sell(16, 8.4, 2.6, 2.8, P.skin, P.skinS)
    d.dots([[15, 8], [17, 8]], P.eye); d.px(16, 10, P.cheek)
    d.px(16, 11, P.skinS)
    d.ell(16, 2.6, 4, 1.3, P.gold)
    for x in range(15, 18):
        d.clear(x, 2)
    d.px(19, 3, P.goldS)


# ---------------- Ice Kingdom (side 0) ----------------
def ice_pawn(d, P):  # small snowman
    d.sell(16, 25.5, 7, 5.2, P.snow, P.snowS, P.snowH)
    d.line(10, 22, 6, 18, P.twig); d.line(7, 19, 6, 21, P.twig)
    d.line(22, 22, 26, 18, P.twig); d.line(25, 19, 26, 21, P.twig)
    d.sell(16, 16.8, 4.8, 4.4, P.snow, P.snowS, P.snowH)
    d.rect(11, 20, 10, 2, P.scarf); d.rect(19, 20, 2, 2, P.scarfS)
    d.rect(18, 22, 2, 3, P.scarf); d.px(19, 23, P.scarfS); d.px(19, 24, P.scarfS)
    d.ell(16, 12.6, 4.2, 2.2, P.scarf); d.rect(18, 12, 2, 2, P.scarfS)
    d.px(16, 10, P.snow); d.px(15, 10, P.snow); d.px(16, 9, P.snow)
    d.dots([[14, 16], [17, 16]], P.coal)
    d.dots([[16, 17], [17, 17]], P.carrot); d.px(18, 17, P.carrotS)
    d.dots([[16, 24], [16, 27]], P.coal)


def ice_rook(d, P):  # ice obelisk
    d.srect(7, 27, 18, 4, P.ice, P.iceD, P.iceH)
    d.rect(7, 27, 18, 1, P.iceH)
    d.spoly([[10, 27], [22, 27], [20.5, 11], [11.5, 11]], P.ice, P.iceS, P.iceH)
    d.rect(11, 11, 10, 1, P.iceS)
    d.spoly([[11, 11.5], [21, 11.5], [16, 4]], P.iceH, P.iceS, P.snow)
    d.line(16, 16, 16, 23, P.iceD); d.line(13, 19, 19, 19, P.iceD)
    d.dots([[14, 17], [18, 17], [14, 21], [18, 21]], P.iceD)
    d.dots([[13, 8], [12, 13], [12, 24]], P.snow)


def ice_knight(d, P):  # ice horse
    d.srect(8, 27, 16, 4, P.ice, P.iceD, P.iceH)
    d.rect(8, 27, 16, 1, P.iceH)
    d.poly([[20, 9], [26, 11], [21, 13]], P.iceS)
    d.poly([[21, 13], [27, 16], [22, 17]], P.iceS)
    d.poly([[22, 17], [27, 21], [22, 21]], P.iceS)
    d.poly([[22, 21], [26, 25], [22, 25]], P.iceS)
    d.spoly([[22, 27], [23, 17], [21, 11], [18, 8], [14, 8], [10, 11], [6, 15], [6, 18], [8, 19.5], [11, 19], [14, 18.5], [15, 22], [12, 27]], P.ice, P.iceS, P.iceH)
    d.poly([[16, 8.5], [17, 3], [19.5, 8.5]], P.ice); d.px(17, 6, P.iceS)
    d.rect(7, 15, 3, 1, P.iceH)
    d.px(12, 12, P.iceD); d.px(13, 12, P.iceD); d.px(12, 11, P.snow)
    d.px(7, 17, P.iceD)
    d.line(14, 19, 13, 25, P.iceS)


def ice_bishop(d, P):  # icicle mage
    d.line(25, 9, 25, 30, P.iceD)
    d.spoly([[25, 1], [27.5, 5], [25, 9.5], [22.5, 5]], P.ice, P.iceS, P.snow)
    d.spoly([[12, 17], [20, 17], [24, 30], [8, 30]], P.robe, P.robeS, P.robeH)
    d.rect(8, 29, 16, 2, P.snow); d.rect(19, 29, 5, 2, P.snowS)
    d.poly([[10, 31], [11, 28], [12, 31]], P.ice)
    d.line(16, 18, 16, 28, P.robeS)
    d.sell(21.5, 20, 2.3, 2.6, P.robe, P.robeS)
    d.px(24, 20, P.skin); d.px(24, 21, P.skinS)
    d.sell(16, 14.6, 3.4, 3.2, P.skin, P.skinS)
    d.dots([[15, 14], [17, 14]], P.eye)
    d.spoly([[10.5, 12.5], [21.5, 12.5], [16, 1.5]], P.robe, P.robeS, P.robeH)
    d.rect(10, 11, 12, 2, P.robeS); d.rect(10, 11, 12, 1, P.robeH)
    d.line(16, 5, 16, 9, P.snow); d.line(14, 7, 18, 7, P.snow); d.dots([[14, 5], [18, 5], [14, 9], [18, 9]], P.robeH)
    d.dots([[10, 13], [10, 14], [21, 13], [21, 14], [21, 15]], P.ice)


def ice_queen(d, P):  # Snow Queen
    d.poly([[8, 19], [5, 9], [10, 13], [10.5, 6], [13, 12], [16, 9], [19, 12], [21.5, 6], [22, 13], [27, 9], [24, 19]], P.iceS)
    d.poly([[9, 18], [7, 11], [11, 14], [12, 9], [14, 13], [16, 11], [18, 13], [20, 9], [21, 14], [25, 11], [23, 18]], P.ice)
    d.spoly([[12.5, 15.5], [19.5, 15.5], [26, 30], [6, 30]], P.gown, P.gownS, P.gownH)
    d.rect(6, 29, 20, 2, P.snow); d.rect(21, 29, 5, 2, P.snowS)
    d.dots([[12, 24], [11, 25], [13, 25], [12, 26], [19, 21], [18, 22], [20, 22], [19, 23], [16, 27], [15, 26], [17, 26]], P.snow)
    d.rect(13, 18, 6, 1, P.silver)
    d.sell(16, 10.8, 4.3, 4.6, P.hair, P.hairS)
    d.rect(11, 11, 2, 6, P.hair); d.rect(19, 11, 2, 6, P.hairS)
    d.sell(16, 11.6, 3.1, 3.2, P.skin, P.skinS)
    d.dots([[15, 11], [17, 11]], P.eye); d.px(16, 13, P.lips)
    d.spoly([[12, 8], [12.5, 2.5], [14.2, 6], [16, 0.5], [17.8, 6], [19.5, 2.5], [20, 8]], P.ice, P.iceS, P.snow)
    d.px(16, 6, P.gem)


def ice_king(d, P):  # King Frost
    d.spoly([[10, 15], [22, 15], [25.5, 30], [6.5, 30]], P.robe, P.robeS, P.robeH)
    d.rect(7, 28, 18, 3, P.snow); d.rect(21, 28, 4, 3, P.snowS)
    d.rect(15, 18, 2, 10, P.snow)
    d.dots([[15, 20], [16, 24], [9, 29], [13, 29], [17, 29], [21, 29]], P.coal)
    d.sell(8.8, 20.5, 2.5, 4.4, P.robe, P.robeS, P.robeH)
    d.sell(23.2, 20.5, 2.5, 4.4, P.robe, P.robeS)
    d.rect(7, 24, 4, 1, P.snow); d.rect(21, 24, 4, 1, P.snow)
    d.dots([[8, 25], [9, 25], [23, 25], [24, 25]], P.skin)
    d.sell(16, 14.8, 7, 2.3, P.snow, P.snowS)
    d.spoly([[12, 11.5], [20, 11.5], [19.5, 20], [16, 24], [12.5, 20]], P.hair, P.hairS, P.snow)
    d.line(14, 14, 15, 20, P.hairS); d.line(18, 14, 17, 20, P.hairS)
    d.sell(16, 9.6, 3.6, 3, P.skin, P.skinS)
    d.rect(13, 7, 3, 1, P.snow); d.rect(17, 7, 3, 1, P.snow)
    d.dots([[14, 9], [18, 9]], P.eye)
    d.px(16, 10, P.skinS)
    d.rect(13, 11, 7, 1, P.snow)
    d.srect(11, 4, 10, 2, P.silver, P.silverS, P.snow)
    d.poly([[11, 4.5], [11.5, 0], [13.5, 4.5]], P.ice)
    d.poly([[14.5, 4.5], [16, -0.5], [17.5, 4.5]], P.ice)
    d.poly([[18.5, 4.5], [20.5, 0], [21, 4.5]], P.ice)
    d.px(16, 5, P.gem); d.px(12, 5, P.scarf); d.px(20, 5, P.scarf)


# ---------------- Santa and friends (side 1) ----------------
def santa_pawn(d, P):  # gingerbread in red icing
    d.sell(13, 26.5, 2.7, 3.7, P.red, P.redS, P.redH)
    d.sell(19, 26.5, 2.7, 3.7, P.red, P.redS, P.redH)
    d.sell(10, 19.2, 3.6, 1.9, P.red, P.redS, P.redH)
    d.sell(22, 19.2, 3.6, 1.9, P.red, P.redS, P.redH)
    d.spoly([[12, 17], [20, 17], [21, 25], [11, 25]], P.red, P.redS, P.redH)
    d.sell(16, 13.2, 4.6, 4.4, P.red, P.redS, P.redH)
    d.dots([[7, 18], [8, 19], [7, 20], [25, 18], [24, 19], [25, 20]], P.white)
    d.dots([[11, 28], [12, 29], [13, 28], [14, 29], [18, 29], [19, 28], [20, 29], [21, 28]], P.white)
    d.dots([[14, 15], [15, 16], [16, 16], [17, 16], [18, 15]], P.white)
    d.dots([[14, 12], [18, 12]], P.white); d.dots([[14, 11], [18, 11]], P.black)
    d.px(16, 19, P.white); d.px(16, 21, P.gold); d.px(16, 23, P.white)


def santa_rook(d, P):  # chimney of bright red bricks
    B, BS, BH = '#d9252f', '#911219', '#ff6b5f'
    d.srect(6, 28, 20, 3, BS, P.black, B)
    d.srect(9, 12, 14, 16, B, BS, BH)
    for y in [15, 18, 21, 24, 27]:
        d.rect(9, y, 14, 1, P.white)
    for row in range(5):
        y0 = 12 + row * 3
        xs = [12, 17, 21] if row % 2 else [10, 15, 19]
        for x in xs:
            d.rect(x, y0, 1, 3 if row == 0 else 2, P.white)
    d.srect(7, 9, 18, 3, BS, P.black, B)
    d.ell(16, 8.6, 9.2, 2.2, P.white)
    d.rect(8, 9, 2, 2, P.white); d.px(13, 11, P.white); d.px(21, 11, P.white); d.px(21, 12, P.white)
    d.rect(18, 8, 6, 1, P.whiteS)
    d.sell(19.5, 4.6, 2.6, 2, P.smoke, P.smokeS)
    d.sell(23, 2.4, 1.8, 1.4, P.smoke, P.smokeS)
    d.dots([[13, 19], [14, 18], [15, 19], [17, 19], [18, 18], [19, 19], [14, 20], [18, 20]], P.green)
    d.dots([[15, 20], [16, 19], [17, 20], [16, 21]], P.gold)


def santa_knight(d, P):  # red-nosed reindeer with a red and white scarf
    d.srect(8, 27, 16, 4, P.red, P.redS, P.redH)
    d.rect(8, 27, 16, 2, P.white); d.rect(20, 27, 4, 2, P.whiteS)
    d.line(16, 9, 14, 2, P.antler); d.line(15, 5, 12, 3, P.antler); d.line(14, 2, 13, 0, P.antler)
    d.line(19, 9, 21, 2, P.antlerS); d.line(20, 5, 23, 3, P.antlerS); d.line(21, 2, 22, 0, P.antlerS)
    d.spoly([[22, 27], [22.5, 18], [21, 13], [18, 9], [14, 9], [9, 12], [6, 15], [6, 18.5], [10, 19.5], [13, 18.5], [14.5, 22], [12, 27]], P.fur, P.furS, P.furH)
    d.poly([[19, 11], [24, 9], [21.5, 13]], P.furS)
    d.sell(8.5, 16.5, 2.8, 2.2, P.furH, P.fur)
    d.sell(5.6, 15.4, 2.3, 2.1, P.nose, P.redS, P.redH)
    d.px(4, 14, P.white)
    d.px(13, 12, P.eye); d.px(12, 12, P.white)
    for x in range(13, 24):
        y = jsround(21.5 - (x - 13) * 0.25)
        c = P.white if (x >> 1) % 2 else P.red
        d.rect(x, y, 1, 3, c)
    d.rect(13, 24, 3, 3, P.red); d.px(14, 25, P.white); d.px(13, 26, P.white)


def santa_bishop(d, P):  # elf in red and white with a slingshot
    for y in range(27, 30):
        c = P.white if y % 2 else P.red
        d.rect(12, y, 3, 1, c); d.rect(18, y, 3, 1, c)
    d.rect(10, 30, 5, 1, P.black); d.rect(18, 30, 5, 1, P.black); d.px(10, 29, P.black); d.px(22, 29, P.black)
    d.spoly([[12, 18], [20, 18], [23, 27.5], [9, 27.5]], P.red, P.redS, P.redH)
    d.rect(9, 26, 15, 2, P.white); d.rect(20, 26, 4, 2, P.whiteS)
    d.rect(11, 22, 10, 1, P.black); d.px(16, 22, P.gold); d.px(15, 22, P.gold)
    d.rect(15, 18, 2, 4, P.white)
    d.line(12, 19, 10, 23, P.red); d.line(11, 19, 9, 23, P.redS); d.px(9, 24, P.skin)
    d.line(20, 19, 23, 15, P.red); d.line(21, 19, 24, 15, P.redS)
    d.px(24, 14, P.skin); d.px(23, 14, P.skin)
    d.line(25, 16, 25, 13, P.wood); d.line(25, 13, 23, 10, P.wood); d.line(25, 13, 27, 10, P.wood)
    d.line(23, 10, 27, 10, P.white)
    d.sell(28.5, 6.5, 1.8, 1.8, P.red, P.redS); d.px(28, 6, P.white); d.px(29, 7, P.white)
    d.poly([[13, 13], [9, 10.5], [12.5, 16]], P.skin); d.px(10, 11, P.skinS)
    d.poly([[19, 13], [23, 10.5], [19.5, 16]], P.skinS)
    d.sell(16, 14.6, 3.8, 3.7, P.skin, P.skinS)
    d.dots([[15, 14], [17, 14]], P.black)
    d.dots([[13, 15], [19, 15]], P.cheek)
    d.px(16, 16, P.redS)
    d.spoly([[11.5, 12], [20.5, 12], [17.5, 4], [15, 3]], P.red, P.redS, P.redH)
    d.poly([[15, 3], [17.5, 4.2], [21, 2.5], [20.5, 1.5]], P.red)
    d.sell(21.6, 2, 1.6, 1.6, P.white, P.whiteS)
    d.srect(11, 11, 10, 2, P.white, P.whiteS)


def santa_queen(d, P):  # angel with golden wings and a scepter
    angel_base(d, P, False)
    d.line(22, 9, 22, 29, P.white)
    d.dots([[22, 3], [21, 4], [22, 4], [23, 4], [19, 5], [20, 5], [21, 5], [22, 5], [23, 5], [24, 5], [25, 5], [20, 6], [21, 6], [22, 6], [23, 6], [24, 6], [21, 7], [22, 7], [23, 7], [20, 8], [21, 8], [23, 8], [24, 8]], P.white)
    d.dots([[22, 5], [21, 6], [22, 6], [23, 6]], P.gold)
    d.dots([[21, 17], [21, 18]], P.skin)
    d.dots([[15, 16], [16, 16]], P.skin)


def santa_king(d, P):  # Santa
    d.srect(10, 28, 5, 3, P.black, P.black, P.blackH)
    d.srect(17, 28, 5, 3, P.black, P.black, P.blackH)
    d.spoly([[10, 16.5], [22, 16.5], [24.5, 28], [7.5, 28]], P.red, P.redS, P.redH)
    d.rect(8, 26, 16, 2, P.white); d.rect(20, 26, 4, 2, P.whiteS)
    d.rect(15, 17, 2, 9, P.white)
    d.rect(9, 21, 14, 2, P.black); d.srect(14, 21, 4, 2, P.gold, P.goldS); d.px(15, 21, P.black); d.px(16, 22, P.black)
    d.sell(8.6, 20.5, 2.6, 4.2, P.red, P.redS, P.redH)
    d.sell(23.4, 20.5, 2.6, 4.2, P.red, P.redS)
    d.rect(7, 24, 4, 1, P.white); d.rect(21, 24, 4, 1, P.white)
    d.sell(8.6, 26, 1.8, 1.4, P.black, P.black, P.blackH)
    d.sell(23.4, 26, 1.8, 1.4, P.black, P.black, P.blackH)
    d.sell(16, 15.4, 5.8, 4.4, P.white, P.whiteS)
    d.dots([[13, 18], [16, 19], [18, 17]], P.whiteS)
    d.sell(16, 10.6, 3.9, 3.1, P.skin, P.skinS)
    d.dots([[14, 10], [18, 10]], P.black)
    d.dots([[13, 11], [19, 11]], P.cheek)
    d.px(16, 11, P.cheek)
    d.rect(13, 12, 3, 1, P.white); d.rect(17, 12, 3, 1, P.white); d.px(16, 12, P.whiteS)
    d.spoly([[11, 8], [21, 8], [19.5, 3.5], [14, 2.5]], P.red, P.redS, P.redH)
    d.poly([[15.5, 2.8], [19.5, 3.5], [24.5, 6.5], [23, 7.5]], P.redS)
    d.srect(10, 7, 12, 2, P.white, P.whiteS)
    d.sell(24.6, 7.4, 1.9, 1.9, P.white, P.whiteS)


DRAW = {
    'w': {'P': ice_pawn, 'N': ice_knight, 'B': ice_bishop, 'R': ice_rook, 'Q': ice_queen, 'K': ice_king},
    'b': {'P': santa_pawn, 'N': santa_knight, 'B': santa_bishop, 'R': santa_rook, 'Q': santa_queen, 'K': santa_king},
}
SIDE = {'w': 0, 'b': 1}


def draw_piece(color, ptype):
    d = Grid()
    pal = P(XPAL[SIDE[color]])
    DRAW[color][ptype](d, pal)
    G = d.G

    def filled(x, y):
        return 0 <= x < 32 and 0 <= y < 32 and G[y * 32 + x] is not None

    out = []
    for y in range(32):
        row = []
        for x in range(32):
            col = G[y * 32 + x]
            if col is None and (filled(x - 1, y) or filled(x + 1, y) or filled(x, y - 1) or filled(x, y + 1)):
                col = pal.ol
            row.append(col)
        out.append(row)
    return out


def main():
    res = {}
    for c in 'wb':
        for t in 'KQRBNP':
            res[c + t] = draw_piece(c, t)
    json.dump(res, open(sys.argv[1], 'w'))
    for k, g in res.items():
        ys = [y for y in range(32) if any(g[y])]
        xs = [x for x in range(32) if any(g[y][x] for y in range(32))]
        print(k, 'rows %d..%d' % (ys[0], ys[-1]), 'cols %d..%d' % (xs[0], xs[-1]),
              'colors', len({c for r in g for c in r if c}))


if __name__ == '__main__':
    main()

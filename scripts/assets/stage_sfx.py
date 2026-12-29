"""Layers the sounds of the 3D stage from recordings the game already ships.

Usage: python3 stage_sfx.py <assets_root>

Every source is one of the CC0 1.0 recordings in public/assets/sfx (see
CREDITS.md); what is added to them (sub sweeps, crackle, a room) is synthesized
here. Writes public/assets/sfx/stage-*/ and updates manifest.json and the "3D
stage" part of CREDITS.md in place. Run it after build_manifest.py. Needs numpy
and ffmpeg with libvorbis.

- stage-bolt: lightning that strikes on the board.
- stage-ignite: a piece catches fire.
- stage-rubble: a piece breaks and its fragments fall on the board.
- stage-blast: the explosion behind the mated king.
- stage-column: a pillar of light comes down and stands.
- stage-void: a black hole swallows a piece.
"""
import json
import os
import subprocess
import sys

import numpy as np

SR = 44100
rng = np.random.default_rng(311)


def read(root, name):
    cat = name.rsplit("-", 1)[0]
    path = os.path.join(root, "sfx", cat, name + ".ogg")
    if not os.path.exists(path):
        path = os.path.join(root, "sfx", name + ".ogg")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-i", path, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], check=True, capture_output=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)
    return x / (np.max(np.abs(x)) + 1e-9)


def speed(x, k):
    """Faster and higher (k > 1) or slower and deeper, like a tape."""
    n = int(len(x) / k)
    at = np.arange(n) * k
    return np.stack([np.interp(at, np.arange(len(x)), x[:, c]) for c in (0, 1)], 1)


def band(x, lo, hi, soft=0.25):
    """Keeps lo..hi Hz with soft shoulders (octaves)."""
    f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-6
    up = 1 / (1 + np.exp(-(np.log2(f / lo)) / soft * 2)) if lo > 0 else np.ones_like(f)
    down = 1 / (1 + np.exp((np.log2(f / hi)) / soft * 2)) if hi < SR / 2 else np.ones_like(f)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * (up * down)[:, None], len(x), axis=0)


def noise(sec, lo, hi):
    x = band(rng.standard_normal((int(SR * sec), 2)), lo, hi)
    return x / (np.max(np.abs(x)) + 1e-9)


def t_axis(sec):
    return np.arange(int(SR * sec)) / SR


def sweep(f0, f1, sec, curve=2.0):
    t = t_axis(sec)
    k = 1 - (1 - np.clip(t / sec, 0, 1)) ** curve
    return np.sin(2 * np.pi * np.cumsum(f0 * (f1 / f0) ** k) / SR)


def both(x):
    return np.stack([x, x], 1)


def shape(x, points):
    """A loudness curve through (second, level) points."""
    t = np.arange(len(x)) / SR
    return x * np.interp(t, [p[0] for p in points], [p[1] for p in points])[:, None]


def crackle(sec, rate, fall, lo=1800, hi=12000):
    """Sparks: short ticks that get rarer."""
    n = int(SR * sec)
    out = np.zeros((n, 2))
    t = 0.0
    while t < sec:
        t += rng.exponential(1 / (rate * np.exp(-t / fall) + 0.5))
        i = int(t * SR)
        m = int(SR * rng.uniform(0.0006, 0.004))
        if i + m >= n:
            break
        g = rng.pareto(2.4) * 0.25 + 0.08
        pan = rng.uniform(0.25, 0.75)
        out[i:i + m] += (rng.standard_normal(m) * np.linspace(1, 0, m) ** 2)[:, None] * min(g, 1.4) * np.array([1 - pan, pan]) * 2
    return band(out, lo, hi)


def room(x, tail, wet, dark=5200):
    """A large dark space around it."""
    n = int(SR * tail)
    ir = rng.standard_normal((n, 2)) * np.exp(-t_axis(tail)[:n] / (tail * 0.24))[:, None]
    ir = band(ir, 120, dark)
    ir[: int(SR * 0.012)] = 0
    size = len(x) + n
    f = np.fft.rfft(x, size, axis=0) * np.fft.rfft(ir, size, axis=0)
    y = np.fft.irfft(f, size, axis=0)
    y = y / (np.max(np.abs(y)) + 1e-9) * np.max(np.abs(x))
    out = np.zeros((size, 2))
    out[: len(x)] += x
    return out + y * wet


def mix(sec, *parts):
    n = int(SR * sec)
    out = np.zeros((n, 2))
    for x, at, g in parts:
        i = int(SR * at)
        m = min(len(x), n - i)
        if m > 0:
            out[i:i + m] += x[:m] * g
    return out


def finish(x, sec, fade=0.25):
    x = x[: int(SR * sec)].copy()
    # Rounded off, not clipped: the loudest layers push each other.
    x = np.tanh(x * 1.5 / (np.max(np.abs(x)) + 1e-9))
    n = int(SR * fade)
    x[-n:] *= (np.linspace(1, 0, n) ** 1.5)[:, None]
    x[: 40] *= np.linspace(0, 1, 40)[:, None]
    return x / np.max(np.abs(x)) * 10 ** (-1 / 20)


def bolt(R, i):
    crack = band(speed(R("thunder-1" if i == 0 else "thunder-3"), 1.5 + 0.25 * i), 500, 20000)
    snap = band(speed(R("explosion-3"), 1.7), 900, 20000)
    tear = shape(noise(0.5, 2200, 14000), [(0, 1), (0.02, 0.55), (0.09, 0.12), (0.1, 0.5), (0.16, 0.1), (0.5, 0)])
    low = both(sweep(150, 38, 0.6) * np.exp(-t_axis(0.6) / 0.16))
    x = mix(1.3, (tear, 0, 0.75), (snap, 0, 0.7), (crack, 0.0, 0.55), (low, 0, 0.75), (crackle(1.0, 90, 0.2), 0.04, 0.8), (band(R("zap-2"), 700, 9000), 0.0, 0.35))
    return finish(room(x, 1.1, 0.35), 1.7, 0.6)


def ignite(R, i):
    air = shape(band(speed(R("whoosh-2"), 0.78 - 0.08 * i), 90, 5200), [(0, 1), (3, 1)])
    fire = band(R("fire-2"), 60, 9000)
    flare = shape(noise(1.6, 120, 2600), [(0, 0), (0.03, 0.2), (0.12, 1), (0.35, 0.5), (0.9, 0.22), (1.6, 0)])
    thump = both(sweep(110, 42, 0.5) * np.exp(-t_axis(0.5) / 0.14))
    x = mix(2.4, (thump, 0.06, 0.8), (flare, 0, 0.8), (air, 0, 0.45), (fire, 0.05, 0.8), (crackle(2.2, 34, 0.9, 1200, 9000), 0.1, 0.55))
    return finish(room(x, 0.9, 0.2), 2.5, 0.9)


def rubble(R, i):
    hits = ["capture-1", "capture-2", "capture-4", "castle-1", "castle-2", "punch-4", "move-2", "move-3"]
    parts = [(band(speed(R("punch-4"), 0.8), 60, 9000), 0, 0.9), (band(speed(R("glass-3"), 0.55 + 0.07 * i), 300, 7000), 0, 0.42), (shape(noise(0.5, 400, 5200), [(0, 1), (0.05, 0.35), (0.5, 0)]), 0, 0.3)]
    # The fragments come down one after the other, the small ones last.
    t = 0.09
    while t < 1.05:
        t += rng.exponential(0.035 + 0.05 * t)
        g = 0.62 * np.exp(-t / 0.42) * rng.uniform(0.5, 1.2)
        s = speed(R(hits[rng.integers(len(hits))]), rng.uniform(0.75, 1.25) + 0.75 * min(t, 0.9))
        pan = rng.uniform(0.2, 0.8)
        parts.append((s[: int(SR * 0.22)] * np.array([1 - pan, pan]) * 2, t, g))
    return finish(room(mix(1.5, *parts), 0.6, 0.16, 7000), 1.6, 0.5)


def blast(R, _i):
    far = band(speed(R("explosion-1"), 0.62), 0.1, 7000)
    wide = band(speed(R("boom-3"), 0.6), 0.1, 1400)
    roll = band(speed(R("thunder-2"), 0.55), 30, 2600)
    crack = band(speed(R("explosion-2"), 0.85), 200, 16000)
    low = both(sweep(74, 25, 3.2, 1.4) * np.exp(-t_axis(3.2) / 1.1))
    roar = shape(noise(5.0, 40, 900), [(0, 0.7), (0.15, 1), (1.2, 0.55), (3.0, 0.2), (5.0, 0)])
    x = mix(5.0, (crack, 0, 0.75), (far, 0, 1.0), (wide, 0, 0.7), (low, 0, 1.0), (roar, 0, 0.55), (roll, 0.25, 0.6))
    return finish(room(x, 2.6, 0.4, 3200), 5.2, 2.2)


def column(R, i):
    sec = 2.6
    t = t_axis(sec)
    base = 55 * (1.0 if i == 0 else 0.89)
    tone = np.zeros(len(t))
    for d in (0.994, 1.0, 1.007, 1.498, 2.004, 3.01):
        ph = base * d * t + rng.uniform()
        tone += (2 * (ph % 1) - 1) / (1.2 if d < 1.2 else 2.4)
    tone = band(both(tone / np.max(np.abs(tone))), 40, 1900)
    # It trembles as if it could hardly hold.
    tone *= (0.8 + 0.2 * np.sin(2 * np.pi * 17 * t + 2 * np.sin(2 * np.pi * 1.3 * t)))[:, None]
    tone = shape(tone, [(0, 0), (0.02, 1), (0.5, 0.75), (1.6, 0.5), (sec, 0)])
    air = shape(noise(sec, 900, 9000), [(0, 1), (0.05, 0.4), (0.6, 0.22), (sec, 0)])
    sing = band(speed(R("choir-1"), 0.75), 150, 6000)
    hit = band(speed(R("explosion-3"), 0.8), 0.1, 9000)
    low = both(sweep(120, 36, 0.9) * np.exp(-t_axis(0.9) / 0.3))
    x = mix(sec, (hit, 0, 0.75), (low, 0, 0.9), (tone, 0, 0.55), (air, 0, 0.35), (sing, 0.08, 0.3), (crackle(sec, 20, 1.0, 2500, 12000), 0, 0.3))
    return finish(room(x, 1.8, 0.4), 3.2, 1.2)


def void(R, _i):
    sec = 3.1
    t = t_axis(sec)
    # Everything runs backward into it, falling in pitch.
    back = speed(R("explosion-4"), 0.9)[::-1]
    back = band(back[-int(SR * sec):], 30, 5000)
    f = 150 * (30 / 150) ** (t / sec) ** 1.4
    ph = np.cumsum(f) / SR
    drone = 0.6 * np.sin(2 * np.pi * ph) + 0.35 * np.sin(2 * np.pi * ph * 1.503) + 0.3 * (2 * ((ph * 2.01) % 1) - 1)
    turn = 0.72 + 0.28 * np.sin(2 * np.pi * np.cumsum(9 - 6.5 * t / sec) / SR)
    drone = shape(band(both(drone * turn), 25, 1500), [(0, 0.15), (sec * 0.75, 1), (sec, 0.85)])
    wind = shape(noise(sec, 250, 2600), [(0, 0.05), (sec * 0.85, 1), (sec, 0.2)])
    x = mix(sec + 0.9, (drone, 0, 0.75), (back, max(0, sec - len(back) / SR), 0.75), (wind, 0, 0.4), (both(sweep(70, 22, 0.85) * np.exp(-t_axis(0.85) / 0.35)), sec - 0.02, 1.15))
    return finish(room(x, 1.6, 0.3, 2600), sec + 1.2, 0.7)


KINDS = {"stage-bolt": (bolt, 2), "stage-ignite": (ignite, 2), "stage-rubble": (rubble, 3), "stage-blast": (blast, 1), "stage-column": (column, 2), "stage-void": (void, 1)}


def loud(x):
    """Loudest 300 ms, as in the other categories: variants play equally loud."""
    n = int(SR * 0.3)
    e = np.concatenate([[0], np.cumsum(np.mean(x ** 2, axis=1))])
    return np.sqrt(np.max(e[min(n, len(e) - 1):] - e[: max(1, len(e) - n)]) / n)


def main():
    assets = sys.argv[1]
    cache = {}
    used = set()

    def R(name):
        used.add(name)
        if name not in cache:
            cache[name] = read(assets, name)
        return cache[name]

    path = os.path.join(assets, "manifest.json")
    manifest = json.load(open(path))
    lines = []
    for cat, (make, count) in KINDS.items():
        used.clear()
        made = [make(R, i) for i in range(count)]
        want = np.mean([loud(x) for x in made])
        os.makedirs(os.path.join(assets, "sfx", cat), exist_ok=True)
        recs = []
        for i, x in enumerate(made):
            rel = "sfx/%s/%s-%d.ogg" % (cat, cat, i + 1)
            subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-map_metadata", "-1", "-c:a", "libvorbis", "-q:a", "3", os.path.join(assets, rel)], input=x.astype(np.float32).tobytes(), check=True)
            recs.append({"file": rel, "gain": round(float(want / loud(x)), 2), "durationMs": round(len(x) / SR * 1000)})
        manifest["sfx"][cat] = recs
        lines.append("- `%s` (%d): from %s" % (cat, count, ", ".join("`%s`" % n for n in sorted(used))))
        print(cat, recs)
    with open(path, "w") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write("\n")

    credits = os.path.join(assets, "CREDITS.md")
    text = open(credits).read()
    head = "### 3D stage"
    part = head + "\n\nThe `stage-*` sounds are layered by `scripts/assets/stage_sfx.py` from recordings listed in this file (all CC0 1.0); the sub sweeps, the crackle and the room around them are synthesized there.\n\n" + "\n".join(lines) + "\n\n"
    if head in text:
        a = text.index(head)
        ends = [text.find(m, a + 5) for m in ("\n## ", "\n### ")]
        b = min(e for e in ends if e > 0) + 1
        text = text[:a] + part + text[b:]
    else:
        a = text.index("## Evil Gotham mode")
        text = text[:a] + part + text[a:]
    open(credits, "w").write(text)


if __name__ == "__main__":
    main()

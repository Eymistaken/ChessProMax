"""Synthesizes the Evil Gotham sounds (no samples, no third-party material).

Usage: python3 evil_sfx.py <assets_root> <sfx_build.json>

Writes public/assets/sfx/evil-*/ and records the files in sfx_build.json, so
build_manifest.py picks them up. Needs numpy and ffmpeg with libvorbis.

- evil-laser: a dry, clipped zap (45-75 ms body), detuned saw and square
  sweeping down, a band of noise on top and a short sub thump.
- evil-blast: six detuned copies of the zap a few milliseconds apart, with a
  heavier sub: the one shot that rebuilds the whole board.
- evil-scare: the blast's harshness held for most of a second.
- evil-hit: the thump under a shouted line.
- evil-lights: a breaker falling and a tube dying: the lights go out.
- evil-hum: a seamless, very quiet hiss with a low hum (looped by the game).
"""
import json
import os
import subprocess
import sys

import numpy as np

SR = 44100
rng = np.random.default_rng(29)


def t_axis(sec):
    return np.arange(int(SR * sec)) / SR


def sweep(f0, f1, sec, curve=2.2):
    """Phase of an exponential sweep that falls fast and settles."""
    t = t_axis(sec)
    k = 1 - (1 - np.clip(t / sec, 0, 1)) ** curve
    f = f0 * (f1 / f0) ** k
    return 2 * np.pi * np.cumsum(f) / SR


def saw(ph):
    return 2 * ((ph / (2 * np.pi)) % 1) - 1


def square(ph):
    return np.sign(np.sin(ph))


def band_noise(sec, lo, hi):
    n = int(SR * sec)
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    spec[(f < lo) | (f > hi)] = 0
    x = np.fft.irfft(spec, n)
    return x / (np.max(np.abs(x)) + 1e-9)


def clip(x, drive):
    return np.clip(x * drive, -1, 1)


def env(n, attack, body, tail):
    """Attack, flat body and a quick tail, all in seconds."""
    a, b, c = int(SR * attack), int(SR * body), int(SR * tail)
    e = np.concatenate([np.linspace(0, 1, max(1, a)), np.ones(b), np.linspace(1, 0, max(1, c)) ** 1.6])
    out = np.zeros(n)
    m = min(n, len(e))
    out[:m] = e[:m]
    return out


def zap(f0=1150, f1=165, body=0.06, tail=0.024, detune=1.0, sub=1.0):
    sec = body + tail + 0.02
    n = int(SR * sec)
    ph = sweep(f0 * detune, f1 * detune, sec)[:n]
    ph2 = sweep(f0 * detune * 1.017, f1 * detune * 0.985, sec)[:n]
    tone = 0.55 * saw(ph) + 0.45 * square(ph2)
    noise = band_noise(sec, 1500, 6000)[:n]
    low = np.sin(sweep(180, 55, sec, 1.4)[:n]) * np.exp(-t_axis(sec)[:n] / 0.03)
    x = 0.65 * tone + 0.35 * noise * 1.4
    x = clip(x, 2.6) * 0.8 + 0.55 * sub * low
    return clip(x, 1.25) * env(n, 0.002, body, tail)


def layer(parts, sec):
    n = int(SR * sec)
    out = np.zeros(n)
    for x, at, g in parts:
        i = int(SR * at)
        m = min(len(x), n - i)
        if m > 0:
            out[i:i + m] += x[:m] * g
    return out


def blast(seed):
    r = np.random.default_rng(seed)
    sec = 0.62
    left, right = [], []
    for _ in range(6):
        x = zap(1350, 120, 0.13, 0.12, 1 + r.uniform(-0.05, 0.05), 0.6)
        at, pan = r.uniform(0, 0.015), r.uniform(-0.35, 0.35)
        left.append((x, at, 1 - max(0, pan)))
        right.append((x, at, 1 + min(0, pan)))
    t = t_axis(0.5)
    sub = np.sin(sweep(150, 34, 0.5, 1.6)) * np.exp(-t / 0.16)
    out = []
    for side in (left, right):
        x = layer(side, sec) / 2.6
        x += layer([(sub, 0, 1.0), (band_noise(0.4, 300, 3800) * np.exp(-t_axis(0.4) / 0.09), 0.01, 0.5)], sec)
        out.append(clip(x, 1.7) * env(len(x), 0.001, 0.2, 0.4))
    return np.stack(out, 1)


def scare(seed):
    r = np.random.default_rng(seed)
    sec = 1.05
    t = t_axis(sec)
    n = len(t)
    out = []
    for side in range(2):
        x = np.zeros(n)
        # A cluster of close, wobbling tones: nothing in it can resolve.
        for f in (311, 330, 466, 494, 932, 988, 1397, 1480, 2217, 2349):
            f *= 1 + r.uniform(-0.012, 0.012)
            wob = 1 + 0.02 * np.sin(2 * np.pi * r.uniform(5, 11) * t + r.uniform(0, 6))
            x += saw(2 * np.pi * np.cumsum(f * wob) / SR) * r.uniform(0.6, 1)
        x /= 6
        x += 0.7 * band_noise(sec, 1800, 7000)
        x += 1.1 * np.sin(sweep(120, 38, sec, 1.5)) * np.exp(-t / 0.35)
        e = np.exp(-np.maximum(0, t - 0.42) / 0.16)
        e[:int(SR * 0.004)] *= np.linspace(0, 1, int(SR * 0.004))
        out.append(clip(x, 1.6) * e)
    return np.stack(out, 1)


def hit():
    sec = 0.34
    t = t_axis(sec)
    x = np.sin(sweep(130, 42, sec, 1.7)) * np.exp(-t / 0.09) + 0.35 * band_noise(sec, 200, 2600) * np.exp(-t / 0.018)
    return clip(x, 1.7) * env(len(t), 0.001, 0.2, 0.13)


def lights():
    sec = 1.15
    t = t_axis(sec)
    clunk = np.sin(sweep(210, 58, sec, 2.4)) * np.exp(-t / 0.05) + 0.6 * band_noise(sec, 600, 4200) * np.exp(-t / 0.012)
    buzz = np.zeros(len(t))
    for h in (1, 2, 3, 5, 7):
        buzz += np.sin(2 * np.pi * 100 * h * t) / h
    # The tube fights it for a moment, then gives up.
    gate = ((t > 0.09) & (t < 0.16)) | ((t > 0.22) & (t < 0.26)) | ((t > 0.33) & (t < 0.52))
    buzz = clip(buzz, 1.8) * gate * np.exp(-np.maximum(0, t - 0.33) / 0.1) * 0.3
    whine = 0.16 * np.sin(sweep(900, 90, sec, 1.1)) * np.exp(-t / 0.4)
    return clip(clunk + buzz + whine, 1.1) * env(len(t), 0.001, 0.7, 0.4)


def hum():
    """Six seconds that loop without a seam (built in the frequency domain)."""
    n = SR * 6
    f = np.fft.rfftfreq(n, 1 / SR)
    mag = np.zeros(len(f))
    band = (f > 60) & (f < 7000)
    mag[band] = (f[band] / 60) ** -0.75
    ph = rng.uniform(0, 2 * np.pi, len(f))
    x = np.fft.irfft(mag * np.exp(1j * ph), n)
    x /= np.max(np.abs(x))
    t = np.arange(n) / SR
    for h, g in ((50, 0.5), (100, 0.28), (150, 0.1)):
        x += g * np.sin(2 * np.pi * h * t)
    return x / np.max(np.abs(x)) * 0.5


FILES = {
    "evil-laser": [zap(), zap(1300, 190, 0.05, 0.02), zap(980, 140, 0.07, 0.028), zap(1400, 210, 0.045, 0.016, 1.04)],
    "evil-blast": [blast(3), blast(8)],
    "evil-scare": [scare(5), scare(12)],
    "evil-hit": [hit()],
    "evil-lights": [lights()],
    "evil-hum": [hum()],
}


def lufs(path):
    err = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", path, "-af", "apad=pad_dur=0.5,ebur128",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    vals = [float(p.split("M:")[1].split()[0]) for p in err.splitlines() if "M:" in p and "TARGET" in p]
    return round(max(vals), 1) if vals else -20.0


def main():
    assets, build = sys.argv[1:3]
    data = json.load(open(build))
    for cat, takes in FILES.items():
        os.makedirs(os.path.join(assets, "sfx", cat), exist_ok=True)
        recs = []
        for i, x in enumerate(takes, 1):
            if cat != "evil-hum":
                x = x / (np.max(np.abs(x)) + 1e-9) * 0.89
            rel = "sfx/%s/%s-%d.ogg" % (cat, cat, i)
            path = os.path.join(assets, rel)
            ch = 1 if x.ndim == 1 else 2
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", str(ch), "-i", "-",
                            "-c:a", "libvorbis", "-q:a", "4", "-map_metadata", "-1", path],
                           input=x.astype(np.float32).tobytes(), check=True)
            recs.append({"file": rel, "durationMs": round(len(x) / SR * 1000), "lufs": lufs(path), "credits": [],
                         "notes": "", "synthesized": True})
        data[cat] = recs
    with open(build, "w") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()

"""Builds Evil Gotham's recorded sounds and his music from downloaded files.

Usage: python3 -I evil_audio.py <dl_root> <meta_dir> <assets_root> [category ...]

With categories (evil-laser evil-bam ..., or "music") only those are rendered
again; the manifest and the credits are always written for all of them.

The sounds are CC0 recordings from freesound.org, fetched with fs_get.py
(which checks the license of each one); the music is by Kevin MacLeod
(incompetech.com), CC BY 4.0. Downloads are only read as data. Each sound is
cut, faded and brought to the same loudness; the music is normalized to
-19 LUFS, quieter than the rest of the game's, and faded at both ends.

Writes public/assets/sfx/evil-*/ and public/assets/music/evil-*.ogg, and
updates manifest.json and the Evil Gotham part of CREDITS.md in place.
Needs numpy and ffmpeg with libvorbis.
"""
import json
import os
import re
import subprocess
import sys
from urllib.parse import quote

import numpy as np

SR = 44100
KM = "Kevin MacLeod (incompetech.com)"

# category: [(freesound id, start s, length s, fade in s, fade out s, ffmpeg filters)]
SOUNDS = {
    # Something is wrong: he comes, or it gets worse.
    "evil-sting": [("578358", 0.08, 2.2, 0.0, 0.7, ""), ("640854", 0.0, 2.05, 0.02, 0.6, ""), ("683665", 0.0, 4.2, 0.0, 2.0, ""), ("721432", 0.0, 2.2, 0.0, 0.8, "")],
    "evil-whisper": [("193812", 1.3, 3.4, 0.5, 0.9, "highpass=f=180"), ("193812", 5.1, 3.6, 0.6, 1.0, "highpass=f=180"), ("143902", 0.9, 4.2, 0.6, 1.2, "highpass=f=180"), ("377743", 2.0, 3.6, 0.5, 1.1, "highpass=f=250")],
    "evil-breath": [("273979", 3.1, 1.75, 0.02, 0.6, "highpass=f=120"), ("338344", 1.2, 4.4, 0.6, 1.2, "highpass=f=120"), ("221800", 0.0, 2.75, 0.1, 0.7, "")],
    "evil-creak": [("607912", 0.1, 3.1, 0.08, 0.5, "highpass=f=90"), ("802595", 0.7, 2.6, 0.05, 0.5, ""), ("590950", 0.0, 1.8, 0.05, 0.25, ""), ("607912", 5.35, 1.25, 0.08, 0.3, "highpass=f=90")],
    "evil-teeth": [("517676", 0.2, 1.95, 0.02, 0.1, ""), ("238258", 0.4, 1.5, 0.02, 0.35, "highpass=f=200")],
    "evil-crack": [("144159", 0.1, 0.62, 0.0, 0.15, ""), ("217656", 0.0, 0.53, 0.0, 0.06, "highpass=f=120")],
    "evil-glass": [("540146", 1.9, 2.8, 0.1, 0.4, "highpass=f=350")],
    "evil-riser": [("683667", 1.1, 2.9, 0.5, 0.02, "")],
}
# Several recordings on top of each other: ([(freesound id, start s, length s, at s, dB, speed, ffmpeg filters)],
# length s, fade out s, room dB). Each recording starts at its first loud sample, so all of it hits at once.
# WIRE is the steel cable the blaster in the film was made of, synthesized.
WIRE = "wire"


def blaster(speed, crack):
    """A crisp shot with the snap of a whip on top."""
    return [("466834", 0.0, 0.4, 0.0, 0, speed, "highpass=f=230,equalizer=f=2200:t=q:w=0.8:g=3"), ("397473", 0.0, 0.12, 0.0, crack, speed * 1.08, "highpass=f=1400")], 0.2, 0.12, None


def heavy(speed):
    """The same gun with more body: a recreated film blaster and the wire."""
    return [("440665", 0.0, 0.4, 0.0, -2, speed, "highpass=f=260"), (WIRE, 0.0, 0.3, 0.0, 1, speed, "")], 0.2, 0.12, None


def layer(sid, db, speed=1.0, filters="", start=0.0):
    return (sid, start, 2.6, 0.0, db, speed, filters)


# What the jumpscares are made of. Those with a start would otherwise begin before their own attack.
def shriek(db, speed=1.0): return layer("712416", db, speed, "highpass=f=200")
def scream(db, speed=1.0): return layer("699909", db, speed, "highpass=f=200")
def steel(db, speed=1.0): return layer("748869", db, speed, "highpass=f=250", 1.17)
def wail(db, speed=1.0): return layer("352508", db, speed, "highpass=f=250", 1.45)
def beast(db, speed=1.0): return layer("333832", db, speed, "highpass=f=70", 0.7)
def piano(db, speed=1.0): return layer("502551", db, speed)
def slam(db, speed=1.0): return layer("376204", db, speed)
def stab(db, speed=1.0): return layer("578382", db, speed, "", 0.19)
def thump(db, speed=1.0): return layer("414848", db, speed)
def boom(db, speed=1.0): return layer("530061", db, speed, "lowpass=f=900", 0.3)
def window(db, speed=1.0, filters=""): return layer("448004", db, speed, filters, 0.335)


def jump(voice, creature, growl, metal, hit, sub, sec, start=0.0):
    """The mouth: a real scream, something that snarls under it, sharp steel and a slam (levels in dB)."""
    return [voice, layer(creature, growl, 1.0, "highpass=f=70,lowpass=f=3500", start), steel(metal), boom(sub), slam(hit)], sec, 0.05, -13


def sting(sec, *layers):
    return list(layers), sec, 0.25, -12


MIXES = {
    # His eyes: short enough to come a dozen times a second.
    "evil-laser": [blaster(1.0, -10), blaster(1.05, -11), heavy(1.0), blaster(0.96, -10), heavy(1.05)],
    # The mouth: a roar out of a large chest.
    "evil-bam": [jump(layer("587354", 2, 1.0, "highpass=f=220"), "396797", 2, -5, -1, -1, 1.7), jump(layer("400183", -6, 0.9, "highpass=f=220"), "466830", 4, -8, -1, 1, 1.5, 1.72),
                 jump(shriek(-6, 0.9), "333832", 4, -7, -1, 1, 1.6)],
    # He lunges: this is where he screams.
    "evil-scare": [sting(1.7, shriek(-4), slam(1), steel(-4), boom(0)), sting(1.7, scream(2), steel(0), slam(-1), beast(-6)), sting(1.7, stab(0), scream(1, 0.86), steel(0), slam(0))],
    # The light is back, and he is right there: cold, and without a voice.
    "evil-behind": [sting(1.9, piano(1), wail(-2), slam(-4)), sting(1.9, slam(1), wail(-1, 0.62), boom(-3)), sting(1.9, piano(1, 0.62), steel(1, 0.72), wail(-7, 1.25), boom(-4))],
    # Both hands against the glass.
    "evil-pane": [sting(1.9, window(2), steel(-2), boom(-2)), sting(1.9, thump(0), window(2, 0.9), slam(-2)), sting(1.1, layer("592388", 1, 0.92), window(2, 1.1, "highpass=f=900"), slam(1), boom(-3))],
    # The ringing in the ears afterwards, dull and far away.
    "evil-ring": [([("450620", 0.0, 4.2, 0.0, 0, speed, "lowpass=f=5000")], 4.2, 3.6, -8) for speed in (0.8, 0.71, 0.89)],
}
# One beat, repeated with small differences and cut in the silence: it loops without a seam.
HEART = "249716"
# The loudest 300 ms of each category (dBFS, RMS).
LEVEL = {"evil-laser": -18, "evil-bam": -9, "evil-scare": -11, "evil-behind": -12, "evil-pane": -11, "evil-ring": -37, "evil-sting": -17, "evil-whisper": -22, "evil-breath": -20, "evil-creak": -20, "evil-teeth": -21, "evil-crack": -15, "evil-glass": -22, "evil-riser": -16, "evil-heart": -14}

# id, title, mood, start s, length s (None: to the end), what it is for
MUSIC = [
    ("evil-come-play", "Come Play with Me", "calm", 0, None),
    ("evil-unnatural", "Unnatural Situation", "tense", 0, None),
    ("evil-darkest-child", "Darkest Child", "intense", 0, 168),
    ("evil-house-of-leaves", "The House of Leaves", "epic", 0, None),
    ("evil-right-behind-you", "Right Behind You", "epic", 8, 150),
]
SLUG = {"evil-come-play": "come-play-with-me", "evil-unnatural": "unnatural-situation", "evil-darkest-child": "darkest-child", "evil-house-of-leaves": "house-of-leaves", "evil-right-behind-you": "right-behind-you"}


def read(path, start=0.0, length=None, filters=""):
    cut = ["-ss", str(start)] + (["-t", str(length)] if length else [])
    out = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, *cut, *(["-af", filters] if filters else []),
                          "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(out, np.float32).reshape(-1, 2).copy()


def fade(x, a, b):
    n, m = int(SR * a), int(SR * b)
    if n:
        x[:n] *= np.linspace(0, 1, n)[:, None] ** 1.5
    if m:
        x[-m:] *= np.linspace(1, 0, m)[:, None] ** 1.5
    return x


def loudest(x, sec=0.3):
    n = min(len(x), int(SR * sec))
    p = np.cumsum(np.concatenate([[0], (x ** 2).mean(1)]))
    return float(np.sqrt(np.max(p[n:] - p[:-n]) / n) + 1e-9)


def level(x, db):
    x = x * (10 ** (db / 20) / loudest(x))
    # Peaks bend instead of clipping.
    top = 0.89
    k = np.abs(x) > 0.6
    x[k] = np.sign(x[k]) * (0.6 + (top - 0.6) * np.tanh((np.abs(x[k]) - 0.6) / (top - 0.6)))
    return x


def write(x, path, q="4"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    mono = np.max(np.abs(x[:, 0] - x[:, 1])) < 1e-3
    data = x[:, :1] if mono else x
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", str(data.shape[1]), "-i", "-",
                    "-c:a", "libvorbis", "-q:a", q, "-map_metadata", "-1", path], input=data.astype(np.float32).tobytes(), check=True)


def sub_drop(sec=0.9):
    """A falling sine under the hit, felt more than heard."""
    t = np.arange(int(SR * sec)) / SR
    f = 95 * np.exp(-t / 0.16) + 34
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.32)
    return np.stack([x, x], 1).astype(np.float32)


def wire(sec, speed=1.0):
    """A steel cable hit with a hammer: the high notes run ahead of the low ones."""
    t = np.arange(int(SR * sec)) / SR
    x = np.zeros(len(t))
    for i, (at, gain) in enumerate([(0, 1.0), (0, 0.5), (0.021, 0.45), (0.043, 0.25)]):
        late = np.maximum(t - at, 0)
        f = speed * (380 + 10600 / (1 + late / 0.011) ** 2) * (1 + 0.006 * i)
        ph = 2 * np.pi * np.cumsum(f) / SR
        x += gain * (t >= at) * np.sin(ph + 0.6 * np.sin(ph / 2)) * np.exp(-late / 0.055)
    snap = np.random.default_rng(1).standard_normal(len(t)) * np.exp(-t / 0.004) * 0.5
    x += np.diff(snap, prepend=0)
    return np.stack([x, x], 1).astype(np.float32)


def onset(x):
    """Without whatever comes before the first loud sample."""
    a = np.abs(x).max(1)
    return x[max(0, int(np.argmax(a > 0.12 * a.max())) - 8):]


def room(x, tail=0.55):
    """A dark, short room around it (the noise of a room that dies away, folded into the sound)."""
    n = int(SR * tail)
    rng = np.random.default_rng(7)
    ir = rng.standard_normal((n, 2)) * np.exp(-np.arange(n) / SR / 0.16)[:, None]
    ir = np.stack([np.convolve(ir[:, c], np.ones(14) / 14, "same") for c in (0, 1)], 1)
    size = len(x) + n
    y = np.fft.irfft(np.fft.rfft(np.pad(x, ((0, n), (0, 0))), size, axis=0) * np.fft.rfft(ir, size, axis=0), size, axis=0)
    return y.astype(np.float32)


def limit(x, top=0.86):
    """Turns the peaks down instead of cutting them off: loud, but not broken."""
    hop = 64
    n = int(np.ceil(len(x) / hop))
    peak = np.array([np.abs(x[i * hop:(i + 1) * hop]).max() if i * hop < len(x) else 0 for i in range(n)])
    near = np.max([np.pad(peak, 3, mode="edge")[i:i + n] for i in range(7)], axis=0)
    gain = np.minimum(1, top / np.maximum(near, 1e-6))
    gain = np.convolve(np.pad(gain, 3, mode="edge"), np.ones(7) / 7, "valid")
    return x * np.interp(np.arange(len(x)), np.arange(n) * hop + hop / 2, gain)[:, None].astype(np.float32)


def mix(layers, sec, out, wet, source):
    x = np.zeros((int(SR * sec), 2), np.float32)
    for sid, start, length, at, db, speed, filters in layers:
        f = ",".join(([] if speed == 1 else ["aresample=%d,asetrate=%d,aresample=%d" % (SR, SR * speed, SR)]) + ([filters] if filters else []))
        y = wire(length, speed) if sid == WIRE else onset(read(source(sid), start, length + 0.6, f))
        # Every layer the same loudness first, then its own level.
        y = y / loudest(y) * 10 ** (db / 20) * 0.12
        i = int(SR * at)
        n = min(len(y), len(x) - i)
        x[i:i + n] += y[:n]
    if sec > 1 and len(layers) > 1:
        d = sub_drop()
        n = min(len(d), len(x))
        x[:n] += d[:n] * 0.3
    x = fade(x, 0, out)
    if wet is not None:
        r = room(x)
        r *= loudest(x) / loudest(r) * 10 ** (wet / 20)
        r[:len(x)] += x
        x = fade(r, 0, 0.3)
    return x


def heart(path):
    beat = fade(read(path, 0, 0.92), 0.0, 0.2)
    pause = np.zeros((int(SR * 0.42), 2), np.float32)
    return np.concatenate([p for g in (1, 0.9, 0.97, 0.86) for p in (beat * g, pause)])


def music(src, dst, start, length):
    cut = "atrim=start=%s%s,asetpts=PTS-STARTPTS," % (start, ":duration=%s" % length if length else "")
    pre = cut + "silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.2,afade=t=in:d=3.5,areverse,afade=t=in:d=%s," % (0.3 if start == 0 else 2.5)
    err = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", src, "-af", pre + "loudnorm=I=-19:TP=-2:LRA=14:print_format=json", "-f", "null", "-"],
                         capture_output=True, text=True, check=True).stderr
    m = json.loads(err[err.rindex("{"): err.rindex("}") + 1])
    ln = "loudnorm=I=-19:TP=-2:LRA=14:measured_I=%s:measured_TP=%s:measured_LRA=%s:measured_thresh=%s:offset=%s:linear=true" % (
        m["input_i"], m["input_tp"], m["input_lra"], m["input_thresh"], m["target_offset"])
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", src, "-map", "0:a", "-af", pre + ln, "-ar", str(SR), "-ac", "2",
                    "-c:a", "libvorbis", "-q:a", "3", "-map_metadata", "-1", dst], check=True)


def seconds(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True, check=True).stdout)


def main():
    dl, meta, assets = sys.argv[1:4]
    only = set(sys.argv[4:])
    path = os.path.join(assets, "manifest.json")
    manifest = json.load(open(path))
    info = lambda sid: json.load(open(os.path.join(meta, sid + ".json")))
    source = lambda sid: info(sid)["file"] if os.path.isabs(info(sid)["file"]) else os.path.join(dl, sid, os.path.basename(info(sid)["file"]))
    used = {}
    for cat, takes in {**SOUNDS, "evil-heart": [(HEART,)], **MIXES}.items():
        recs = []
        for i, take in enumerate(takes, 1):
            rel = "sfx/%s/%s-%d.ogg" % (cat, cat, i)
            path_out = os.path.join(assets, rel)
            ids = [layer[0] for layer in take[0] if layer[0] != WIRE] if cat in MIXES else [take[0]]
            for sid in ids:
                assert info(sid)["license"] == "CC0 1.0", sid
                used.setdefault(sid, []).append("%s-%d" % (cat, i))
            if not only or cat in only or not os.path.exists(path_out):
                if cat in MIXES:
                    x = mix(*take, source)
                elif cat == "evil-heart":
                    x = heart(source(HEART))
                else:
                    x = fade(read(source(take[0]), take[1], take[2], take[5]), take[3], take[4])
                write(limit(x * (10 ** (LEVEL[cat] / 20) / loudest(x))) if cat in MIXES else level(x, LEVEL[cat]), path_out)
            recs.append({"file": rel, "gain": 1.0, "durationMs": round(seconds(path_out) * 1000)})
        manifest["sfx"][cat] = recs
    manifest["music"] = [m for m in manifest["music"] if m.get("world") != "evil"]
    tracks = []
    for mid, title, mood, start, length in MUSIC:
        rel = "music/%s.ogg" % mid
        dst = os.path.join(assets, rel)
        if not only or "music" in only or not os.path.exists(dst):
            music(os.path.join(dl, "music-" + SLUG[mid], "track.mp3"), dst, start, length)
        dur = seconds(dst)
        url = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/" + quote(title + ".mp3")
        tracks.append({"id": mid, "file": rel, "title": title, "artist": KM, "license": "CC BY 4.0", "source": url,
                       "mood": mood, "durationSec": round(dur, 1), "loop": True, "world": "evil"})
    manifest["music"] += tracks
    manifest["credits"] = [c for c in manifest["credits"] if "evil-" not in c["what"]]
    for sid, files in used.items():
        manifest["credits"].append({"what": 'SFX "%s" (freesound #%s) -> %s' % (info(sid)["title"], sid, ", ".join(files)),
                                    "author": info(sid)["author"], "license": "CC0 1.0", "source": info(sid)["source"]})
    for m in tracks:
        manifest["credits"].append({"what": 'Music "%s" (%s)' % (m["title"], m["file"]), "author": KM, "license": m["license"], "source": m["source"]})
    with open(path, "w") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write("\n")

    lines = ["## Evil Gotham mode", "",
             "The portraits and scenes in `evil/` are original AI-generated cartoon artwork for ChessProMax, a parody of an internet meme; some of them are composed from the others by `scripts/assets/evil_images.py`.", "",
             "`evil-blast`, `evil-hit`, `evil-lights` and `evil-hum` are synthesized by `scripts/assets/evil_sfx.py`. The other sounds are recordings from freesound.org, all CC0 1.0 (credit is given as a courtesy), cut, faded, filtered, leveled and in part layered by `scripts/assets/evil_audio.py` (which also adds the steel wire in some of the laser shots):", ""]
    for sid, files in sorted(used.items(), key=lambda kv: info(kv[0])["author"].lower()):
        m = info(sid)
        lines.append('- "%s" (freesound #%s) by **%s** ([link](%s)): %s' % (m["title"], sid, m["author"], m["source"], ", ".join("`%s`" % f for f in files)))
    lines += ["", "His music, loudness-normalized (EBU R128, -19 LUFS), faded at both ends and re-encoded as Ogg Vorbis (\"Darkest Child\" and \"Right Behind You\" are shortened):", ""]
    for m in tracks:
        lines += ['- "%s" %s (%s)  ' % (m["title"], KM, m["file"]), "  Licensed under Creative Commons: By Attribution 4.0 License  ",
                  "  http://creativecommons.org/licenses/by/4.0/ - source: %s" % m["source"]]
    cp = os.path.join(assets, "CREDITS.md")
    text = open(cp).read()
    text = re.sub(r"## Evil Gotham mode\n.*?(?=\n## |\Z)", lambda _: "\n".join(lines) + "\n", text, flags=re.S)
    open(cp, "w").write(text)


if __name__ == "__main__":
    main()

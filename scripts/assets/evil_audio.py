"""Builds Evil Gotham's recorded sounds and his music from downloaded files.

Usage: python3 -I evil_audio.py <dl_root> <meta_dir> <assets_root>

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
    # The jump itself.
    "evil-scare": [("753746", 0.0, 2.0, 0.0, 0.8, ""), ("578382", 0.12, 2.2, 0.0, 1.2, ""), ("814050", 0.0, 2.6, 0.0, 1.4, "")],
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
# One beat, repeated with small differences and cut in the silence: it loops without a seam.
HEART = "249716"
# The loudest 300 ms of each category (dBFS, RMS).
LEVEL = {"evil-scare": -11, "evil-sting": -17, "evil-whisper": -22, "evil-breath": -20, "evil-creak": -20, "evil-teeth": -21, "evil-crack": -15, "evil-glass": -22, "evil-riser": -16, "evil-heart": -14}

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
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", dst], capture_output=True, text=True, check=True).stdout)


def main():
    dl, meta, assets = sys.argv[1:4]
    path = os.path.join(assets, "manifest.json")
    manifest = json.load(open(path))
    info = lambda sid: json.load(open(os.path.join(meta, sid + ".json")))
    source = lambda sid: info(sid)["file"] if os.path.isabs(info(sid)["file"]) else os.path.join(dl, sid, os.path.basename(info(sid)["file"]))
    used = {}
    for cat, takes in {**SOUNDS, "evil-heart": None}.items():
        recs = []
        for i, take in enumerate(takes or [(HEART,)], 1):
            sid = take[0]
            assert info(sid)["license"] == "CC0 1.0", sid
            x = heart(source(sid)) if takes is None else fade(read(source(sid), take[1], take[2], take[5]), take[3], take[4])
            rel = "sfx/%s/%s-%d.ogg" % (cat, cat, i)
            write(level(x, LEVEL[cat]), os.path.join(assets, rel))
            used.setdefault(sid, []).append("%s-%d" % (cat, i))
            recs.append({"file": rel, "gain": 1.0, "durationMs": round(len(x) / SR * 1000)})
        manifest["sfx"][cat] = recs
    manifest["music"] = [m for m in manifest["music"] if m.get("world") != "evil"]
    tracks = []
    for mid, title, mood, start, length in MUSIC:
        rel = "music/%s.ogg" % mid
        dur = music(os.path.join(dl, "music-" + SLUG[mid], "track.mp3"), os.path.join(assets, rel), start, length)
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
             "`evil-laser`, `evil-blast`, `evil-hit`, `evil-lights` and `evil-hum` are synthesized by `scripts/assets/evil_sfx.py`. The other sounds are recordings from freesound.org, all CC0 1.0 (credit is given as a courtesy), cut, faded, filtered and leveled by `scripts/assets/evil_audio.py`:", ""]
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

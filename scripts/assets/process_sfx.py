"""Build public/assets/sfx/** from downloaded sources according to recipe_sfx.py.

Usage: python3 -I process_sfx.py <dl_root> <meta_dir> <assets_root> <build_json>

For every recipe entry this:
  1. decodes the source (optionally a time window and extra ffmpeg filters, or a
     mix of several sources with delays) to 44.1 kHz float PCM,
  2. trims leading/trailing silence relative to the peak (keeping natural tails),
  3. optionally caps the length, applies short fades to avoid clicks,
  4. peak-normalizes to -1 dBFS and encodes Ogg Vorbis (q4),
  5. records source/attribution info and measured loudness in <build_json>.
Downloaded files are only read as data; nothing from a download dir is executed.
"""
import glob
import json
import math
import os
import re
import shutil
import subprocess
import sys
from array import array

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from recipe_sfx import SFX, STEREO_CATS, KENNEY_PACKS  # noqa: E402

SR = 44100
TARGET_PEAK_DB = -1.0


def resolve(src, dl_root, meta_dir):
    """Return (path, credit dict) for a recipe source reference."""
    kind, ref = src.split(":", 1)
    if kind == "fs":
        path = glob.glob(os.path.join(dl_root, "fs", ref, "audio.*"))[0]
        m = json.load(open(os.path.join(meta_dir, ref + ".json")))
        return path, {"what": '"%s" (freesound #%s)' % (m["title"], ref), "author": m["author"],
                      "license": "CC0 1.0", "source": m["source"]}
    if kind == "kenney":
        pack, name = ref.split("/", 1)
        hits = [p for p in glob.glob(os.path.join(dl_root, "kenney-" + pack, "x", "**", name), recursive=True)]
        if len(hits) != 1:
            raise SystemExit("kenney file not unique/found: %s -> %s" % (ref, hits))
        return hits[0], {"what": "%s / %s" % (KENNEY_PACKS[pack], name), "author": "Kenney (kenney.nl)",
                         "license": "CC0 1.0", "source": "https://kenney.nl/assets/" + pack}
    raise SystemExit("unknown source kind " + src)


def run(cmd, data=None):
    return subprocess.run(cmd, input=data, check=True, capture_output=True).stdout


def trim_filter(e):
    """Sample-accurate window via atrim (input -ss seeking drifted by 15-40 ms)."""
    if "ss" not in e and "t" not in e:
        return ""
    f = "atrim=start=%.5f" % e.get("ss", 0)
    if "t" in e:
        f += ":duration=%.5f" % e["t"]
    return f + ",asetpts=PTS-STARTPTS,"


def decode_entry(e, ch, dl_root, meta_dir):
    credits = []
    if "mix" in e:
        cmd = ["ffmpeg", "-v", "error", "-nostdin"]
        parts = []
        for i, p in enumerate(e["mix"]):
            path, cr = resolve(p["src"], dl_root, meta_dir)
            credits.append(cr)
            cmd += ["-i", path]
            d = int(p.get("delay", 0))
            f = "[%d:a]%saresample=%d,aformat=sample_fmts=fltp:channel_layouts=%s" % (
                i, trim_filter(p), SR, "stereo" if ch == 2 else "mono")
            if p.get("af"):
                f += "," + p["af"]
            f += ",volume=%sdB,adelay=%d:all=1[m%d]" % (p.get("gain", 0), d, i)
            parts.append(f)
        fc = ";".join(parts) + ";" + "".join("[m%d]" % i for i in range(len(e["mix"]))) + \
            "amix=inputs=%d:normalize=0:duration=longest[out]" % len(e["mix"])
        cmd += ["-filter_complex", fc, "-map", "[out]", "-ac", str(ch), "-ar", str(SR), "-f", "f32le", "-"]
    else:
        path, cr = resolve(e["src"], dl_root, meta_dir)
        credits.append(cr)
        cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", path]
        af = trim_filter(e) + (e.get("af") or "")
        if af:
            cmd += ["-af", af.rstrip(",")]
        cmd += ["-ac", str(ch), "-ar", str(SR), "-f", "f32le", "-"]
    raw = run(cmd)
    a = array("f")
    a.frombytes(raw[: len(raw) // 4 * 4])
    return a, credits


def tape_stop(x, ch, seconds, curve=1.6):
    """Simulate a tape stop: playback rate falls from 1 to 0 over `seconds`."""
    n = len(x) // ch
    out = array("f")
    pos = 0.0
    total = int(seconds * SR)
    for i in range(total):
        rate = (1.0 - i / total) ** curve
        if rate < 0.01:
            break
        j = int(pos)
        if j + 1 >= n:
            break
        fr = pos - j
        for c in range(ch):
            out.append(x[j * ch + c] * (1 - fr) + x[(j + 1) * ch + c] * fr)
        pos += rate
    return out


def process(e, cat, ch, dl_root, meta_dir):
    x, credits = decode_entry(e, ch, dl_root, meta_dir)
    if e.get("tapestop"):
        x = tape_stop(x, ch, e["tapestop"])
    n = len(x) // ch
    env = [max(abs(x[i * ch + c]) for c in range(ch)) for i in range(n)]
    peak = max(env)
    if peak <= 0:
        raise SystemExit("silent source for %s" % cat)
    if e.get("notrim"):
        s, t = 0, n
    else:
        head = peak * 10 ** (e.get("head_db", -40) / 20)
        tail = peak * 10 ** (e.get("tail_db", -60) / 20)
        first = next(i for i in range(n) if env[i] >= head)
        last = next(i for i in range(n - 1, -1, -1) if env[i] >= tail)
        s = max(0, first - int(0.003 * SR))
        t = min(n, last + int(0.02 * SR))
    capped = False
    if e.get("maxlen") and (t - s) > e["maxlen"] * SR:
        t = s + int(e["maxlen"] * SR)
        capped = True
    y = x[s * ch:t * ch]
    m = len(y) // ch
    fi = int(SR * e.get("fadein", 0.002 if s > 0 or e.get("fadein") else 0.001))
    if capped:
        fo = int(SR * e.get("fadeout", min(0.8, 0.3 * m / SR)))
    else:
        fo = int(SR * e.get("fadeout", min(0.03, 0.15 * m / SR)))
    fi = min(fi, m // 2)
    fo = min(fo, m // 2)
    for i in range(fi):
        g = i / max(1, fi)
        for c in range(ch):
            y[i * ch + c] *= g
    for i in range(fo):
        g = 0.5 * (1 + math.cos(math.pi * (i + 1) / fo))  # cosine fade to 0
        k = m - fo + i
        for c in range(ch):
            y[k * ch + c] *= g
    pk = max(abs(v) for v in y)
    gain = 10 ** (TARGET_PEAK_DB / 20) / pk
    for i in range(len(y)):
        y[i] *= gain
    return y, credits, capped


def loudness(path):
    """Max momentary (400 ms) loudness in LUFS, a decent proxy for one-shots."""
    err = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", path, "-af", "apad=pad_dur=0.5,ebur128",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    vals = [float(v) for v in re.findall(r"M:\s*(-?[0-9.]+)", err)]
    return max(vals) if vals else -70.0


def duration_ms(path):
    out = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path])
    return int(round(float(out.decode().strip()) * 1000))


def main():
    dl_root, meta_dir, assets, build_json = sys.argv[1:5]
    only = set(sys.argv[5:])
    sfx_root = os.path.join(assets, "sfx")
    build = json.load(open(build_json)) if (only and os.path.exists(build_json)) else {}
    for cat, entries in SFX.items():
        if only and cat not in only:
            continue
        d = os.path.join(sfx_root, cat)
        if os.path.isdir(d):
            shutil.rmtree(d)
        os.makedirs(d)
        recs = []
        for i, e in enumerate(entries, 1):
            stereo = e.get("stereo", cat in STEREO_CATS)
            ch = 2 if stereo else 1
            y, credits, capped = process(e, cat, ch, dl_root, meta_dir)
            rel = "sfx/%s/%s-%d.ogg" % (cat, cat, i)
            out = os.path.join(assets, rel)
            run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", str(ch), "-i", "-",
                 "-c:a", "libvorbis", "-q:a", str(e.get("q", 4)), "-map_metadata", "-1", out], y.tobytes())
            notes = []
            if "mix" in e:
                notes.append("layered/composited from %d sources" % len(e["mix"]))
            if e.get("tapestop"):
                notes.append("tape-stop effect applied")
            if e.get("af"):
                notes.append("processed (%s)" % e["af"])
            if capped:
                notes.append("shortened with fade-out")
            if e.get("note"):
                notes.append(e["note"])
            recs.append({"file": rel, "durationMs": duration_ms(out), "lufs": loudness(out),
                         "credits": credits, "notes": "; ".join(notes), "synthesized": bool(e.get("synth"))})
            print("%-28s %5d ms  %6.1f LUFS  %s" % (rel, recs[-1]["durationMs"], recs[-1]["lufs"],
                                                    ", ".join(c["what"][:40] for c in credits)))
        build[cat] = recs
    json.dump(build, open(build_json, "w"), indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()

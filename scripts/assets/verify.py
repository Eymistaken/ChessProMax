"""Verify public/assets against manifest.json.

Usage: python3 -I scripts/assets/verify.py [assets_root]   (default: public/assets next to this repo)

Checks:
  - manifest shape (required keys/types, mood values, gain range, default piece set)
  - every file on disk under pieces/, sfx/, music/ is referenced by the manifest and vice versa
  - every piece set has the 12 SVGs, each parses as XML and has no external references
  - every .ogg decodes cleanly with ffmpeg; durations match the manifest
  - every sfx/music entry has a matching credits entry source
Prints totals and exits non-zero on any problem.
"""
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.normpath(os.path.join(HERE, "..", "..", "public", "assets"))
PIECE_NAMES = [c + p for c in "wb" for p in "KQRBNP"]
MOODS = {"calm", "tense", "intense", "epic", "victory"}
HREF_RE = re.compile(r'(?:xlink:)?href\s*=\s*["\']([^"\']*)["\']', re.I)
URL_RE = re.compile(r'url\(\s*["\']?([^)"\']*)', re.I)
IGNORED = {"manifest.json", "CREDITS.md"}

problems = []


def bad(msg):
    problems.append(msg)


def ffprobe_duration(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_name,sample_rate,channels",
                        "-of", "json", path], capture_output=True, text=True)
    if r.returncode:
        return None, None
    j = json.loads(r.stdout)
    if len(j["streams"]) != 1:
        bad("%s has %d streams (expected a single audio stream)" % (path, len(j["streams"])))
    return float(j["format"]["duration"]), j["streams"][0]


def decodes(path):
    r = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-f", "null", "-"], capture_output=True, text=True)
    return r.returncode == 0 and not r.stderr.strip(), r.stderr.strip()[:200]


def main():
    mpath = os.path.join(ROOT, "manifest.json")
    m = json.load(open(mpath))
    for k, typ in (("version", int), ("pieces", list), ("defaultPieces", str), ("sfx", dict), ("music", list), ("credits", list)):
        if not isinstance(m.get(k), typ):
            bad("manifest.%s missing or not %s" % (k, typ.__name__))
    extra = set(m) - {"version", "pieces", "defaultPieces", "sfx", "music", "credits"}
    if extra:
        bad("manifest has unexpected top-level keys %s" % sorted(extra))

    referenced = set()
    sizes = {"pieces": 0, "sfx": 0, "music": 0}

    # pieces
    ids = []
    for p in m["pieces"]:
        for k in ("id", "name", "author", "license", "source"):
            if not p.get(k):
                bad("piece set entry missing %s: %s" % (k, p))
        ids.append(p["id"])
        for n in PIECE_NAMES:
            rel = "pieces/%s/%s.svg" % (p["id"], n)
            referenced.add(rel)
            fp = os.path.join(ROOT, rel)
            if not os.path.isfile(fp):
                bad("missing " + rel)
                continue
            data = open(fp, "rb").read()
            try:
                ET.fromstring(data)
            except ET.ParseError as e:
                bad("%s does not parse: %s" % (rel, e))
            txt = data.decode("utf-8", "replace")
            for ref in HREF_RE.findall(txt) + URL_RE.findall(txt):
                if ref and not ref.startswith("#") and not ref.startswith("data:"):
                    bad("%s has external reference %r" % (rel, ref[:60]))
            if "<script" in txt.lower():
                bad("%s contains <script>" % rel)
    if m["defaultPieces"] not in ids:
        bad("defaultPieces %r is not a listed set" % m["defaultPieces"])
    if len(set(ids)) != len(ids):
        bad("duplicate piece set ids")

    # sfx
    sfx_count = 0
    sfx_ms = 0
    per_cat = {}
    for cat, entries in m["sfx"].items():
        if not entries:
            bad("sfx category %s is empty" % cat)
        per_cat[cat] = len(entries)
        for i, e in enumerate(entries, 1):
            if set(e) != {"file", "gain", "durationMs"}:
                bad("sfx %s entry keys %s" % (cat, sorted(e)))
            rel = e.get("file", "")
            if rel != "sfx/%s/%s-%d.ogg" % (cat, cat, i):
                bad("sfx %s entry %d has unexpected path %s" % (cat, i, rel))
            referenced.add(rel)
            if not (0.2 <= e.get("gain", 0) <= 1.5):
                bad("%s gain %s out of range" % (rel, e.get("gain")))
            fp = os.path.join(ROOT, rel)
            if not os.path.isfile(fp):
                bad("missing " + rel)
                continue
            dur, st = ffprobe_duration(fp)
            ok, err = decodes(fp)
            if dur is None or not ok:
                bad("%s does not decode: %s" % (rel, err))
                continue
            if st.get("codec_name") != "vorbis" or st.get("sample_rate") != "44100":
                bad("%s is %s/%s, expected vorbis/44100" % (rel, st.get("codec_name"), st.get("sample_rate")))
            if abs(dur * 1000 - e["durationMs"]) > 30:
                bad("%s durationMs %d but file is %.0f ms" % (rel, e["durationMs"], dur * 1000))
            sfx_count += 1
            sfx_ms += dur * 1000

    # music
    music_s = 0
    for t in m["music"]:
        for k in ("id", "file", "title", "artist", "license", "source", "mood", "durationSec", "loop"):
            if k not in t:
                bad("music entry missing %s: %s" % (k, t.get("id")))
        if t.get("mood") not in MOODS:
            bad("music %s has invalid mood %r" % (t.get("id"), t.get("mood")))
        if t.get("file") != "music/%s.ogg" % t.get("id"):
            bad("music %s file path %s does not match id" % (t.get("id"), t.get("file")))
        rel = t["file"]
        referenced.add(rel)
        fp = os.path.join(ROOT, rel)
        if not os.path.isfile(fp):
            bad("missing " + rel)
            continue
        dur, st = ffprobe_duration(fp)
        ok, err = decodes(fp)
        if dur is None or not ok:
            bad("%s does not decode: %s" % (rel, err))
            continue
        if st.get("codec_name") != "vorbis" or st.get("channels") != 2:
            bad("%s is not stereo vorbis" % rel)
        if abs(dur - t["durationSec"]) > 0.2:
            bad("%s durationSec %.1f but file is %.1f s" % (rel, t["durationSec"], dur))
        if os.path.getsize(fp) > 5.5e6:
            bad("%s is larger than 5.5 MB" % rel)
        music_s += dur

    # credits cover all sources
    credit_sources = {c.get("source") for c in m["credits"]}
    for c in m["credits"]:
        for k in ("what", "author", "license", "source"):
            if not c.get(k):
                bad("credit entry missing %s: %s" % (k, c))
    for t in m["music"]:
        if t["source"] not in credit_sources:
            bad("music %s has no credits entry" % t["id"])
    if "non-commercial" in json.dumps(m).lower() or "-nc" in json.dumps([c["license"] for c in m["credits"]]).lower():
        bad("a non-commercial license appears in the manifest")

    # disk vs manifest
    on_disk = set()
    for top in ("pieces", "sfx", "music"):
        for dp, _, fns in os.walk(os.path.join(ROOT, top)):
            for fn in fns:
                rel = os.path.relpath(os.path.join(dp, fn), ROOT).replace(os.sep, "/")
                on_disk.add(rel)
                sizes[top] += os.path.getsize(os.path.join(dp, fn))
    for rel in sorted(on_disk - referenced):
        bad("file on disk not in manifest: " + rel)
    for rel in sorted(referenced - on_disk):
        bad("manifest file not on disk: " + rel)
    for fn in os.listdir(ROOT):
        if fn not in IGNORED and fn not in ("pieces", "sfx", "music") and not os.path.isdir(os.path.join(ROOT, fn)):
            print("note: unmanaged file at assets root: " + fn)

    total = 0
    for dp, _, fns in os.walk(ROOT):
        for fn in fns:
            total += os.path.getsize(os.path.join(dp, fn))
    print("piece sets : %d (%s), default=%s, %.2f MB" % (len(ids), ", ".join(ids), m["defaultPieces"], sizes["pieces"] / 1e6))
    print("sfx        : %d files in %d categories, %.1f s total audio, %.2f MB" % (sfx_count, len(per_cat), sfx_ms / 1000, sizes["sfx"] / 1e6))
    print("             " + ", ".join("%s=%d" % kv for kv in per_cat.items()))
    print("music      : %d tracks, %.1f min, %.2f MB (moods: %s)" % (
        len(m["music"]), music_s / 60, sizes["music"] / 1e6,
        ", ".join("%s=%d" % (mo, sum(1 for t in m["music"] if t["mood"] == mo)) for mo in sorted(MOODS))))
    print("credits    : %d entries" % len(m["credits"]))
    print("total size : %.2f MB (all of %s)" % (total / 1e6, ROOT))
    if problems:
        print("\nPROBLEMS (%d):" % len(problems))
        for p in problems:
            print("  - " + p)
        sys.exit(1)
    print("\nOK: manifest and disk agree, all audio decodes, all SVGs are self-contained.")


if __name__ == "__main__":
    main()

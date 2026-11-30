"""Build public/assets/music/*.ogg from downloaded tracks (see TRACKS below).

Usage: python3 -I process_music.py <dl_root> <assets_root> <build_json>

Each track is trimmed of leading/trailing digital silence, loudness-normalized
with a two-pass EBU R128 loudnorm (I=-16 LUFS, TP=-1.5 dBTP) and encoded as
44.1 kHz stereo Ogg Vorbis (q5). Downloads are only read as data.
"""
import json
import os
import re
import subprocess
import sys

KM = "Kevin MacLeod (incompetech.com)"
KM_LICENSE = "CC BY 4.0"

# slug, title, mood, bpm (from the incompetech catalog, folded into 60-180), loop
TRACKS = [
    ("ossuary-beginning", "Ossuary 1 - A Beginning", "calm", 54, True),
    ("sunset-glengorm", "Sunset at Glengorm", "calm", 70, True),
    ("constance", "Constance", "tense", 83, True),
    ("impending-boom", "Impending Boom", "tense", 60, True),
    ("hitman", "Hitman", "intense", 76, True),
    ("lewis-and-dekalb", "Lewis and Dekalb", "intense", 72, True),
    ("mta", "MTA", "intense", 95, True),
    ("five-armies", "Five Armies", "epic", 119, True),
    ("undaunted", "Undaunted", "epic", 95, True),
    ("heroic-age", "Heroic Age", "victory", 129, False),
]


def source_url(title):
    from urllib.parse import quote
    return "https://incompetech.com/music/royalty-free/mp3-royaltyfree/" + quote(title + ".mp3")


def loudnorm_pass1(src, pre):
    err = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-i", src, "-af", pre + "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
         "-f", "null", "-"], capture_output=True, text=True, check=True).stderr
    return json.loads(err[err.rindex("{"): err.rindex("}") + 1])


def main():
    dl_root, assets, build_json = sys.argv[1:4]
    out_dir = os.path.join(assets, "music")
    os.makedirs(out_dir, exist_ok=True)
    recs = []
    # Trim digital silence at both ends (reverse trick for the tail).
    pre = ("silenceremove=start_periods=1:start_threshold=-70dB:start_silence=0.05,"
           "areverse,silenceremove=start_periods=1:start_threshold=-70dB:start_silence=0.3,areverse,")
    for slug, title, mood, bpm, loop in TRACKS:
        src = os.path.join(dl_root, "music-" + slug, "track.mp3")
        m = loudnorm_pass1(src, pre)
        ln = ("loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=%s:measured_TP=%s:measured_LRA=%s:"
              "measured_thresh=%s:offset=%s:linear=true" % (
                  m["input_i"], m["input_tp"], m["input_lra"], m["input_thresh"], m["target_offset"]))
        rel = "music/%s.ogg" % slug
        out = os.path.join(assets, rel)
        # -map 0:a drops embedded cover art (some source MP3s carry an MJPEG picture).
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", src, "-map", "0:a:0", "-af", pre + ln, "-ar", "44100", "-ac", "2",
                        "-c:a", "libvorbis", "-q:a", "5", "-map_metadata", "-1",
                        "-metadata", "title=" + title, "-metadata", "artist=Kevin MacLeod", out], check=True)
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out],
                                   capture_output=True, text=True, check=True).stdout)
        err = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", out, "-af", "ebur128", "-f", "null", "-"],
                             capture_output=True, text=True).stderr
        integ = re.findall(r"I:\s*(-?[0-9.]+) LUFS", err)
        recs.append({
            "id": slug, "file": rel, "title": title, "artist": KM, "license": KM_LICENSE,
            "source": source_url(title), "mood": mood, "bpm": bpm, "durationSec": round(dur, 1), "loop": loop,
        })
        print("%-34s %-8s %6.1fs %5.2f MB  I=%s LUFS (linear=%s)" % (
            rel, mood, dur, os.path.getsize(out) / 1e6, integ[-1] if integ else "?", m.get("normalization_type")))
    json.dump(recs, open(build_json, "w"), indent=1)


if __name__ == "__main__":
    main()

"""Render a contact sheet (spectrogram + waveform per sound) to eyeball candidates.

Usage: python3 -I sheet.py out.png "label=path[@start+dur]" ...
"""
import os
import subprocess
import sys
import tempfile

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
W, HS, HW = 300, 90, 36
COLS = 4


def cell(label, spec, tmp, idx):
    path = spec
    ss = dur = None
    if "@" in spec:
        path, rng = spec.rsplit("@", 1)
        ss, dur = rng.split("+")
    out = os.path.join(tmp, "c%03d.png" % idx)
    inp = []
    if ss:
        inp += ["-ss", ss, "-t", dur]
    inp += ["-i", path]
    font = ("fontfile=%s:" % FONT) if os.path.exists(FONT) else ""
    label = label.replace(":", " ").replace("'", "")
    fc = (
        "[0:a]aformat=channel_layouts=mono,asplit[a1][a2];"
        "[a1]showspectrumpic=s=%dx%d:legend=0:fscale=log:color=intensity:gain=0.6[s];"
        "[a2]showwavespic=s=%dx%d:colors=white:scale=sqrt[w];"
        "[s][w]vstack,drawtext=%stext='%s':fontcolor=yellow:fontsize=13:x=3:y=2:box=1:boxcolor=black@0.6[v]"
        % (W, HS, W, HW, font, label)
    )
    subprocess.run(["ffmpeg", "-v", "error", "-y"] + inp + ["-filter_complex", fc, "-map", "[v]", "-frames:v", "1", out], check=True)
    return out


def main():
    out = sys.argv[1]
    items = sys.argv[2:]
    with tempfile.TemporaryDirectory() as tmp:
        cells = []
        for i, it in enumerate(items):
            label, spec = it.split("=", 1)
            cells.append(cell(label, spec, tmp, i))
        while len(cells) % COLS:
            blank = os.path.join(tmp, "blank%d.png" % len(cells))
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=%dx%d" % (W, HS + HW), "-frames:v", "1", blank], check=True)
            cells.append(blank)
        h = HS + HW
        layout = "|".join("%d_%d" % ((i % COLS) * (W + 4), (i // COLS) * (h + 4)) for i in range(len(cells)))
        args = []
        for c in cells:
            args += ["-i", c]
        fc = "".join("[%d:v]" % i for i in range(len(cells))) + "xstack=inputs=%d:layout=%s:fill=gray[v]" % (len(cells), layout)
        subprocess.run(["ffmpeg", "-v", "error", "-y"] + args + ["-filter_complex", fc, "-map", "[v]", "-frames:v", "1", out], check=True)


if __name__ == "__main__":
    main()

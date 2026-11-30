"""Small pure-Python audio analysis helpers (ffmpeg does the decoding).

CLI:
  python3 -I audio_tools.py analyze <file> [<file> ...]
  python3 -I audio_tools.py segments <file> [thr_db_rel_peak=-35] [min_gap_ms=60]
"""
import math
import subprocess
import sys
from array import array

SR = 44100


def decode(path, sr=SR, start=None, dur=None):
    # Trim with atrim after a full decode: input seeking (-ss) on Ogg/MP3 sources
    # was observed to be off by 15-40 ms depending on the seek point.
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", path]
    if start is not None or dur is not None:
        trim = "atrim=start=%.5f" % (start or 0)
        if dur is not None:
            trim += ":duration=%.5f" % dur
        cmd += ["-af", trim + ",asetpts=PTS-STARTPTS"]
    cmd += ["-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    a = array("f")
    a.frombytes(raw[: len(raw) // 4 * 4])
    return a


def db(x):
    return 20 * math.log10(x) if x > 1e-9 else -180.0


def frame_rms(x, sr=SR, hop_ms=5):
    hop = max(1, int(sr * hop_ms / 1000))
    out = []
    for i in range(0, len(x), hop):
        seg = x[i:i + hop]
        s = 0.0
        for v in seg:
            s += v * v
        out.append(math.sqrt(s / max(1, len(seg))))
    return out


def analyze(path):
    x = decode(path)
    n = len(x)
    if n == 0:
        return None
    peak = max(abs(v) for v in x)
    rms = frame_rms(x, hop_ms=5)
    tot = math.sqrt(sum(r * r for r in rms) / len(rms))
    # loudest 100 ms window (20 frames)
    best = 0.0
    acc = 0.0
    sq = [r * r for r in rms]
    for i, v in enumerate(sq):
        acc += v
        if i >= 20:
            acc -= sq[i - 20]
        best = max(best, acc / min(i + 1, 20))
    loud100 = math.sqrt(best)
    # zero crossing rate -> brightness proxy (Hz)
    zc = sum(1 for i in range(1, n) if (x[i - 1] < 0) != (x[i] < 0))
    zcr_hz = zc * SR / (2.0 * n)
    # crude low-band energy ratio using a 1-pole low-pass at ~150 Hz
    a = math.exp(-2 * math.pi * 150 / SR)
    y = 0.0
    lo = 0.0
    hi = 0.0
    for v in x:
        y = (1 - a) * v + a * y
        lo += y * y
        hi += v * v
    low_ratio = lo / hi if hi else 0
    pk_frame = max(range(len(rms)), key=lambda i: rms[i])
    thr = max(rms) * 10 ** (-40 / 20)
    last = max(i for i, r in enumerate(rms) if r >= thr)
    first = min(i for i, r in enumerate(rms) if r >= thr)
    return {
        "dur": n / SR, "peak_db": db(peak), "rms_db": db(tot), "loud100_db": db(loud100),
        "zcr_hz": zcr_hz, "low_ratio": low_ratio, "attack_ms": (pk_frame - first) * 5,
        "active_s": (last - first + 1) * 0.005, "lead_ms": first * 5,
    }


def segments(path, thr_rel=-35.0, min_gap_ms=60, hop_ms=5):
    x = decode(path)
    rms = frame_rms(x, hop_ms=hop_ms)
    pk = max(rms)
    on = pk * 10 ** (thr_rel / 20)
    off = pk * 10 ** ((thr_rel - 12) / 20)
    segs = []
    i = 0
    n = len(rms)
    gap = max(1, min_gap_ms // hop_ms)
    while i < n:
        if rms[i] >= on:
            s = i
            j = i
            quiet = 0
            while j < n:
                if rms[j] < off:
                    quiet += 1
                    if quiet >= gap:
                        break
                else:
                    quiet = 0
                j += 1
            e = j - quiet
            seg_pk = max(rms[s:e + 1])
            segs.append((s * hop_ms / 1000, (e + 1) * hop_ms / 1000, db(seg_pk / pk)))
            i = j + 1
        else:
            i += 1
    return segs


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "analyze":
        for p in sys.argv[2:]:
            r = analyze(p)
            if r is None:
                print("%s EMPTY" % p)
                continue
            print("%-48s dur=%5.2f pk=%6.1f rms=%6.1f l100=%6.1f zcr=%5.0f low=%.2f atk=%4d act=%5.2f lead=%d" % (
                p[-48:], r["dur"], r["peak_db"], r["rms_db"], r["loud100_db"], r["zcr_hz"], r["low_ratio"],
                r["attack_ms"], r["active_s"], r["lead_ms"]))
    elif cmd == "segstats":
        thr = float(sys.argv[3]) if len(sys.argv) > 3 else -35.0
        gap = int(sys.argv[4]) if len(sys.argv) > 4 else 60
        for s, e, p in segments(sys.argv[2], thr, gap):
            x = decode(sys.argv[2], start=s, dur=e - s)
            n = len(x)
            pk = max(abs(v) for v in x) if n else 0
            zc = sum(1 for i in range(1, n) if (x[i - 1] < 0) != (x[i] < 0))
            rms = frame_rms(x, hop_ms=5)
            above = sum(1 for r in rms if r > max(rms) * 0.1) * 5
            print("%8.3f %6.3f pk=%6.1f zcr=%5.0f body=%4dms rel=%6.1f" % (s, e - s, db(pk), zc * SR / (2.0 * max(n, 1)), above, p))
    elif cmd == "segments":
        thr = float(sys.argv[3]) if len(sys.argv) > 3 else -35.0
        gap = int(sys.argv[4]) if len(sys.argv) > 4 else 60
        for s, e, p in segments(sys.argv[2], thr, gap):
            print("%8.3f %8.3f %6.3f  %6.1f dB" % (s, e, e - s, p))

"""Check that every piece SVG parses as XML and contains no external references.

Usage: python3 -I check_pieces.py <pieces_dir> [<upstream_dir>]
If an upstream dir is given, files are also compared byte-for-byte against it.
"""
import os
import re
import sys
import xml.etree.ElementTree as ET

NAMES = [c + p for c in "wb" for p in "KQRBNP"]
HREF_RE = re.compile(r'(?:xlink:)?href\s*=\s*["\']([^"\']*)["\']', re.I)
URL_RE = re.compile(r'url\(\s*["\']?([^)"\']*)', re.I)


def main():
    root = sys.argv[1]
    upstream = sys.argv[2] if len(sys.argv) > 2 else None
    bad = 0
    for s in sorted(os.listdir(root)):
        d = os.path.join(root, s)
        if not os.path.isdir(d):
            continue
        problems = []
        files = sorted(os.listdir(d))
        if sorted(f[:-4] for f in files if f.endswith(".svg")) != sorted(NAMES) or len(files) != 12:
            problems.append("file set mismatch: %s" % files)
        for n in NAMES:
            p = os.path.join(d, n + ".svg")
            if not os.path.exists(p):
                continue
            data = open(p, "rb").read()
            try:
                ET.fromstring(data)
            except ET.ParseError as e:
                problems.append("%s parse error %s" % (n, e))
            txt = data.decode("utf-8", "replace")
            for ref in HREF_RE.findall(txt) + URL_RE.findall(txt):
                if ref and not ref.startswith("#") and not ref.startswith("data:"):
                    problems.append("%s external ref %r" % (n, ref[:80]))
            if "<script" in txt.lower():
                problems.append("%s contains script" % n)
            if upstream:
                u = os.path.join(upstream, s, n + ".svg")
                if not os.path.exists(u):
                    problems.append("%s no upstream copy" % n)
                elif open(u, "rb").read() != data:
                    problems.append("%s differs from upstream" % n)
        print("%-12s %s" % (s, "OK" if not problems else "; ".join(problems)))
        bad += bool(problems)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()

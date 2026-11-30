"""Search freesound.org (HTML, no API key) for CC0 sounds and print a compact table.

Usage: python3 -I fs_search.py "<query>" [maxdur] [sort]
sort: d = most downloads (default), r = highest rating
Results are cached per query in $FS_CACHE (a scratch directory).
"""
import html
import os
import re
import sys
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
SORTS = {"d": "Downloads (most first)", "r": "Rating (highest first)"}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def search(query, maxdur=None, sort="d", page=1):
    f = 'license:"Creative Commons 0"'
    if maxdur:
        f += " duration:[0 TO %s]" % maxdur
    params = {"q": query, "f": f, "s": SORTS[sort], "page": str(page)}
    url = "https://freesound.org/search/?" + urllib.parse.urlencode(params)
    cache = os.environ.get("FS_CACHE")
    key = re.sub(r"[^a-z0-9]+", "_", (query + "_" + str(maxdur) + sort + str(page)).lower())
    path = os.path.join(cache, key + ".html") if cache else None
    if path and os.path.exists(path):
        text = open(path, encoding="utf-8").read()
    else:
        text = fetch(url)
        if path:
            open(path, "w", encoding="utf-8").write(text)
    out = []
    for block in text.split('class="bw-player"')[1:]:
        g = lambda a: (re.search(a + r'="([^"]*)"', block) or [None, ""])[1]
        rating = re.search(r'aria-label="Average rating of ([0-9.]+)"', block)
        out.append({
            "id": g("data-sound-id"),
            "user": g("data-username"),
            "title": html.unescape(g("data-title")),
            "dur": float(g("data-duration") or 0),
            "dl": int(g("data-num-downloads") or 0),
            "rating": float(rating.group(1)) if rating else 0.0,
        })
    return out


if __name__ == "__main__":
    q = sys.argv[1]
    md = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != "-" else None
    so = sys.argv[3] if len(sys.argv) > 3 else "d"
    for r in search(q, md, so):
        print("%-7s %6.2fs %7d %.1f %-18s %s" % (r["id"], r["dur"], r["dl"], r["rating"], r["user"][:18], r["title"][:70]))

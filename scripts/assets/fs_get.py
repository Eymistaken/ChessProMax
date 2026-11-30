"""Fetch freesound.org sounds by id: verify the CC0 license on the sound page,
download the high-quality preview, and store metadata as JSON.

Usage: python3 -I fs_get.py <download_root> <meta_dir> <id> [<id> ...]
Each sound goes into its own new directory <download_root>/<id>/.
"""
import html
import json
import os
import re
import sys
import time
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
CC0 = "creativecommons.org/publicdomain/zero/1.0"


def fetch(url, binary=False):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as r:
        data = r.read()
        return (data if binary else data.decode("utf-8", "replace")), r.geturl()


def get(root, meta_dir, sid):
    meta_path = os.path.join(meta_dir, sid + ".json")
    if os.path.exists(meta_path):
        return json.load(open(meta_path))
    page, final = fetch("https://freesound.org/s/%s/" % sid)
    lic_links = set(re.findall(r'href="(https?://creativecommons\.org/[^"]+)"', page))
    if not lic_links or any(CC0 not in l for l in lic_links):
        raise SystemExit("%s: license is not CC0: %s" % (sid, lic_links))
    title = html.unescape(re.search(r'og:audio:title" content="([^"]*)"', page).group(1))
    artist = html.unescape(re.search(r'og:audio:artist" content="([^"]*)"', page).group(1))
    tags = sorted(set(re.findall(r'/browse/tags/([^/"?]+)', page)))
    previews = re.findall(r'https://cdn\.freesound\.org/previews/[^"]+', page)
    base = next(p for p in previews if p.endswith("-lq.mp3"))[: -len("-lq.mp3")]
    d = os.path.join(root, sid)
    os.makedirs(d, exist_ok=True)
    for suffix in ("-hq.ogg", "-hq.mp3", "-lq.ogg"):
        try:
            data, _ = fetch(base + suffix, binary=True)
        except Exception:
            continue
        if len(data) > 1000:
            ext = suffix.split(".")[-1]
            open(os.path.join(d, "audio." + ext), "wb").write(data)
            break
    else:
        raise SystemExit("%s: no preview downloadable" % sid)
    meta = {
        "id": sid, "title": title, "author": artist, "license": "CC0 1.0",
        "source": final if "/sounds/" in final else "https://freesound.org/s/%s/" % sid,
        "preview": base + suffix, "file": os.path.join(d, "audio." + ext), "tags": tags,
    }
    json.dump(meta, open(meta_path, "w"), indent=1)
    time.sleep(0.4)
    return meta


if __name__ == "__main__":
    root, meta_dir = sys.argv[1], sys.argv[2]
    os.makedirs(meta_dir, exist_ok=True)
    for sid in sys.argv[3:]:
        try:
            m = get(root, meta_dir, sid)
            print("%-7s OK  %-22s %s | %s" % (sid, m["author"][:22], m["title"][:50], ",".join(m["tags"][:8])))
        except SystemExit as e:
            print("FAIL", e)
        except Exception as e:
            print("FAIL %s %r" % (sid, e))

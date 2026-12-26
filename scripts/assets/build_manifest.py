"""Write public/assets/manifest.json and public/assets/CREDITS.md.

Usage: python3 -I build_manifest.py <assets_root> <sfx_build.json> <music_build.json>

Run evil_audio.py afterwards: it adds Evil Gotham's recordings, his music and
their credits to both files.

Per-file SFX `gain` is a loudness correction so that variants inside one
category sit at a similar perceived loudness: the category median of the
max-momentary loudness (EBU R128, 400 ms) is the reference, and each file
gets 10^((median - lufs) / 20), clamped to 0.2..1.5.
"""
import json
import os
import statistics
import sys

LICHESS = "https://github.com/lichess-org/lila/tree/master/public/piece/"

PIECES = [
    # id, name, author, license, upstream (original author page)
    ("cburnett", "CBurnett", "Colin M.L. Burnett", "GPL-2.0-or-later", "https://en.wikipedia.org/wiki/User:Cburnett"),
    ("merida", "Merida", "Armando Hernandez Marroquin", "GPL-2.0-or-later", None),
    ("chessnut", "Chessnut", "Alexis Luengas", "Apache-2.0", "https://github.com/LexLuengas/chessnut-pieces"),
    ("fantasy", "Fantasy", "Maurizio Monge", "MIT", "https://github.com/maurimo/chess-art"),
    ("spatial", "Spatial", "Maurizio Monge", "MIT", "https://github.com/maurimo/chess-art"),
    ("celtic", "Celtic", "Maurizio Monge", "MIT", "https://github.com/maurimo/chess-art"),
    ("firi", "Firi", "James Faure", "CC-BY-4.0", "https://github.com/jfaure/Firi-pieceset"),
    ("rhosgfx", "RhosGFX", "RhosGFX", "CC0-1.0", "https://rhosgfx.itch.io/"),
]
DEFAULT_PIECES = "cburnett"

LICENSE_LINKS = {
    "GPL-2.0-or-later": "https://www.gnu.org/licenses/old-licenses/gpl-2.0.html",
    "Apache-2.0": "https://www.apache.org/licenses/LICENSE-2.0",
    "MIT": "https://opensource.org/license/mit",
    "CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
    "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC0 1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
}

MIT_NOTICE = """MIT License

Copyright (c) Maurizio Monge

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE."""


def gains(recs):
    med = statistics.median(r["lufs"] for r in recs)
    return [max(0.2, min(1.5, round(10 ** ((med - r["lufs"]) / 20), 2))) for r in recs]


def main():
    assets, sfx_json, music_json = sys.argv[1:4]
    sfx_build = json.load(open(sfx_json))
    music = json.load(open(music_json))

    manifest = {"version": 1, "pieces": [], "defaultPieces": DEFAULT_PIECES, "sfx": {}, "music": [], "credits": []}
    for pid, name, author, lic, _ in PIECES:
        manifest["pieces"].append({"id": pid, "name": name, "author": author, "license": lic, "source": LICHESS + pid})

    # sfx entries + per-source usage for credits
    usage = {}
    for cat, recs in sfx_build.items():
        g = gains(recs)
        manifest["sfx"][cat] = [{"file": r["file"], "gain": gi, "durationMs": r["durationMs"]} for r, gi in zip(recs, g)]
        for r in recs:
            for c in r["credits"]:
                key = (c["what"], c["author"], c["license"], c["source"])
                usage.setdefault(key, []).append(os.path.basename(r["file"])[:-4])

    for m in music:
        manifest["music"].append({k: m[k] for k in ("id", "file", "title", "artist", "license", "source", "mood",
                                                     "bpm", "durationSec", "loop")})

    # credits
    for pid, name, author, lic, upstream in PIECES:
        manifest["credits"].append({"what": "Chess pieces: %s set (public/assets/pieces/%s)" % (name, pid),
                                    "author": author, "license": lic, "source": upstream or (LICHESS + pid)})
    kenney = {}
    freesound = []
    for (what, author, lic, src), files in sorted(usage.items(), key=lambda kv: kv[0][1].lower()):
        if author.startswith("Kenney"):
            pack = what.split(" / ")[0]
            kenney.setdefault((pack, src), []).extend(files)
            continue
        freesound.append({"what": "SFX %s -> %s" % (what, ", ".join(sorted(set(files)))),
                          "author": author, "license": lic, "source": src})
    for (pack, src), files in sorted(kenney.items()):
        manifest["credits"].append({"what": "SFX Kenney '%s' pack -> %s" % (pack, ", ".join(sorted(set(files)))),
                                    "author": "Kenney (kenney.nl)", "license": "CC0 1.0", "source": src})
    manifest["credits"].extend(freesound)
    for m in music:
        manifest["credits"].append({"what": 'Music "%s" (music/%s.ogg)' % (m["title"], m["id"]), "author": m["artist"],
                                    "license": m["license"], "source": m["source"]})

    manifest["credits"].append({"what": "Blue Marble (collage/earth.png)", "author": "Reto Stöckli, NASA Earth Observatory (NASA/GSFC)", "license": "NASA media usage guidelines", "source": "https://svs.gsfc.nasa.gov/2915/"})
    with open(os.path.join(assets, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write("\n")
    write_credits(assets, manifest, usage, kenney, music, sfx_build)


def write_credits(assets, manifest, usage, kenney, music, sfx_build):
    L = []
    L.append("# ChessProMax asset credits\n")
    L.append("All third-party assets in `public/assets/` are listed here with their authors and licenses. "
             "Nothing here is licensed \"non-commercial\". The machine-readable version of this list is the "
             "`credits` array in `manifest.json`.\n")
    L.append("## Chess piece sets (SVG)\n")
    L.append("Taken unmodified from the [lichess.org](https://github.com/lichess-org/lila) repository "
             "(`public/piece/<set>`); licenses as listed in lila's "
             "[COPYING.md](https://github.com/lichess-org/lila/blob/master/COPYING.md).\n")
    L.append("| Set | Author | License | Source |")
    L.append("| --- | --- | --- | --- |")
    for pid, name, author, lic, upstream in PIECES:
        src = "[lichess](%s%s)" % (LICHESS, pid) + (" / [original](%s)" % upstream if upstream else "")
        L.append("| %s%s | %s | [%s](%s) | %s |" % (name, " (default)" if pid == DEFAULT_PIECES else "", author, lic,
                                                  LICENSE_LINKS[lic], src))
    L.append("")
    L.append("The GPL-licensed sets (CBurnett, Merida) are distributed as their SVG source files; the full license "
             "text is at the link above. Chessnut is Apache-2.0 (full text at the link above). Firi's CC BY 4.0 "
             "license is as stated in lila's COPYING.md (the upstream repository has no license file).\n")
    L.append("Fantasy, Spatial and Celtic are covered by this notice:\n")
    L.append("```\n" + MIT_NOTICE + "\n```\n")

    L.append("## Sound effects\n")
    L.append("All sound effects are CC0 1.0 (public domain dedication); credit is given as a courtesy. Each file was "
             "trimmed, faded, peak-normalized to -1 dBFS and re-encoded as Ogg Vorbis; a few were shortened, "
             "layered or processed as noted. Freesound files were taken from the sound's high-quality preview.\n")
    L.append("### Kenney (kenney.nl), CC0 1.0\n")
    for (pack, src), files in sorted(kenney.items()):
        L.append("- [%s](%s): %s" % (pack, src, ", ".join("`%s`" % f for f in sorted(set(files)))))
    L.append("")
    L.append("### Freesound.org, CC0 1.0\n")
    rows = [(k, v) for k, v in usage.items() if not k[1].startswith("Kenney")]
    for (what, author, lic, src), files in sorted(rows, key=lambda kv: kv[0][1].lower()):
        L.append("- %s by **%s** ([link](%s)): %s" % (what, author, src, ", ".join("`%s`" % f for f in sorted(set(files)))))
    L.append("")
    notes = [(os.path.basename(r["file"]), r["notes"]) for recs in sfx_build.values() for r in recs if r["notes"]]
    if notes:
        L.append("### Processing notes\n")
        for f, n in notes:
            L.append("- `%s`: %s" % (f, n))
        L.append("")

    L.append("## Music\n")
    L.append("Loudness-normalized (EBU R128, -16 LUFS) and re-encoded as Ogg Vorbis; otherwise unmodified.\n")
    for m in music:
        L.append('- "%s" %s (%s, mood: %s)  ' % (m["title"], m["artist"], m["file"], m["mood"]))
        L.append("  Licensed under Creative Commons: By Attribution 4.0 License  ")
        L.append("  http://creativecommons.org/licenses/by/4.0/ - source: %s" % m["source"])
    L.append("")
    L.append("## Collage artwork\n\nThe rotating Earth uses [Blue Marble](https://svs.gsfc.nasa.gov/2915/) by Reto Stöckli, NASA Earth Observatory (NASA/GSFC). The paper figures are original AI-generated artwork for ChessProMax.\n")
    L.append("## Evil Gotham mode\n\nThe `evil-*` sounds are synthesized by `scripts/assets/evil_sfx.py`. The portraits and scenes in `evil/` are original AI-generated cartoon artwork for ChessProMax, a parody of an internet meme.\n")
    with open(os.path.join(assets, "CREDITS.md"), "w") as f:
        f.write("\n".join(L))


if __name__ == "__main__":
    main()

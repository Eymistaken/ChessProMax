#!/usr/bin/env bash
# Download the Kevin MacLeod tracks used by process_music.py, in parallel
# (incompetech throttles each connection), each into its own directory.
# Usage: fetch_music.sh <dl_root>
set -u
root="$1"
fetch() {
  slug="$1"; title="$2"; d="$root/music-$slug"; mkdir -p "$d"
  enc=$(python3 -I -c 'import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))' "$title.mp3")
  curl -sSfL -C - --retry 3 -A "Mozilla/5.0" -o "$d/track.mp3" \
    "https://incompetech.com/music/royalty-free/mp3-royaltyfree/$enc" && echo "OK $slug" || echo "FAIL $slug"
}
while IFS='|' read -r slug title; do fetch "$slug" "$title" & done <<'LIST'
ossuary-beginning|Ossuary 1 - A Beginning
sunset-glengorm|Sunset at Glengorm
constance|Constance
impending-boom|Impending Boom
hitman|Hitman
lewis-and-dekalb|Lewis and Dekalb
mta|MTA
five-armies|Five Armies
undaunted|Undaunted
heroic-age|Heroic Age
LIST
wait

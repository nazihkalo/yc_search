#!/bin/bash
# Downloads the logos the captured pages use into assets/logos (not kept in git).
cd "$(dirname "$0")" && mkdir -p assets/logos
grep -rhoE 'favicons\?domain=[a-z0-9.-]+' capture/p-*.html | sed 's/.*=//' | sort -u | while read -r d; do [ -s "assets/logos/$d.png" ] || echo "$d"; done |
  xargs -P 12 -I{} curl -sL --max-time 8 -o "assets/logos/{}.png" "https://www.google.com/s2/favicons?domain={}&sz=128"

#!/bin/sh
# Builds dist/Sonos Spotify.scripting: a zip with script.json and index.tsx at its root.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/dist"
out="$root/dist/Sonos Spotify.scripting"
rm -f "$out"
cd "$root/app"
zip -rq "$out" . -x "*.DS_Store"
echo "$out"

#!/bin/sh
# Builds dist/Sonos Scenarios.scripting: a zip with script.json and index.tsx at its root.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/dist"
out="$root/dist/Sonos Scenarios.scripting"
rm -f "$out"
cd "$root/app"
zip -rq "$out" . -x "*.DS_Store"
echo "$out"

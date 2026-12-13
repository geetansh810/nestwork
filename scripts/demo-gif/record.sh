#!/bin/sh
# Records brand/demo.gif from the dashboard's sample story. Needs ffmpeg and Python 3.
# Usage: scripts/demo-gif/record.sh   (run `pnpm install && pnpm build` first)
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
bundle="$root/packages/tui/node_modules/.cache/record-demo"
trap 'rm -rf "$work" "$bundle"' EXIT

cd "$root/packages/tui"
"$root/node_modules/.bin/tsup" scripts/record-demo.tsx --format esm --out-dir "$bundle" --silent
FORCE_COLOR=3 node "$bundle"/record-demo.js "$work/frames.json"

python3 -m venv "$work/venv"
"$work/venv/bin/pip" install --quiet "pillow>=10,<13"
"$work/venv/bin/python" "$root/scripts/demo-gif/render.py" "$work/frames.json" "$work/png"

ffmpeg -loglevel error -y -f concat -safe 0 -i "$work/png/frames.txt" \
  -vf "split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none" \
  -fps_mode vfr -loop 0 "$root/brand/demo.gif"
ls -lh "$root/brand/demo.gif"

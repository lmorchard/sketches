#!/usr/bin/env bash
# Scaffold a new sketch folder from _template/.
# Usage: tools/new-sketch.sh <slug> [year]
#   <slug>  kebab-case name for the sketch folder
#   [year]  optional YYYY dir (defaults to current year)
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "usage: $0 <slug> [year]" >&2
  exit 1
fi

SLUG="$1"
YEAR="${2:-$(date +%Y)}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEMPLATE="$ROOT/_template"
DEST="$ROOT/sketches/$YEAR/$SLUG"

if [ -e "$DEST" ]; then
  echo "error: $DEST already exists" >&2
  exit 1
fi

mkdir -p "$DEST"
cp -R "$TEMPLATE/." "$DEST/"

# Stamp the date into the card if it still has the placeholder.
if command -v sed >/dev/null 2>&1; then
  sed -i.bak "s/\"date\": \"[^\"]*\"/\"date\": \"$YEAR-$(date +%m-%d)\"/" "$DEST/card.json" 2>/dev/null || true
  rm -f "$DEST/card.json.bak"
fi

echo "scaffolded $DEST"
echo "next: edit $DEST, build it, commit the frozen output."
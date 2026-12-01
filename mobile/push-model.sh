#!/usr/bin/env bash
# Copies the Berwarna AI model files from this computer to the phone's (or emulator's) Download
# folder over adb, so the app can install the AI with "Pasang dari file di ponsel" instead of
# downloading ~1.55 GB again after a reinstall.
#
# Usage (macOS/Linux, phone connected with USB debugging on, or an emulator running):
#   ./push-model.sh                 # files from ~/BerwarnaModels
#   ./push-model.sh /path/to/folder # files from another folder
#
# Files are checked against the SHA-256 values pinned in constants/model.ts before and after the
# copy. The app checks them again when importing, so a wrong file can never be used.
set -euo pipefail

SRC="${1:-$HOME/BerwarnaModels}"
ADB="${ADB:-$(command -v adb || echo "$HOME/Library/Android/sdk/platform-tools/adb")}"
MODEL_TS="$(cd "$(dirname "$0")" && pwd)/constants/model.ts"

# fileName and sha256 pairs, read from constants/model.ts so this script never goes stale.
PAIRS=$(python3 -I - "$MODEL_TS" <<'EOF'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
for name, sha in re.findall(r"fileName: '([^']+)',\s*sizeBytes: [\d_]+,\s*sha256: '([0-9a-f]{64})'", text):
    print(name, sha)
EOF
)
[ -n "$PAIRS" ] || { echo "Could not read model files from $MODEL_TS"; exit 1; }

"$ADB" get-state >/dev/null 2>&1 || { echo "No phone or emulator found. Connect one with USB debugging on."; exit 1; }

while read -r name sha; do
  file="$SRC/$name"
  [ -f "$file" ] || { echo "Missing $file (download it once from Hugging Face, see README)"; exit 1; }
  echo "Checking $name on this computer..."
  [ "$(shasum -a 256 "$file" | cut -d' ' -f1)" = "$sha" ] || { echo "SHA-256 mismatch for $file"; exit 1; }
  echo "Copying $name to the phone..."
  # Via /data/local/tmp: adb push straight into /sdcard can silently truncate large files on some
  # emulators; a local copy inside the device is reliable.
  "$ADB" push "$file" /data/local/tmp/ >/dev/null
  "$ADB" shell "mkdir -p /sdcard/Download && cp '/data/local/tmp/$name' '/sdcard/Download/$name' && rm '/data/local/tmp/$name'"
  remote=$("$ADB" shell "sha256sum '/sdcard/Download/$name'" | cut -d' ' -f1)
  [ "$remote" = "$sha" ] || { echo "Copy on the phone is damaged ($name). Run the script again."; exit 1; }
done <<< "$PAIRS"

echo
echo "Done. On the phone: Berwarna > Pengaturan > Pasang dari file di ponsel > open Downloads,"
echo "long-press one AI file, tap the other, then Select."

#!/bin/bash
# Saves your ElevenLabs API key into Config/Secrets.xcconfig, which git ignores.
# You paste the key here yourself. It stays hidden and is never printed.
set -euo pipefail
cd "$(dirname "$0")/.."

file="Config/Secrets.xcconfig"
[ -f "$file" ] || cp Config/Secrets.example.xcconfig "$file"

printf "Paste your ElevenLabs API key, then press Return (it stays hidden): "
read -rs key
echo
key="$(printf '%s' "$key" | tr -d '[:space:]')"

if [ -z "$key" ]; then
  echo "No key entered. Nothing was changed."
  exit 1
fi
case "$key" in
  *[!A-Za-z0-9_-]*)
    echo "That has characters a key never has. Nothing was changed."
    exit 1
    ;;
esac

tmp="$(mktemp)"
awk -v k="$key" '
  /^ELEVENLABS_API_KEY[ \t]*=/ { print "ELEVENLABS_API_KEY = " k; done = 1; next }
  { print }
  END { if (!done) print "ELEVENLABS_API_KEY = " k }
' "$file" > "$tmp"
mv "$tmp" "$file"
echo "Saved to $file (${#key} characters)."

# Ask ElevenLabs whether it accepts the key. The key goes to ElevenLabs only.
code="$(printf 'xi-api-key: %s' "$key" | curl -s -o /dev/null -m 15 -w '%{http_code}' -H @- \
  'https://api.elevenlabs.io/v2/voices?page_size=1' || true)"
case "$code" in
  200) echo "ElevenLabs accepted the key." ;;
  401) echo "ElevenLabs refused the key (401). It may be mistyped, or not allowed to read voices." ;;
  000) echo "Could not reach ElevenLabs to check the key. It is saved anyway." ;;
  *)   echo "ElevenLabs answered $code when checking the key. It is saved anyway." ;;
esac

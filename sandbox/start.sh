#!/usr/bin/env bash
# Agent + Cloudflare quick tunnel ni ishga tushiradi va tunnel manzilini logga yozadi.
# Agent to'xtaguncha (idle/ttl/stop) ishlaydi.
set -u
cd "$(dirname "$0")"
PORT="${SANDBOX_PORT:-8765}"
PY="$(command -v python3 || command -v python)"
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) CF="cloudflared-windows-amd64.exe"; CFX="./cloudflared.exe" ;;
  *) CF="cloudflared-linux-amd64"; CFX="./cloudflared" ;;
esac
for i in 1 2 3; do
  curl -fsSL -o "$CFX" "https://github.com/cloudflare/cloudflared/releases/latest/download/$CF" && break
  sleep 3
done
chmod +x "$CFX" 2>/dev/null || true

"$PY" agent.py > agent.out 2>&1 &
AGENT=$!
sleep 2
if ! kill -0 "$AGENT" 2>/dev/null; then echo "agent ishga tushmadi:"; cat agent.out; exit 1; fi

"$CFX" tunnel --url "http://127.0.0.1:$PORT" --no-autoupdate > tunnel.log 2>&1 &
URL=""
for i in $(seq 1 90); do
  URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' tunnel.log | head -1)"
  [ -n "$URL" ] && break
  sleep 1
done
if [ -z "$URL" ]; then echo "tunnel manzili olinmadi:"; cat tunnel.log; kill "$AGENT" 2>/dev/null; exit 1; fi
echo "SANDBOX_URL=$URL"
echo "SANDBOX_READY os=${SANDBOX_MODE:-?}"
wait "$AGENT"
echo "SANDBOX_STOPPED"

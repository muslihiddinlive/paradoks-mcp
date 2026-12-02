#!/usr/bin/env bash
# Foydalanish:
#   start.sh up    agent va Cloudflare tunnel'ni FONDA ishga tushiradi, manzilni e'lon qiladi va tugaydi
#   start.sh wait  agent to'xtaguncha (idle/ttl/stop) kutadi: sessiyani tirik ushlab turadi
set -u
cd "$(dirname "$0")"
PORT="${SANDBOX_PORT:-8765}"

if [ "${1:-up}" = "wait" ]; then
  FAILS=0
  while [ "$FAILS" -lt 3 ]; do
    if curl -fs --max-time 5 "http://127.0.0.1:$PORT/ping" > /dev/null; then FAILS=0; else FAILS=$((FAILS+1)); fi
    sleep 5
  done
  echo "SANDBOX_STOPPED"
  exit 0
fi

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

nohup "$PY" agent.py > agent.out 2>&1 &
sleep 2
if ! curl -fs --max-time 5 "http://127.0.0.1:$PORT/ping" > /dev/null; then echo "agent ishga tushmadi:"; cat agent.out; exit 1; fi

nohup "$CFX" tunnel --url "http://127.0.0.1:$PORT" --no-autoupdate > tunnel.log 2>&1 &
URL=""
for i in $(seq 1 90); do
  URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' tunnel.log | head -1)"
  [ -n "$URL" ] && break
  sleep 1
done
if [ -z "$URL" ]; then echo "tunnel manzili olinmadi:"; cat tunnel.log; exit 1; fi
echo "$URL" > sandbox.url
echo "SANDBOX_URL=$URL"
echo "::notice title=SANDBOX_URL::SANDBOX_URL=$URL"
echo "SANDBOX_READY os=${SANDBOX_MODE:-?}"
disown -a 2>/dev/null || true
exit 0

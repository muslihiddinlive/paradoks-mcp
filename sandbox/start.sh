#!/usr/bin/env bash
# Foydalanish:
#   start.sh up    agent va Cloudflare tunnel'ni FONDA ishga tushiradi, manzilni e'lon qiladi va tugaydi
#   start.sh wait  agent to'xtaguncha (idle/ttl/stop) kutadi: sessiyani tirik ushlab turadi
set -u
cd "$(dirname "$0")"
PORT="${SANDBOX_PORT:-8765}"

# xatolikda sabab GitHub annotation sifatida ham chiqadi (log yopiq bo'lsa ham ko'rinadi)
fail() {
  local msg="$1"; shift
  local body; body="$(for f in "$@"; do echo "--- $f"; tail -c 1500 "$f" 2>/dev/null; done | tr -d '\r' | sed ':a;N;$!ba;s/%/%25/g;s/\n/%0A/g')"
  echo "::error title=SANDBOX_FAIL::${msg}%0A${body}"
  exit 1
}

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
if ! curl -fs --max-time 5 "http://127.0.0.1:$PORT/ping" > /dev/null; then fail "agent ishga tushmadi" agent.out; fi

# 1-tanlov: Cloudflare quick tunnel (umumiy runner IP'larida ba'zan 429 beradi: qayta uriniladi)
URL=""; PROVIDER=""
for attempt in 1 2 3 4; do
  : > tunnel.log
  nohup "$CFX" tunnel --url "http://127.0.0.1:$PORT" --no-autoupdate > tunnel.log 2>&1 &
  CFPID=$!
  for i in $(seq 1 30); do
    URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' tunnel.log | grep -v '^https://api\.' | head -1)"
    [ -n "$URL" ] && break
    grep -q "status 429" tunnel.log && break
    sleep 1
  done
  if [ -n "$URL" ]; then PROVIDER="cf"; break; fi
  kill "$CFPID" 2>/dev/null
  sleep $((attempt * 8))
done
# 2-tanlov (zaxira): localhost.run (ssh orqali, ro'yxatdan o'tish shart emas)
if [ -z "$URL" ]; then
  nohup ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R "80:127.0.0.1:$PORT" nokey@localhost.run > lhr.log 2>&1 &
  for i in $(seq 1 45); do
    URL="$(grep -oE 'https://[a-z0-9]+\.lhr\.life' lhr.log | head -1)"
    [ -n "$URL" ] && { PROVIDER="lhr"; break; }
    sleep 1
  done
fi
if [ -z "$URL" ]; then fail "tunnel manzili olinmadi (cloudflared va localhost.run)" tunnel.log lhr.log agent.out; fi
SUB="$(echo "$URL" | sed -E 's#^https://##; s#\..*$##')"
echo "sbx-${PROVIDER}-${SUB}" > sandbox.name
echo "$URL" > sandbox.url
echo "SANDBOX_URL=$URL"
echo "::notice title=SANDBOX_URL::SANDBOX_URL=$URL"
echo "SANDBOX_READY os=${SANDBOX_MODE:-?} tunnel=$PROVIDER"
disown -a 2>/dev/null || true
exit 0

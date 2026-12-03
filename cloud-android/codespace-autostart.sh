#!/usr/bin/env bash
# Runs automatically every time the Codespace (or Devcontainer) starts.
# 1) Publishes port 7860 via Tailscale Funnel (if TS_AUTHKEY set), Cloudflare Tunnel (if USE_CLOUDFLARED=1),
#    or makes Codespace port 7860 public automatically.
# 2) Boots fast Android 16 (with Google Play Store) + low-latency ADB WebSocket bridge.
# Log: /tmp/droidpocket-autostart.log
set -uo pipefail
cd "$(dirname "$0")/.."
echo "== $(date) DroidPocket Android 16 autostart =="

if [ -z "${BRIDGE_TOKEN:-}" ]; then
  echo "WARNING: BRIDGE_TOKEN secret is not set. Set BRIDGE_TOKEN in Codespace Secrets for password protection."
fi

# Make Codespace port 7860 public automatically if gh CLI allows it
if [ -n "${CODESPACE_NAME:-}" ] && command -v gh >/dev/null 2>&1; then
  gh codespace ports visibility 7860:public -c "$CODESPACE_NAME" >/dev/null 2>&1 || true
  CS_URL="https://${CODESPACE_NAME}-7860.app.github.dev"
  [ -n "${BRIDGE_TOKEN:-}" ] && CS_URL="${CS_URL}/?token=${BRIDGE_TOKEN}"
  echo "$CS_URL" > /tmp/droidpocket-url.txt
  echo "Codespace Bridge URL: $CS_URL"
fi

if [ -n "${TS_AUTHKEY:-}" ]; then
  echo "[1/2] Setting up Tailscale Funnel (permanent HTTPS URL)..."
  command -v tailscale >/dev/null 2>&1 || { curl -fsSL https://tailscale.com/install.sh | sudo sh; }
  if ! pgrep -x tailscaled >/dev/null 2>&1; then
    sudo mkdir -p /var/lib/tailscale
    sudo nohup tailscaled --tun=userspace-networking \
      --state=/var/lib/tailscale/tailscaled.state > /tmp/tailscaled.log 2>&1 &
    sleep 4
  fi
  sudo tailscale status >/dev/null 2>&1 || \
    sudo tailscale up --authkey="$TS_AUTHKEY" --hostname="${TS_HOSTNAME:-droidpocket}"
  sudo tailscale funnel --bg 7860 || echo "Funnel failed: enable HTTPS + Funnel in the Tailscale admin console."
  DNS="$(sudo tailscale status --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).Self.DNSName.replace(/\.$/,""))}catch{}})')"
  if [ -n "$DNS" ]; then
    echo "https://${DNS}/?token=${BRIDGE_TOKEN:-}" > /tmp/droidpocket-url.txt
    echo "Permanent Tailscale URL saved in /tmp/droidpocket-url.txt"
  fi
fi

echo "[2/2] Starting Android 16 + Google Play + Bridge..."
export BRIDGE_TOKEN ALLOWED_ORIGINS STOP_WEBHOOK_URL
exec bash cloud-android/start.sh > /tmp/droidpocket-start.log 2>&1

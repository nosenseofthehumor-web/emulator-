#!/usr/bin/env bash
# Runs automatically every time the Codespace starts (devcontainer.json -> postStartCommand).
# 1) waits for Docker  2) gives the bridge a permanent https URL (Tailscale Funnel)
# 3) starts Android + the bridge.   Log: /tmp/droidpocket-autostart.log
set -uo pipefail
cd "$(dirname "$0")/.."
echo "== $(date) DroidPocket autostart =="

if [ -z "${BRIDGE_TOKEN:-}" ]; then
  echo "WARNING: BRIDGE_TOKEN secret is not set. Anyone with the URL could control the emulator."
fi

echo "[1/3] Waiting for Docker..."
for i in $(seq 1 60); do
  docker info >/dev/null 2>&1 && break
  sleep 2
done

if [ -n "${TS_AUTHKEY:-}" ]; then
  echo "[2/3] Setting up Tailscale Funnel (permanent URL)..."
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
    echo "Your permanent URL is saved in /tmp/droidpocket-url.txt"
  fi
else
  echo "[2/3] TS_AUTHKEY not set -> skipping Tailscale (you'll need the public port method)."
fi

echo "[3/3] Starting Android + bridge..."
export BRIDGE_TOKEN ALLOWED_ORIGINS
bash cloud-android/start.sh > /tmp/droidpocket-start.log 2>&1

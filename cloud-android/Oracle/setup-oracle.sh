#!/usr/bin/env bash
# DroidPocket Cloud Android 16 + Google Play Store on Oracle Cloud Always Free (Ubuntu 22.04/24.04 ARM64)
#
# Usage (on the Oracle VM, as "ubuntu", NOT root):
#   ALLOWED_ORIGINS=https://your-app.vercel.app bash setup-oracle.sh
#
# Optional settings (environment variables):
#   ANDROID_VERSION=16             Redroid Android version (default: 16)
#   USE_PLAYSTORE=1                Layer MindTheGapps Google Play Store + Play Services (default: 1)
#   RES=720x1560 DPI=300 FPS=60    Fast 60 FPS resolution (or 1080x2400 DPI=420)
#   CPUS=4 MEM=18g                 Container limits (Oracle Free ARM gives 4 OCPU / 24 GB RAM)
#   TUNNEL=tailscale|cloudflared   Public HTTPS tunnel (default: tailscale)
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  echo "Run as a normal user (e.g. ubuntu), not root."
  exit 1
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
ARCH="$(uname -m)"
RES="${RES:-720x1560}"
DPI="${DPI:-300}"
FPS="${FPS:-60}"
CPUS="${CPUS:-4}"
MEM="${MEM:-18g}"
ANDROID_VERSION="${ANDROID_VERSION:-16}"
USE_PLAYSTORE="${USE_PLAYSTORE:-1}"
SPOOF="${SPOOF:-1}"
TUNNEL="${TUNNEL:-tailscale}"
ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-}"
W="${RES%x*}"
H="${RES#*x}"

echo "[1/6] Installing Docker, Node.js 20, and tools..."
sudo apt-get update -y
sudo apt-get install -y curl unzip ca-certificates openssl python3 sqlite3
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
fi
if [ "$NODE_MAJOR" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "[2/6] Enabling Android binder kernel support..."
sudo apt-get install -y "linux-modules-extra-$(uname -r)" || \
  echo "  (linux-modules-extra for $(uname -r) not needed or unavailable; checking binder...)"
echo 'options binder_linux devices=binder,hwbinder,vndbinder' | sudo tee /etc/modprobe.d/redroid.conf >/dev/null
echo 'binder_linux' | sudo tee /etc/modules-load.d/redroid.conf >/dev/null
sudo modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
if ! { [ -e /dev/binder ] || [ -e /dev/binderfs/binder ] || grep -q binder /proc/filesystems; }; then
  echo "ERROR: Kernel has no binder support yet."
  echo "Fix: sudo apt-get install -y linux-generic && sudo reboot"
  exit 1
fi

REDROID_IMAGE="redroid/redroid:${ANDROID_VERSION}.0.0-latest"
if [ "$USE_PLAYSTORE" = "1" ] && { [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; }; then
  CUSTOM_IMG="droidpocket-redroid:${ANDROID_VERSION}-playstore"
  if ! sudo docker image inspect "$CUSTOM_IMG" >/dev/null 2>&1; then
    echo "[3/6] Building Android ${ANDROID_VERSION} + Google Play Store image (MindTheGapps ARM64)..."
    WORK="$(mktemp -d /tmp/redroid-gapps.XXXXXX)"
    MTG_REPO="MindTheGapps/${ANDROID_VERSION}.0.0-arm64"
    GAPPS_URL=$(curl -fsSL "https://api.github.com/repos/${MTG_REPO}/releases/latest" | \
      python3 -c 'import sys,json; assets=json.load(sys.stdin).get("assets",[]); print(next((a["browser_download_url"] for a in assets if a["name"].endswith(".zip")), ""))' || true)
    if [ -n "$GAPPS_URL" ]; then
      echo "  Downloading MindTheGapps (${GAPPS_URL})..."
      curl -fL "$GAPPS_URL" -o "$WORK/gapps.zip"
      mkdir -p "$WORK/extract" "$WORK/ctx"
      unzip -q "$WORK/gapps.zip" "system/*" -d "$WORK/extract"
      mv "$WORK/extract/system" "$WORK/ctx/system"
      cat > "$WORK/ctx/Dockerfile" <<EOF
FROM ${REDROID_IMAGE}
COPY system /system
EOF
      sudo docker build -t "$CUSTOM_IMG" "$WORK/ctx"
      REDROID_IMAGE="$CUSTOM_IMG"
    else
      echo "  WARNING: MindTheGapps release not found for ${MTG_REPO}; using base Redroid ${ANDROID_VERSION}."
    fi
    rm -rf "$WORK"
  else
    echo "[3/6] Using cached Android ${ANDROID_VERSION} + Google Play Store image ($CUSTOM_IMG)..."
    REDROID_IMAGE="$CUSTOM_IMG"
  fi
else
  echo "[3/6] Pulling Redroid Android ${ANDROID_VERSION}..."
fi

SPOOF_ARGS=(ro.setupwizard.mode=DISABLED)
if [ "$SPOOF" = "1" ]; then
  SPOOF_ARGS+=(
    ro.product.manufacturer=Google
    ro.product.brand=google
    ro.product.model="Pixel 9 Pro"
    ro.product.device=caiman
  )
fi

sudo docker rm -f droidpocket-android >/dev/null 2>&1 || true
sudo docker run -d --name droidpocket-android \
  --restart unless-stopped \
  --privileged \
  --network host \
  --cpus "$CPUS" --memory "$MEM" \
  -v droidpocket-data:/data \
  "$REDROID_IMAGE" \
  androidboot.hardware=redroid \
  androidboot.use_memfd=1 \
  androidboot.redroid_width="$W" \
  androidboot.redroid_height="$H" \
  androidboot.redroid_dpi="$DPI" \
  androidboot.redroid_fps="$FPS" \
  androidboot.redroid_gpu_mode=auto \
  "${SPOOF_ARGS[@]}"

echo "  Waiting for Android ${ANDROID_VERSION} to boot..."
BOOTED=0
for _ in $(seq 1 60); do
  if [ "$(sudo docker exec droidpocket-android getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
    BOOTED=1
    break
  fi
  sleep 2
done
if [ "$BOOTED" -ne 1 ]; then
  echo "ERROR: Android did not finish booting. Logs:"
  sudo docker logs --tail 40 droidpocket-android || true
  exit 1
fi

sudo docker exec droidpocket-android sh -c \
  'settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system screen_off_timeout 2147483647' \
  >/dev/null 2>&1 || true
echo "  Android ${ANDROID_VERSION} is up at ${W}x${H}@${FPS}fps."

echo "[4/6] Installing low-latency WebSocket-to-ADB bridge (systemd service)..."
sudo mkdir -p /opt/droidpocket
if [ -f "$HERE/bridge.mjs" ]; then
  BRIDGE_SRC="$HERE/bridge.mjs"
else
  BRIDGE_SRC="$HERE/../bridge.mjs"
fi
sudo cp "$BRIDGE_SRC" /opt/droidpocket/bridge.mjs
if [ ! -f /opt/droidpocket/token ]; then
  openssl rand -hex 24 | sudo tee /opt/droidpocket/token >/dev/null
  sudo chmod 600 /opt/droidpocket/token
fi
TOKEN="$(sudo cat /opt/droidpocket/token)"
sudo tee /opt/droidpocket/bridge.env >/dev/null <<EOF
PORT=7860
BIND_HOST=127.0.0.1
ADB_TARGET_HOST=127.0.0.1
ADB_TARGET_PORT=5555
AUTO_STOP_ENABLED=0
BRIDGE_TOKEN=${TOKEN}
ALLOWED_ORIGINS=${ALLOWED_ORIGINS}
EOF
sudo chmod 600 /opt/droidpocket/bridge.env
NODE_BIN="$(command -v node)"
sudo tee /etc/systemd/system/droidpocket-bridge.service >/dev/null <<EOF
[Unit]
Description=DroidPocket ADB WebSocket bridge
After=network-online.target docker.service
Wants=network-online.target

[Service]
EnvironmentFile=/opt/droidpocket/bridge.env
ExecStart=${NODE_BIN} /opt/droidpocket/bridge.mjs
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now droidpocket-bridge
sudo systemctl restart droidpocket-bridge

if [ "$TUNNEL" = "cloudflared" ]; then
  echo "[5/6] Installing Cloudflare Quick Tunnel (zero-account HTTPS)..."
  if ! command -v cloudflared >/dev/null 2>&1; then
    CF_ARCH="arm64"
    [ "$ARCH" = "x86_64" ] && CF_ARCH="amd64"
    sudo curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}" \
      -o /usr/local/bin/cloudflared
    sudo chmod +x /usr/local/bin/cloudflared
  fi
  sudo tee /etc/systemd/system/droidpocket-tunnel.service >/dev/null <<EOF
[Unit]
Description=DroidPocket Cloudflare Quick Tunnel
After=droidpocket-bridge.service

[Service]
ExecStart=/usr/local/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:7860
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  sudo systemctl daemon-reload
  sudo systemctl enable --now droidpocket-tunnel
  sleep 5
  PUBLIC_BASE=$(sudo journalctl -u droidpocket-tunnel -n 30 --no-pager | grep -Eo 'https://[-a-z0-9]+\.trycloudflare\.com' | tail -n1 || echo "https://<see-journalctl-droidpocket-tunnel>")
else
  echo "[5/6] Installing Tailscale (permanent free HTTPS URL)..."
  if ! command -v tailscale >/dev/null 2>&1; then
    curl -fsSL https://tailscale.com/install.sh | sh
  fi
  if ! sudo tailscale status >/dev/null 2>&1; then
    echo "  Approve this machine via the Tailscale login link below:"
    sudo tailscale up
  fi
  echo "[6/6] Publishing port 7860 with Tailscale Funnel..."
  sudo tailscale funnel --bg 7860
  DNS_NAME="$(sudo tailscale status --json | python3 -c 'import sys,json; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
  PUBLIC_BASE="https://${DNS_NAME}"
fi

GSF_ID=$(sudo docker exec droidpocket-android sh -c 'sqlite3 /data/data/com.google.android.gsf/databases/gservices.db "select value from main where name=\"android_id\";" 2>/dev/null' | tr -d '\r' || true)

echo
echo "=============================================================="
echo " DONE! Android ${ANDROID_VERSION} + Google Play is live 24/7."
echo " Paste this into DroidPocket's Cloud tab (once):"
echo
echo "   ${PUBLIC_BASE}/?token=${TOKEN}"
echo
if [ -n "$GSF_ID" ]; then
  echo " Google Play Protect GSF ID (if prompted on first sign-in):"
  echo "   ${GSF_ID} -> register once at https://www.google.com/android/uncertified/"
fi
echo "=============================================================="

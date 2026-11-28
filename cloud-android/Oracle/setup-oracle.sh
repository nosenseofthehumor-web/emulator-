#!/usr/bin/env bash
# DroidPocket cloud Android on Oracle Cloud Always Free (Ubuntu 22.04/24.04, ARM or x86)
#
# Usage (on the Oracle VM, as the default "ubuntu" user, NOT root):
#   bash setup-oracle.sh
#
# Optional settings (environment variables):
#   RES=1080x2400 DPI=420 FPS=60   screen (default 720x1600 / 320 / 60)
#   CPUS=3 MEM=16g                 limits for the Android container
#   ANDROID_VERSION=13             redroid image version (11, 12, 13, 14)
#   SPOOF=0                        don't present as a Samsung flagship (default 1)
#   ALLOWED_ORIGINS=https://your-app.vercel.app   only accept your site
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  echo "Run as a normal user (e.g. ubuntu), not root."; exit 1
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
RES="${RES:-720x1600}"
DPI="${DPI:-320}"
FPS="${FPS:-60}"
CPUS="${CPUS:-3}"
MEM="${MEM:-16g}"
ANDROID_VERSION="${ANDROID_VERSION:-13}"
SPOOF="${SPOOF:-1}"
ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-}"
W="${RES%x*}"; H="${RES#*x}"

echo "[1/6] Installing Docker, Node.js and tools..."
sudo apt-get update -y
sudo apt-get install -y curl ca-certificates openssl python3
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"; fi
if [ "$NODE_MAJOR" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "[2/6] Enabling Android binder kernel support..."
sudo apt-get install -y "linux-modules-extra-$(uname -r)" || \
  echo "  (could not install linux-modules-extra for this kernel; trying anyway)"
echo 'options binder_linux devices=binder,hwbinder,vndbinder' | sudo tee /etc/modprobe.d/redroid.conf >/dev/null
echo 'binder_linux' | sudo tee /etc/modules-load.d/redroid.conf >/dev/null
sudo modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
if ! { [ -e /dev/binder ] || [ -e /dev/binderfs/binder ] || grep -q binder /proc/filesystems; }; then
  echo "ERROR: this kernel has no binder support, so Redroid can't run."
  echo "Fix: install the generic Ubuntu kernel, reboot, and re-run this script:"
  echo "  sudo apt-get install -y linux-generic && sudo reboot"
  exit 1
fi

echo "[3/6] Starting Android ${ANDROID_VERSION} (${W}x${H}, ${DPI} dpi, ${FPS} fps)..."
SPOOF_ARGS=()
if [ "$SPOOF" = "1" ]; then
  SPOOF_ARGS=(
    ro.product.manufacturer=samsung
    ro.product.brand=samsung
    ro.product.model=SM-S928B
    ro.product.device=e3q
    ro.product.name=e3qxxx
  )
fi
sudo docker rm -f droidpocket-android >/dev/null 2>&1 || true
sudo docker run -d --name droidpocket-android \
  --restart unless-stopped \
  --privileged \
  --cpus "$CPUS" --memory "$MEM" \
  -v droidpocket-data:/data \
  -p 127.0.0.1:5555:5555 \
  "redroid/redroid:${ANDROID_VERSION}.0.0-latest" \
  androidboot.redroid_width="$W" \
  androidboot.redroid_height="$H" \
  androidboot.redroid_dpi="$DPI" \
  androidboot.redroid_fps="$FPS" \
  androidboot.redroid_gpu_mode=guest \
  "${SPOOF_ARGS[@]}"

echo "  Waiting for Android to boot..."
BOOTED=0
for i in $(seq 1 60); do
  if [ "$(sudo docker exec droidpocket-android getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
    BOOTED=1; break
  fi
  sleep 3
done
if [ "$BOOTED" -ne 1 ]; then
  echo "ERROR: Android did not finish booting. Logs:"
  sudo docker logs --tail 40 droidpocket-android || true
  exit 1
fi
sudo docker exec droidpocket-android sh -c \
  'settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0' \
  >/dev/null 2>&1 || true
echo "  Android is up."

echo "[4/6] Installing the WebSocket-to-ADB bridge (systemd service)..."
sudo mkdir -p /opt/droidpocket
if [ -f "$HERE/bridge.mjs" ]; then BRIDGE_SRC="$HERE/bridge.mjs"; else BRIDGE_SRC="$HERE/../bridge.mjs"; fi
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
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now droidpocket-bridge

echo "[5/6] Installing Tailscale (free stable HTTPS URL)..."
if ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi
if ! sudo tailscale status >/dev/null 2>&1; then
  echo "  A login link will appear below. Open it in your browser and approve this machine."
  sudo tailscale up
fi

echo "[6/6] Publishing the bridge with Tailscale Funnel..."
echo "  If it asks you to enable HTTPS/Funnel, open the link it prints, click enable, then it continues."
sudo tailscale funnel --bg 7860

DNS_NAME="$(sudo tailscale status --json | python3 -c 'import sys,json; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
echo
echo "=============================================================="
echo " DONE. Paste this into DroidPocket's Cloud tab (once):"
echo
echo "   https://${DNS_NAME}/?token=${TOKEN}"
echo
echo " Keep the token secret: it is the password to your emulator."
echo " It survives reboots; Android and the bridge start automatically."
echo "=============================================================="

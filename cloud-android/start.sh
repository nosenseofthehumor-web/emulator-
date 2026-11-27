#!/usr/bin/env bash
set -euo pipefail

echo "[1/3] Loading Android binder kernel modules (if supported by host)..."
sudo modprobe binder_linux devices="binder,hwbinder,vndbinder" || true

echo "[2/3] Starting Redroid Android 13 container on port 5555..."
docker rm -f droidpocket-android >/dev/null 2>&1 || true
docker run -d --name droidpocket-android \
  --privileged \
  -p 127.0.0.1:5555:5555 \
  redroid/redroid:13.0.0-latest \
  androidboot.redroid_width=720 \
  androidboot.redroid_height=1560 \
  androidboot.redroid_dpi=320

echo "[3/3] Starting WebSocket-to-ADB bridge on port 7860..."
echo "Make port 7860 Public in the Codespaces Ports tab, then paste wss://<your-codespace>-7860.app.github.dev into DroidPocket."
exec node "$(dirname "$0")/bridge.mjs"

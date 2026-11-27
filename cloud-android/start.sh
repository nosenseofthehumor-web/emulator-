#!/usr/bin/env bash
set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: 'docker' is not installed in this Codespace container."
  echo "Fix: Press Ctrl+Shift+P (or Cmd+Shift+P) -> select 'Codespaces: Rebuild Container' (or 'Full Rebuild Container')"
  echo "so GitHub loads .devcontainer/devcontainer.json with Docker-in-Docker enabled."
  exit 1
fi

echo "[1/3] Checking Android kernel capabilities (binder / kvm)..."
sudo modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true

HAS_BINDER=0
if [ -e /dev/binder ] || [ -e /dev/binderfs/binder ]; then
  HAS_BINDER=1
elif grep -q binder /proc/filesystems 2>/dev/null; then
  sudo mkdir -p /dev/binderfs
  if sudo mount -t binder binder /dev/binderfs 2>/dev/null; then
    HAS_BINDER=1
  fi
fi

docker rm -f droidpocket-android >/dev/null 2>&1 || true

if [ "$HAS_BINDER" -eq 1 ]; then
  echo "[2/3] Binder detected -> Starting Redroid Android 13 container on port 5555..."
  docker run -d --name droidpocket-android \
    --privileged \
    -p 127.0.0.1:5555:5555 \
    redroid/redroid:13.0.0-latest \
    androidboot.redroid_width=720 \
    androidboot.redroid_height=1560 \
    androidboot.redroid_dpi=320 \
    androidboot.redroid_gpu_mode=guest
elif [ -e /dev/kvm ]; then
  echo "[2/3] KVM detected (no binder) -> Starting Android Emulator container on port 5555..."
  docker run -d --name droidpocket-android \
    --device /dev/kvm \
    -e EMULATOR_DEVICE="Samsung Galaxy S10" \
    -e WEB_VNC=false \
    -p 127.0.0.1:5555:5555 \
    budtmo/docker-android:emulator_13.0
else
  echo "ERROR: Neither Android binder (/dev/binder) nor KVM (/dev/kvm) is exposed by this VM."
  echo "This Codespace host kernel blocks Android virtualization."
  echo "Alternatives that do work:"
  echo "  1) Connect your phone via Wireless ADB or USB in DroidPocket"
  echo "  2) Run this script on an Oracle Cloud Always-Free ARM VM or local WSL2/Linux PC"
  exit 1
fi

echo "[3/3] Starting WebSocket-to-ADB bridge on port 7860..."
echo "Wait ~30s for Android to finish booting, ensure port 7860 Visibility is Public,"
echo "then paste your forwarded https://...-7860.app.github.dev URL into DroidPocket."
exec node "$(dirname "$0")/bridge.mjs"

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

ANDROID_VERSION="${ANDROID_VERSION:-15}"

if [ "$HAS_BINDER" -eq 1 ]; then
  echo "[2/3] Binder detected -> Starting Redroid Android ${ANDROID_VERSION} container on port 5555..."
  docker run -d --name droidpocket-android \
    --privileged \
    -p 127.0.0.1:5555:5555 \
    "redroid/redroid:${ANDROID_VERSION}.0.0-latest" \
    androidboot.redroid_width=720 \
    androidboot.redroid_height=1560 \
    androidboot.redroid_dpi=320 \
    androidboot.redroid_gpu_mode=guest
elif [ -e /dev/kvm ]; then
  ANDROID_IMAGE="${ANDROID_IMAGE:-budtmo/docker-android:emulator_${ANDROID_VERSION}.0}"
  echo "[2/3] KVM detected -> Starting headless Android ${ANDROID_VERSION} Emulator (${ANDROID_IMAGE}) on port 5555..."
  docker run -d --name droidpocket-android \
    --privileged \
    --device /dev/kvm \
    --shm-size=1g \
    --entrypoint /bin/bash \
    -p 127.0.0.1:5555:5555 \
    "$ANDROID_IMAGE" \
    -lc '
      set -e
      sudo chown 1300:1301 /dev/kvm 2>/dev/null || true
      SYS_IMG=$(find /opt/android/system-images -mindepth 3 -maxdepth 3 -type d | head -n1 | sed "s|/opt/android/||; s|/|;|g")
      echo "Using system image: $SYS_IMG"
      echo "no" | avdmanager create avd -f -n droidpocket -k "$SYS_IMG"
      CFG="/home/androidusr/.android/avd/droidpocket.avd/config.ini"
      if [ -f "$CFG" ]; then
        cat >> "$CFG" <<EOF
hw.lcd.width=720
hw.lcd.height=1520
hw.lcd.density=320
hw.ramSize=3072
hw.keyboard=yes
disk.dataPartition.size=6144M
EOF
      fi
      CONTAINER_IP=$(hostname -i | cut -d" " -f1)
      socat tcp-listen:5555,bind="$CONTAINER_IP",reuseaddr,fork tcp:127.0.0.1:5555 &
      exec emulator @droidpocket -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 -cores 3 -accel on -ports 5554,5555
    '

  echo "Waiting for Android ${ANDROID_VERSION} to finish booting (usually 45-110s)..."
  for i in $(seq 1 55); do
    adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true
    BOOTED=$(timeout 3 adb -s 127.0.0.1:5555 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
    if [ "$BOOTED" = "1" ]; then
      echo "  Android ${ANDROID_VERSION} booted (READY)!"
      timeout 5 adb -s 127.0.0.1:5555 shell "settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS" >/dev/null 2>&1 || true
      break
    fi
    echo "  Booting Android ${ANDROID_VERSION} ($i/55)..."
    sleep 4
  done
  adb kill-server >/dev/null 2>&1 || true
else
  echo "ERROR: Neither Android binder (/dev/binder) nor KVM (/dev/kvm) is exposed by this VM."
  echo "This Codespace host kernel blocks Android virtualization."
  echo "Alternatives that do work:"
  echo "  1) Connect your phone via Wireless ADB or USB in DroidPocket"
  echo "  2) Run this script on an Oracle Cloud Always-Free ARM VM or local WSL2/Linux PC"
  exit 1
fi

echo "[3/3] Starting WebSocket-to-ADB bridge on port 7860..."
pkill -f "cloud-android/bridge.mjs" 2>/dev/null || true
echo "Ensure port 7860 Visibility is Public (Protocol: HTTP),"
echo "then paste your forwarded https://...-7860.app.github.dev URL into DroidPocket."
exec node "$(dirname "$0")/bridge.mjs"

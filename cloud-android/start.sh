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
  BASE_IMAGE="${ANDROID_IMAGE:-budtmo/docker-android:emulator_13.0}"
  TARGET_API="${ANDROID_API:-35}"
  echo "[2/3] KVM detected -> Starting headless Android 15 (API ${TARGET_API}) Emulator on port 5555..."
  docker run -d --name droidpocket-android \
    --privileged \
    --device /dev/kvm \
    --shm-size=1g \
    --entrypoint /bin/bash \
    -v droidpocket-sysimg35:/opt/android/system-images/android-35 \
    -p 127.0.0.1:5555:5555 \
    -e TARGET_API="$TARGET_API" \
    "$BASE_IMAGE" \
    -lc '
      set -e
      sudo chown 1300:1301 /dev/kvm 2>/dev/null || true
      sudo mkdir -p "/opt/android/system-images/android-${TARGET_API}" /opt/android/licenses /opt/android/temp
      sudo chown -R 1300:1301 /opt/android/system-images /opt/android/licenses /opt/android/temp
      if [ ! -f "/opt/android/system-images/android-${TARGET_API}/google_apis/x86_64/system.img" ]; then
        rm -rf "/opt/android/system-images/android-${TARGET_API:?}/"* 2>/dev/null || true
        echo "Downloading Android 15 (API ${TARGET_API}) system image via sdkmanager (first run only)..."
        yes | sdkmanager --sdk_root=/opt/android --licenses >/dev/null 2>&1 || true
        sdkmanager --sdk_root=/opt/android "system-images;android-${TARGET_API};google_apis;x86_64" || true
      fi
      SYS_IMG=$(find /opt/android/system-images -name "system.img" | sort -r | head -n1 | xargs -r dirname | sed "s|/opt/android/||; s|/|;|g")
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
disk.dataPartition.size=4096M
EOF
      fi
      CONTAINER_IP=$(hostname -i | cut -d" " -f1)
      socat tcp-listen:5555,bind="$CONTAINER_IP",reuseaddr,fork tcp:127.0.0.1:5555 &
      exec emulator @droidpocket -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 -cores 3 -accel on -ports 5554,5555
    '

  echo "Waiting for Android 15 to download (first time) and boot..."
  for i in $(seq 1 120); do
    adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true
    BOOTED=$(timeout 3 adb -s 127.0.0.1:5555 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
    if [ "$BOOTED" = "1" ]; then
      echo "  Android 15 booted (READY)!"
      timeout 5 adb -s 127.0.0.1:5555 shell "settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS" >/dev/null 2>&1 || true
      break
    fi
    LAST_LOG=$(docker logs --tail 1 droidpocket-android 2>/dev/null | tr -d '\r' || true)
    echo "  [$i/120] ${LAST_LOG:-booting...}"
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

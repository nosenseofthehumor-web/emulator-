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

echo "[0/3] DroidPocket Cloud Android launcher (v6) - checking Docker..."
docker rm -f droidpocket-android >/dev/null 2>&1 || true
docker volume rm -f droidpocket-sysimg35 >/dev/null 2>&1 || true
docker image prune -f >/dev/null 2>&1 || true

ANDROID_VERSION="${ANDROID_VERSION:-13}"
USE_PLAYSTORE="${USE_PLAYSTORE:-1}"

if [ "$HAS_BINDER" -eq 1 ]; then
  echo "[2/3] Binder detected -> Starting Redroid Android ${ANDROID_VERSION} container on port 5555..."
  docker run -d --name droidpocket-android \
    --privileged \
    -v droidpocket-data:/data \
    -p 127.0.0.1:5555:5555 \
    "redroid/redroid:${ANDROID_VERSION}.0.0-latest" \
    androidboot.redroid_width=720 \
    androidboot.redroid_height=1560 \
    androidboot.redroid_dpi=320 \
    androidboot.redroid_fps=60 \
    androidboot.redroid_gpu_mode=guest
elif [ -e /dev/kvm ]; then
  BASE_IMAGE="${ANDROID_IMAGE:-budtmo/docker-android:emulator_13.0}"
  HOST_CORES=$(nproc 2>/dev/null || echo 2)
  EMU_CORES=$(( HOST_CORES > 4 ? HOST_CORES - 1 : HOST_CORES ))
  EMU_RAM="${EMU_RAM:-3584}"
  echo "[2/3] KVM detected -> Starting headless Android Emulator with Google Play ($BASE_IMAGE, ${EMU_CORES} cores, ${EMU_RAM}MB RAM)..."
  docker run -d --name droidpocket-android \
    --privileged \
    --device /dev/kvm \
    --shm-size=1g \
    --entrypoint /bin/bash \
    -v droidpocket-playstore33:/opt/android/system-images/android-33/google_apis_playstore \
    -v droidpocket-avd:/home/androidusr/.android/avd \
    -p 127.0.0.1:5555:5555 \
    -e EMU_CORES="$EMU_CORES" \
    -e EMU_RAM="$EMU_RAM" \
    -e USE_PLAYSTORE="$USE_PLAYSTORE" \
    "$BASE_IMAGE" \
    -lc '
      set -e
      sudo chown 1300:1301 /dev/kvm 2>/dev/null || true
      PLAY_DIR="/opt/android/system-images/android-33/google_apis_playstore"
      sudo mkdir -p "$PLAY_DIR" /opt/android/licenses /opt/android/temp
      sudo chown -R 1300:1301 "$PLAY_DIR" /opt/android/licenses /opt/android/temp
      if [ "$USE_PLAYSTORE" = "1" ] && [ ! -f "$PLAY_DIR/x86_64/system.img" ]; then
        rm -rf "${PLAY_DIR:?}/"* /opt/android/temp/* 2>/dev/null || true
        FREE_MB=$(df -m /opt/android | awk "NR==2 {print \$4}")
        if [ "${FREE_MB:-0}" -ge 6500 ]; then
          echo "Downloading Google Play Store system image (android-33;google_apis_playstore;x86_64, first run only)..."
          yes | sdkmanager --sdk_root=/opt/android --licenses >/dev/null 2>&1 || true
          sdkmanager --sdk_root=/opt/android "system-images;android-33;google_apis_playstore;x86_64" || true
          rm -rf /opt/android/temp/* /opt/android/.downloadIntermediates/* 2>/dev/null || true
        else
          echo "Skipping Play Store image download (only ${FREE_MB}MB free; need 6500MB). Using built-in Google APIs image."
        fi
        if [ ! -f "$PLAY_DIR/x86_64/system.img" ]; then
          rm -rf "${PLAY_DIR:?}/"* 2>/dev/null || true
        fi
      fi
      SYS_IMG=$(find /opt/android/system-images -name "system.img" | sort -r | head -n1 | xargs -r dirname | sed "s|/opt/android/||; s|/|;|g")
      echo "Using system image: $SYS_IMG"
      AVD_HOME="/home/androidusr/.android/avd"
      sudo mkdir -p "$AVD_HOME"
      sudo chown -R 1300:1301 /home/androidusr/.android 2>/dev/null || true
      CFG="$AVD_HOME/droidpocket.avd/config.ini"
      NEW_AVD=0
      if [ ! -f "$CFG" ]; then
        echo "no" | avdmanager create avd -f -n droidpocket -k "$SYS_IMG"
        NEW_AVD=1
      fi
      if [ "$NEW_AVD" = "1" ] && [ -f "$CFG" ]; then
        sed -i "/^hw\.lcd\./d; /^hw\.ramSize=/d; /^hw\.keyboard=/d; /^disk\.dataPartition\.size=/d; /^sdcard\.size=/d; /^PlayStore\.enabled=/d" "$CFG"
        cat >> "$CFG" <<EOF
hw.lcd.width=720
hw.lcd.height=1520
hw.lcd.density=320
hw.ramSize=${EMU_RAM}
hw.keyboard=yes
PlayStore.enabled=true
disk.dataPartition.size=3072M
sdcard.size=256M
EOF
        echo "AVD created: $SYS_IMG | $(grep disk.dataPartition.size "$CFG")"
      else
        echo "Reusing saved emulator (your apps and data are kept)."
      fi
      # A run that was killed (Codespace stop / rebuild) leaves lock files in the saved volume, and the
      # emulator then refuses to start ("multiple emulators with the same AVD"). Only one copy ever runs
      # here (the old container is removed first), so clearing stale locks is safe.
      find "$AVD_HOME" -name "*.lock" -exec rm -rf {} + 2>/dev/null || true
      SNAP_NAME="droidpocket_boot"
      SNAP_DIR="$AVD_HOME/droidpocket.avd/snapshots/$SNAP_NAME"
      if [ -f "$AVD_HOME/snapshot_ok" ] && [ -d "$SNAP_DIR" ]; then
        echo "Fast boot: restoring saved snapshot."
        SNAP_ARGS="-snapshot $SNAP_NAME -no-snapshot-save"
      else
        rm -rf "$SNAP_DIR" "$AVD_HOME/snapshot_ok" 2>/dev/null || true
        echo "Cold boot (a snapshot is saved afterwards, so later starts are faster)."
        SNAP_ARGS="-no-snapshot-load -no-snapshot-save"
      fi
      CONTAINER_IP=$(hostname -i | cut -d" " -f1)
      socat tcp-listen:5555,bind="$CONTAINER_IP",reuseaddr,fork tcp:127.0.0.1:5555 &
      exec emulator @droidpocket -no-window -no-audio -no-boot-anim $SNAP_ARGS -gpu swiftshader_indirect -memory "${EMU_RAM}" -cores "${EMU_CORES}" -accel on -ports 5554,5555
    '

  echo "Waiting for Android to boot (first Play Store run downloads ~1.3GB once)..."
  for i in $(seq 1 120); do
    if ! docker ps --format '{{.Names}}' | grep -qx droidpocket-android; then
      echo "ERROR: droidpocket-android exited unexpectedly. Container logs:"
      docker logs --tail 30 droidpocket-android 2>/dev/null || true
      exit 1
    fi
    adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true
    BOOTED=$(timeout 3 adb -s 127.0.0.1:5555 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
    if [ "$BOOTED" = "1" ]; then
      echo "  Android booted (READY)!"
      timeout 6 adb -s 127.0.0.1:5555 shell "settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put global hide_error_dialogs 1; settings put secure anr_show_background 0; cmd power set-fixed-performance-mode-enabled true 2>/dev/null || true; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS" >/dev/null 2>&1 || true
      if ! docker exec droidpocket-android test -f /home/androidusr/.android/avd/snapshot_ok 2>/dev/null; then
        echo "  Saving a fast-boot snapshot (one time, about a minute)..."
        sleep 20
        SNAP_OUT=$(timeout 240 docker exec droidpocket-android bash -lc 'ADB=$(command -v adb || echo /opt/android/platform-tools/adb); $ADB -s emulator-5554 emu avd snapshot save droidpocket_boot' 2>&1 || true)
        if echo "$SNAP_OUT" | grep -q "^OK"; then
          docker exec droidpocket-android touch /home/androidusr/.android/avd/snapshot_ok >/dev/null 2>&1 || true
          echo "  Snapshot saved. Later starts will be much faster."
        else
          echo "  Could not save a snapshot (${SNAP_OUT:-no output}). Next start will cold boot as before."
        fi
      fi
      break
    fi
    LAST_LOG=$(docker logs --tail 1 droidpocket-android 2>/dev/null | tr -d '\r' || true)
    echo "  [$i/120] ${LAST_LOG:-booting...}"
    sleep 3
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

#!/usr/bin/env bash
# DroidPocket Fast Cloud Android 16 Launcher (with Google Play Store support)
# Works on:
#   - GitHub Actions ubuntu-24.04 KVM Runner (.github/workflows/cloud-android.yml — free, no card)
#   - GitHub Codespaces (KVM native -> Android 16 API 36 + Official Certified Google Play Store)
#   - Oracle Cloud Always-Free ARM64 / Linux Binder hosts (Redroid Android 16 + MindTheGapps Play Store)
#   - DevPod, WSL2, or any Linux KVM host
set -Eeuo pipefail
trap 'rc=$?; if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ "$rc" -ne 0 ]; then echo "::error title=droidpocket-line::start.sh failed at line $LINENO (exit $rc): $BASH_COMMAND"; fi' ERR

HERE="$(cd "$(dirname "$0")" && pwd)"
ARCH="$(uname -m)"

ANDROID_VERSION="${ANDROID_VERSION:-16}"
ANDROID_API="${ANDROID_API:-36}"
USE_PLAYSTORE="${USE_PLAYSTORE:-1}"
# The AVD's *physical* panel is what SwiftShader clears, composites and blits
# every frame; `wm size` only changes what apps draw into it. With a 720x1560
# panel and no GPU, that is 1.12 MP of host-side software rasterisation per frame
# no matter how small the streamed video is -- which matches the ~34 ms per frame
# cost that no resolution change moved. Default to the panel we actually stream.
EMU_WIDTH="${EMU_WIDTH:-360}"
EMU_HEIGHT="${EMU_HEIGHT:-800}"
EMU_DPI="${EMU_DPI:-160}"
FPS="${FPS:-60}"

echo "=================================================================="
echo " DroidPocket Cloud Android ${ANDROID_VERSION} (Play Store: ${USE_PLAYSTORE}, Arch: ${ARCH})"
echo "=================================================================="

# Detect kernel capabilities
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

HAS_KVM=0
if [ -e /dev/kvm ]; then
  if [ ! -r /dev/kvm ] || [ ! -w /dev/kvm ]; then
    echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules >/dev/null 2>&1 || true
    sudo udevadm control --reload-rules >/dev/null 2>&1 || true
    sudo udevadm trigger --name-match=kvm >/dev/null 2>&1 || true
    sudo chmod 666 /dev/kvm 2>/dev/null || true
  fi
  if [ -r /dev/kvm ] && [ -w /dev/kvm ]; then
    HAS_KVM=1
  fi
fi

apply_fast_android_settings() {
  local ADB_BIN="$1"
  local SERIAL="$2"
  timeout 10 "$ADB_BIN" -s "$SERIAL" shell '
    settings put global window_animation_scale 0
    settings put global transition_animation_scale 0
    settings put global animator_duration_scale 0
    settings put global hide_error_dialogs 1
    settings put secure anr_show_background 0
    settings put system screen_off_timeout 2147483647
    svc power stayon true 2>/dev/null || true
    cmd power set-fixed-performance-mode-enabled true 2>/dev/null || true
    cmd device_config set_sync_disabled_for_tests persistent 2>/dev/null || true
    cmd device_config put activity_manager max_cached_processes 24 2>/dev/null || true
    am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
  ' >/dev/null 2>&1 || true
}

# Runtime tuning that is cheap and safe to re-apply on every boot, including a
# Quickboot restore (the seal-time snapshot may predate these values).
apply_runtime_tuning() {
  local ADB_BIN="$1"
  local SERIAL="$2"
  # There is no GPU on the CI runner: every pixel is drawn by SwiftShader on the
  # vCPU, and then encoded by a software H.264 encoder. 1080x2400 is ~2.3x the
  # pixels of 720x1600 for no visible benefit at 720p streaming.
  # Reset any display override inherited from the snapshot or a previous
  # session. The AVD's own geometry is now the small panel we actually stream, so
  # an override would only re-expand it.
  timeout 10 "$ADB_BIN" -s "$SERIAL" shell '
    wm size reset 2>/dev/null || true
    wm density reset 2>/dev/null || true
    cmd media_session volume --stream 3 --set 15 2>/dev/null || true
    media volume --stream 3 --set 15 2>/dev/null || true
    settings put system volume_music 15 2>/dev/null || true
    settings put system volume_alarm 15 2>/dev/null || true
  ' >/dev/null 2>&1 || true
  if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
    local DISPLAY_NOW
    DISPLAY_NOW="$(timeout 5 "$ADB_BIN" -s "$SERIAL" shell wm size 2>/dev/null | tr -d '\r' | tr '\n' ' ' || true)"
    echo "::notice title=droidpocket-display::${DISPLAY_NOW:-wm size unavailable}"
  fi
}

start_kvm_android16() {
  echo "[1/3] Preparing native KVM Android ${ANDROID_VERSION} (API ${ANDROID_API}) + Google Play Store..."

  # Stop any previous emulator or Redroid container cleanly
  pkill -f "qemu-system-" 2>/dev/null || true
  pkill -f "emulator @droidpocket" 2>/dev/null || true
  if command -v docker >/dev/null 2>&1; then
    docker rm -f droidpocket-android >/dev/null 2>&1 || true
  fi

  # Ensure Java 17+ and headless emulator libraries are present
  if ! command -v java >/dev/null 2>&1 || ! command -v unzip >/dev/null 2>&1; then
    echo "  Installing OpenJDK & emulator host dependencies..."
    sudo apt-get update -y >/dev/null
    sudo apt-get install -y --no-install-recommends \
      openjdk-21-jre-headless android-tools-adb curl unzip ca-certificates \
      libpulse0 libnss3 libxcb1 libx11-6 libxcomposite1 libxcursor1 \
      libxdamage1 libxext6 libxfixes3 libxi6 libxrender1 libxtst6 libgl1 libegl1 \
      libasound2t64 2>/dev/null || \
    sudo apt-get install -y --no-install-recommends \
      default-jre-headless android-tools-adb curl unzip ca-certificates \
      libpulse0 libnss3 libxcb1 libx11-6 libxcomposite1 libxcursor1 \
      libxdamage1 libxext6 libxfixes3 libxi6 libxrender1 libxtst6 libgl1 libegl1 \
      libasound2
  fi

  # Choose persistent user-owned storage path (zero root chown overhead, clean single-dir caching)
  SDK_BASE="$HOME/.droidpocket-android"
  if [ -d /workspaces ] && [ -w /workspaces ]; then
    HOME_FREE=$(df -Pm "$HOME" 2>/dev/null | awk 'NR==2 {print $4}')
    WS_FREE=$(df -Pm /workspaces 2>/dev/null | awk 'NR==2 {print $4}')
    if [ "${WS_FREE:-0}" -gt "$(( ${HOME_FREE:-0} + 2048 ))" ]; then
      SDK_BASE="/workspaces/.droidpocket-android"
    fi
  fi

  if [ "${ANDROID_SDK_ROOT:-}" = "/usr/local/lib/android/sdk" ]; then
    export ANDROID_SDK_ROOT="$SDK_BASE/sdk"
  else
    export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$SDK_BASE/sdk}"
  fi
  export ANDROID_HOME="$ANDROID_SDK_ROOT"
  export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$SDK_BASE/avd}"
  export PATH="$ANDROID_SDK_ROOT/platform-tools:$ANDROID_SDK_ROOT/emulator:$PATH"
  if [ -n "${GITHUB_PATH:-}" ]; then
    echo "$ANDROID_SDK_ROOT/platform-tools" >> "$GITHUB_PATH"
    echo "$ANDROID_SDK_ROOT/emulator" >> "$GITHUB_PATH"
  fi
  mkdir -p "$ANDROID_SDK_ROOT/cmdline-tools" "$ANDROID_AVD_HOME" "$SDK_BASE/logs" "$SDK_BASE/bin"

  SDKMANAGER="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
  AVDMANAGER="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager"
  ensure_cmdline_tools() {
    if [ ! -x "$SDKMANAGER" ] && [ -x /usr/local/lib/android/sdk/cmdline-tools/latest/bin/sdkmanager ]; then
      rm -rf "$ANDROID_SDK_ROOT/cmdline-tools/latest"
      cp -R /usr/local/lib/android/sdk/cmdline-tools/latest "$ANDROID_SDK_ROOT/cmdline-tools/latest"
    fi
  }

  INSTALLED_IMG=$(find "$ANDROID_SDK_ROOT/system-images" -maxdepth 4 -name "system.img" 2>/dev/null | grep "android-${ANDROID_API}" | sort -r | head -n1 || true)
  if [ -n "$INSTALLED_IMG" ]; then
    SYS_PKG=$(dirname "$INSTALLED_IMG" | sed "s|$ANDROID_SDK_ROOT/||; s|/|;|g")
    echo "  Found cached Android ${ANDROID_VERSION} system image: $SYS_PKG"
    if [ ! -f "$ANDROID_SDK_ROOT/emulator/.droidpocket_a${ANDROID_API}_emu_ok" ]; then
      echo "  Ensuring latest Android ${ANDROID_VERSION}-compatible emulator & platform-tools..."
      ensure_cmdline_tools
      (yes || true) | "$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" --licenses >/dev/null 2>&1 || true
      (yes || true) | "$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" "platform-tools" "emulator"
    fi
  else
    ensure_cmdline_tools
    if [ ! -x "$SDKMANAGER" ]; then
      echo "  Downloading lightweight official Google Android Command-Line Tools..."
      TMP_ZIP="$(mktemp /tmp/cmdline-tools.XXXXXX.zip)"
      curl -fsSL "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip" -o "$TMP_ZIP"
      rm -rf "$ANDROID_SDK_ROOT/cmdline-tools/latest" "$ANDROID_SDK_ROOT/cmdline-tools/cmdline-tools"
      unzip -q "$TMP_ZIP" -d "$ANDROID_SDK_ROOT/cmdline-tools"
      mv "$ANDROID_SDK_ROOT/cmdline-tools/cmdline-tools" "$ANDROID_SDK_ROOT/cmdline-tools/latest"
      rm -f "$TMP_ZIP"
    fi
    (yes || true) | "$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" --licenses >/dev/null 2>&1 || true

    echo "  Resolving official Android ${ANDROID_VERSION} (API ${ANDROID_API}) Google Play system image..."
    CPU_ABI="x86_64"
    [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ] && CPU_ABI="arm64-v8a"
    AVAILABLE=$("$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" --list 2>/dev/null | awk '{print $1}' | grep "^system-images;" || true)

    SYS_PKG=""
    if [ "$USE_PLAYSTORE" = "1" ]; then
      for candidate in \
        "system-images;android-${ANDROID_API};google_apis_playstore;${CPU_ABI}" \
        $(echo "$AVAILABLE" | grep -E "^system-images;android-${ANDROID_API}(\.[0-9]+)?;google_apis_playstore;${CPU_ABI}$" | sort -r) \
        "system-images;android-35;google_apis_playstore;${CPU_ABI}"; do
        if echo "$AVAILABLE" | grep -qx "$candidate"; then
          SYS_PKG="$candidate"
          break
        fi
      done
    fi
    if [ -z "$SYS_PKG" ]; then
      for candidate in \
        "system-images;android-${ANDROID_API};google_apis;${CPU_ABI}" \
        "system-images;android-35;google_apis;${CPU_ABI}"; do
        if echo "$AVAILABLE" | grep -qx "$candidate"; then
          SYS_PKG="$candidate"
          break
        fi
      done
    fi
    SYS_PKG="${SYS_PKG:-system-images;android-${ANDROID_API};google_apis_playstore;${CPU_ABI}}"

    echo "  Installing latest emulator, platform-tools & $SYS_PKG (first run only, cached afterwards)..."
    (yes || true) | "$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" "platform-tools" "emulator" "$SYS_PKG"
    (yes || true) | "$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" --licenses >/dev/null 2>&1 || true
    rm -rf "$ANDROID_SDK_ROOT/.temp" "$ANDROID_SDK_ROOT/.downloadIntermediates" 2>/dev/null || true
  fi
  touch "$ANDROID_SDK_ROOT/emulator/.droidpocket_a${ANDROID_API}_emu_ok" 2>/dev/null || true

  ADB_BIN="$ANDROID_SDK_ROOT/platform-tools/adb"
  [ -x "$ADB_BIN" ] || ADB_BIN="$(command -v adb)"
  EMU_BIN="$ANDROID_SDK_ROOT/emulator/emulator"

  AVD_NAME="droidpocket_a${ANDROID_API}"
  AVD_DIR="$ANDROID_AVD_HOME/${AVD_NAME}.avd"
  CFG="$AVD_DIR/config.ini"

  HOST_CORES=$(nproc 2>/dev/null || echo 2)
  HOST_RAM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 7800)
  if [ -z "${EMU_RAM:-}" ]; then
    if [ "$HOST_RAM_MB" -ge 7000 ]; then
      EMU_RAM=4096
    else
      EMU_RAM=3072
    fi
  fi
  EMU_CORES="${EMU_CORES:-$HOST_CORES}"

  SNAP_NAME="droidpocket_fastboot"
  SNAP_DIR="$AVD_DIR/snapshots/$SNAP_NAME"

  if [ ! -f "$CFG" ]; then
    echo "  Creating Pixel / Android ${ANDROID_VERSION} AVD ($SYS_PKG)..."
    ensure_cmdline_tools
    echo "no" | "$AVDMANAGER" create avd --force -n "$AVD_NAME" --package "$SYS_PKG" --device "pixel_7" --sdcard "512M" 2>/dev/null || \
      echo "no" | "$AVDMANAGER" create avd --force -n "$AVD_NAME" --package "$SYS_PKG" --sdcard "512M"
  fi

  # Tune AVD hardware profile on cold boot; keep config.ini untouched on snapshot restore so QEMU snapshot hash matches
  if [ "${BUILD_CLEAN_SNAPSHOT_ONLY:-0}" = "1" ] || [ ! -f "$ANDROID_AVD_HOME/snapshot_${AVD_NAME}_ok" ] || [ ! -d "$SNAP_DIR" ]; then
    sed -i '/^hw\.lcd\./d; /^hw\.ramSize=/d; /^hw\.cpu\.ncore=/d; /^hw\.keyboard=/d; /^disk\.dataPartition\.size=/d; /^PlayStore\.enabled=/d; /^showDeviceFrame=/d' "$CFG"
    PLAY_FLAG="false"
    echo "$SYS_PKG" | grep -q "playstore" && PLAY_FLAG="true"
    cat >> "$CFG" <<EOF
PlayStore.enabled=${PLAY_FLAG}
hw.lcd.width=${EMU_WIDTH}
hw.lcd.height=${EMU_HEIGHT}
hw.lcd.density=${EMU_DPI}
hw.ramSize=${EMU_RAM}
hw.cpu.ncore=${EMU_CORES}
hw.keyboard=yes
disk.dataPartition.size=4096M
showDeviceFrame=no
EOF
  fi

  # Clear stale locks left behind when a Codespace/VM stops mid-session
  find "$ANDROID_AVD_HOME" -name "*.lock" -exec rm -rf {} + 2>/dev/null || true

  RESTORING_SNAP=0
  if [ "${BUILD_CLEAN_SNAPSHOT_ONLY:-0}" != "1" ] && [ -f "$ANDROID_AVD_HOME/snapshot_${AVD_NAME}_ok" ] && [ -d "$SNAP_DIR" ]; then
    echo "[2/3] Instant Fast-Boot: restoring settled Android ${ANDROID_VERSION} RAM snapshot (${EMU_CORES} vCPU, ${EMU_RAM} MB RAM)..."
    SNAP_ARGS="-snapshot $SNAP_NAME -no-snapshot-save"
    RESTORING_SNAP=1
  elif [ "${SAVE_SNAPSHOT:-1}" = "1" ] || [ "${BUILD_CLEAN_SNAPSHOT_ONLY:-0}" = "1" ]; then
    rm -rf "$SNAP_DIR" "$ANDROID_AVD_HOME/snapshot_${AVD_NAME}_ok" 2>/dev/null || true
    echo "[2/3] Cold Booting Android ${ANDROID_VERSION} to build reusable Quickboot snapshot (${EMU_CORES} vCPU, ${EMU_RAM} MB RAM)..."
    SNAP_ARGS="-no-snapshot-load -no-snapshot-save"
  else
    echo "[2/3] Cold Booting Android ${ANDROID_VERSION} (${EMU_CORES} vCPU, ${EMU_RAM} MB RAM)..."
    SNAP_ARGS="-no-snapshot"
  fi

  # Use swiftshader_indirect on headless cloud VMs without a DRI render node; swangle_indirect when GPU node exists
  if [ -z "${EMU_GPU:-}" ]; then
    if [ -e /dev/dri/renderD128 ]; then
      GPU_MODE="swangle_indirect"
    else
      GPU_MODE="swiftshader_indirect"
    fi
  else
    GPU_MODE="$EMU_GPU"
  fi

  EMU_LOG="$SDK_BASE/logs/emulator.log"
  : > "$EMU_LOG"
  # CRITICAL for Quickboot: the host adb key must be the SAME key that was
  # authorized inside the sealed snapshot. Keep it inside the cached SDK base
  # (instead of the ephemeral $HOME/.android) and symlink $HOME/.android to it,
  # otherwise every run generates a fresh key and the restored guest shows
  # "emulator-5554 unauthorized" forever.
  ADB_KEY_HOME="$SDK_BASE/android_home"
  mkdir -p "$ADB_KEY_HOME"
  if [ ! -L "$HOME/.android" ]; then
    if [ -d "$HOME/.android" ] && [ ! -f "$ADB_KEY_HOME/adbkey" ]; then
      cp -f "$HOME/.android/adbkey" "$ADB_KEY_HOME/adbkey" 2>/dev/null || true
      cp -f "$HOME/.android/adbkey.pub" "$ADB_KEY_HOME/adbkey.pub" 2>/dev/null || true
    fi
    rm -rf "$HOME/.android"
    ln -sfn "$ADB_KEY_HOME" "$HOME/.android"
  fi
  if [ ! -f "$ADB_KEY_HOME/adbkey" ]; then
    "$ADB_BIN" keygen "$ADB_KEY_HOME/adbkey" >/dev/null 2>&1 || true
  fi
  export ADB_VENDOR_KEYS="$ADB_KEY_HOME/adbkey"
  "$ADB_BIN" start-server >/dev/null 2>&1 || true

  launch_emu() {
    local gpu="$1"
    env -u RUNNER_TRACKING_ID nohup "$EMU_BIN" \
      -port 5554 \
      -avd "$AVD_NAME" \
      -no-window \
      -no-audio \
      -no-boot-anim \
      -no-metrics \
      -no-passive-gps \
      -camera-back none \
      -camera-front none \
      -skip-adb-auth \
      $SNAP_ARGS \
      -gpu "$gpu" \
      -memory "$EMU_RAM" \
      -cores "$EMU_CORES" \
      -accel on \
      -prop ro.product.model="Pixel 7" \
      -prop ro.product.device=panther \
      -prop ro.product.name=panther \
      -prop ro.product.brand=google \
      -prop ro.product.manufacturer=Google \
      -prop ro.build.product=panther \
      -prop ro.hardware=panther \
      -prop ro.build.fingerprint="google/panther/panther:16/BE2A.250530.026.D1/13818094:user/release-keys" \
      </dev/null >> "$EMU_LOG" 2>&1 &
    EMU_PID=$!
  }

  launch_emu "$GPU_MODE"
  sleep 1
  if ! kill -0 "$EMU_PID" 2>/dev/null && [ "$GPU_MODE" != "swiftshader_indirect" ]; then
    echo "  GPU mode '$GPU_MODE' exited early; retrying with 'swiftshader_indirect'..."
    find "$ANDROID_AVD_HOME" -name "*.lock" -exec rm -rf {} + 2>/dev/null || true
    launch_emu "swiftshader_indirect"
  fi

  if [ "$RESTORING_SNAP" -eq 1 ]; then
    # A Quickboot restore brings guest adbd back up holding sockets from the
    # *previous* run's adb server, so the fresh host adb server sees the device
    # as "offline" forever and every `getprop` returns empty. React to the
    # emulator's own "Successfully loaded snapshot" line, then force a
    # re-handshake instead of blindly burning the boot budget.
    for _ in $(seq 1 120); do
      grep -q "Successfully loaded snapshot" "$EMU_LOG" 2>/dev/null && break
      kill -0 "$EMU_PID" 2>/dev/null || break
      sleep 0.5
    done
    LOAD_SEC="$(grep -o 'loaded snapshot .* using [0-9]* ms' "$EMU_LOG" 2>/dev/null | tail -1 || true)"
    echo "  Snapshot load: ${LOAD_SEC:-not reported}"
    for _ in $(seq 1 20); do
      [ "$("$ADB_BIN" -s emulator-5554 get-state 2>/dev/null | tr -d '\r\n' || true)" = "device" ] && break
      "$ADB_BIN" reconnect offline >/dev/null 2>&1 || true
      sleep 1
    done
  fi

  echo "  Waiting for Android ${ANDROID_VERSION} to become ready..."
  BOOTED=0
  MAX_ITERS=160
  SLEEP_SEC="2"
  if [ "$RESTORING_SNAP" -eq 1 ]; then
    MAX_ITERS=180
    SLEEP_SEC="0.5"
  fi
  for i in $(seq 1 "$MAX_ITERS"); do
    if ! kill -0 "$EMU_PID" 2>/dev/null; then
      echo "ERROR: Android emulator exited unexpectedly. Last logs:"
      tail -n 50 "$EMU_LOG" || true
      [ "${GITHUB_ACTIONS:-}" = "true" ] && echo "::error title=droidpocket-boot::Emulator exited early: $(tail -n 3 "$EMU_LOG" | tr '\n' ' ')"
      exit 1
    fi
    STATE=$(timeout 3 "$ADB_BIN" -s emulator-5554 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r\n ' || true)
    if [ "$STATE" = "1" ]; then
      BOOTED=1
      break
    fi
    if [ $(( i % 6 )) -eq 0 ] && [ "$RESTORING_SNAP" -eq 1 ]; then
      "$ADB_BIN" reconnect offline >/dev/null 2>&1 || true
    fi
    if [ $(( i % 8 )) -eq 1 ]; then
      echo "  [$i/$MAX_ITERS] booting Android ${ANDROID_VERSION}..."
    fi
    sleep "$SLEEP_SEC"
  done

  if [ "$BOOTED" -ne 1 ]; then
    echo "ERROR: Android did not finish booting in time. ADB devices & last emulator logs:"
    "$ADB_BIN" devices -l || true
    tail -n 60 "$EMU_LOG" || true
    ADB_LIST="$("$ADB_BIN" devices | tr '\n' ';' || true)"
    [ "${GITHUB_ACTIONS:-}" = "true" ] && echo "::error title=droidpocket-boot::Boot timeout. adb=${ADB_LIST} log=$(tail -n 3 "$EMU_LOG" | tr '\n' ' ')"
    exit 1
  fi

  SERIAL="emulator-5554"
  if [ "$RESTORING_SNAP" -eq 0 ]; then
    # Wait for boot animation & System UI to settle cleanly before tuning or saving snapshot
    for _ in $(seq 1 20); do
      ANIM=$(timeout 3 "$ADB_BIN" -s "$SERIAL" shell getprop init.svc.bootanim 2>/dev/null | tr -d '\r\n ' || true)
      [ "$ANIM" = "stopped" ] && break
      sleep 1
    done
    "$ADB_BIN" -s "$SERIAL" shell input keyevent 82 >/dev/null 2>&1 || true
    echo "  Android ${ANDROID_VERSION} READY! Applying zero-lag performance tuning..."
    apply_fast_android_settings "$ADB_BIN" "$SERIAL"
    apply_runtime_tuning "$ADB_BIN" "$SERIAL"

    # Spoof device identity so the Play Store stops filtering apps as
    # emulator-incompatible. The -prop flags are overridden by build.prop, so
    # edit build.prop directly and reboot. Best-effort: if root/remount fails
    # (user build), the emulator still boots with the original identity.
    echo "  Spoofing Pixel 7 device identity in build.prop..."
    "$ADB_BIN" -s "$SERIAL" root >/dev/null 2>&1 || true
    sleep 2
    "$ADB_BIN" -s "$SERIAL" remount >/dev/null 2>&1 || true
    if "$ADB_BIN" -s "$SERIAL" shell "test -w /system/build.prop" >/dev/null 2>&1; then
      "$ADB_BIN" -s "$SERIAL" shell "sed -i 's/^ro.product.model=.*/ro.product.model=Pixel 7/' /system/build.prop" >/dev/null 2>&1 || true
      "$ADB_BIN" -s "$SERIAL" shell "sed -i 's/^ro.product.device=.*/ro.product.device=panther/' /system/build.prop" >/dev/null 2>&1 || true
      "$ADB_BIN" -s "$SERIAL" shell "sed -i 's/^ro.product.name=.*/ro.product.name=panther/' /system/build.prop" >/dev/null 2>&1 || true
      "$ADB_BIN" -s "$SERIAL" shell "sed -i 's|^ro.build.fingerprint=.*|ro.build.fingerprint=google/panther/panther:16/BE2A.250530.026.D1/13818094:user/release-keys|' /system/build.prop" >/dev/null 2>&1 || true
      echo "  build.prop updated; rebooting to apply..."
      "$ADB_BIN" -s "$SERIAL" reboot >/dev/null 2>&1 || true
      # Wait for reboot.
      for _ in $(seq 1 60); do
        "$ADB_BIN" -s "$SERIAL" wait-for-device >/dev/null 2>&1 || true
        BOOT=$(timeout 3 "$ADB_BIN" -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r\n ' || true)
        [ "$BOOT" = "1" ] && break
        sleep 2
      done
      echo "  Rebooted with Pixel 7 identity."
    else
      echo "  build.prop not writable (root/remount failed); skipping identity spoof."
    fi
  else
    echo "  Android ${ANDROID_VERSION} snapshot restored in seconds!"
    echo "  Applying 720x1600 display + max media volume (software renderer)..."
    apply_runtime_tuning "$ADB_BIN" "$SERIAL"
  fi

  if { [ "${SAVE_SNAPSHOT:-1}" = "1" ] || [ "${BUILD_CLEAN_SNAPSHOT_ONLY:-0}" = "1" ]; } && [ ! -f "$ANDROID_AVD_HOME/snapshot_${AVD_NAME}_ok" ]; then
    echo "  Settling System UI & saving clean Quickboot RAM snapshot..."
    sleep 10
    "$ADB_BIN" -s "$SERIAL" shell input keyevent 3 >/dev/null 2>&1 || true
    sleep 2
    SNAP_OUT=$(timeout 120 "$ADB_BIN" -s emulator-5554 emu avd snapshot save "$SNAP_NAME" 2>&1 || true)
    if echo "$SNAP_OUT" | grep -q "OK"; then
      touch "$ANDROID_AVD_HOME/snapshot_${AVD_NAME}_ok"
      echo "  Quickboot snapshot saved!"
    else
      echo "  Snapshot note: ${SNAP_OUT:-skipped}"
    fi
  fi

  if [ "${BUILD_CLEAN_SNAPSHOT_ONLY:-0}" = "1" ]; then
    echo "  Cleanly shutting down QEMU to seal cached Quickboot snapshot..."
    "$ADB_BIN" -s emulator-5554 emu kill >/dev/null 2>&1 || true
    for _ in $(seq 1 30); do
      kill -0 "$EMU_PID" 2>/dev/null || break
      sleep 1
    done
    find "$ANDROID_AVD_HOME" -name "*.lock" -exec rm -rf {} + 2>/dev/null || true
    rm -rf "$ANDROID_SDK_ROOT/cmdline-tools" "$SDK_BASE/logs" 2>/dev/null || true
    "$ADB_BIN" kill-server >/dev/null 2>&1 || true
    echo "  Clean Quickboot snapshot sealed!"
    exit 0
  fi

  # Release local adb-server lock on 127.0.0.1:5555 so browser WebADB connects directly with 0 contention
  "$ADB_BIN" kill-server >/dev/null 2>&1 || true
}

start_redroid_android16() {
  if ! command -v docker >/dev/null 2>&1; then
    echo "ERROR: Docker is required for Redroid binder mode."
    exit 1
  fi

  REDROID_IMAGE="redroid/redroid:${ANDROID_VERSION}.0.0-latest"
  if [ "$USE_PLAYSTORE" = "1" ] && { [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; }; then
    CUSTOM_IMG="droidpocket-redroid:${ANDROID_VERSION}-playstore"
    if ! docker image inspect "$CUSTOM_IMG" >/dev/null 2>&1; then
      echo "[1/3] Building Redroid Android ${ANDROID_VERSION} + Google Play Store (MindTheGapps ARM64)..."
      WORK="$(mktemp -d /tmp/redroid-gapps.XXXXXX)"
      MTG_REPO="MindTheGapps/${ANDROID_VERSION}.0.0-arm64"
      GAPPS_URL=$(curl -fsSL "https://api.github.com/repos/${MTG_REPO}/releases/latest" | \
        grep -Eo 'https://github\.com/[^"]+\.zip' | grep -v '\.sha256' | head -n1 || true)
      if [ -n "$GAPPS_URL" ]; then
        echo "  Downloading $GAPPS_URL..."
        curl -fL "$GAPPS_URL" -o "$WORK/gapps.zip"
        mkdir -p "$WORK/extract" "$WORK/ctx"
        unzip -q "$WORK/gapps.zip" "system/*" -d "$WORK/extract"
        mv "$WORK/extract/system" "$WORK/ctx/system"
        cat > "$WORK/ctx/Dockerfile" <<EOF
FROM ${REDROID_IMAGE}
COPY system /system
EOF
        docker build -t "$CUSTOM_IMG" "$WORK/ctx"
        REDROID_IMAGE="$CUSTOM_IMG"
      else
        echo "  Could not locate MindTheGapps release for ${MTG_REPO}; booting base Android ${ANDROID_VERSION}."
      fi
      rm -rf "$WORK"
    else
      REDROID_IMAGE="$CUSTOM_IMG"
    fi
  fi

  echo "[2/3] Starting Redroid Android ${ANDROID_VERSION} ($REDROID_IMAGE) at ${EMU_WIDTH}x${EMU_HEIGHT}@${FPS}fps..."
  docker rm -f droidpocket-android >/dev/null 2>&1 || true
  docker run -d --name droidpocket-android \
    --privileged \
    --network host \
    -v droidpocket-data:/data \
    "$REDROID_IMAGE" \
    androidboot.hardware=redroid \
    androidboot.use_memfd=1 \
    androidboot.redroid_width="$EMU_WIDTH" \
    androidboot.redroid_height="$EMU_HEIGHT" \
    androidboot.redroid_dpi="$EMU_DPI" \
    androidboot.redroid_fps="$FPS" \
    androidboot.redroid_gpu_mode=auto \
    ro.setupwizard.mode=DISABLED \
    ro.product.manufacturer=Google \
    ro.product.brand=google \
    ro.product.model="Pixel 9 Pro"

  echo "  Waiting for Redroid Android ${ANDROID_VERSION} to finish booting..."
  for i in $(seq 1 60); do
    if [ "$(docker exec droidpocket-android getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
      echo "  Android ${ANDROID_VERSION} READY!"
      break
    fi
    sleep 2
  done

  docker exec droidpocket-android sh -c '
    settings put global window_animation_scale 0
    settings put global transition_animation_scale 0
    settings put global animator_duration_scale 0
    settings put system screen_off_timeout 2147483647
  ' >/dev/null 2>&1 || true
}

# Spawners for the public HTTPS/WSS tunnel that Vercel hands to the browser.
# Azure-hosted runners have no IPv6 route and throttle QUIC/UDP, so force
# HTTP/2 over IPv4 -- otherwise cloudflared sits on "Thank you for trying
# Cloudflare Tunnel" forever and never prints a trycloudflare.com URL.
cf_spawn() {
  pkill -f "cloudflared tunnel" 2>/dev/null || true
  : > /tmp/cloudflared.log
  env -u RUNNER_TRACKING_ID nohup cloudflared tunnel --no-autoupdate \
    --protocol http2 --edge-ip-version 4 --loglevel info \
    --url "http://127.0.0.1:7860" </dev/null >> /tmp/cloudflared.log 2>&1 &
}

# Zero-account fallback tunnel (SSH reverse proxy) if Cloudflare is unreachable.
lr_spawn() {
  command -v ssh >/dev/null 2>&1 || return 1
  pkill -f "localhost.run" 2>/dev/null || true
  : > /tmp/localhostrun.log
  env -u RUNNER_TRACKING_ID nohup ssh -o StrictHostKeyChecking=no \
    -o UserKnownHostsFile=/dev/null -o ServerAliveInterval=20 \
    -o ExitOnForwardFailure=yes -R 80:127.0.0.1:7860 nokey@localhost.run \
    </dev/null >> /tmp/localhostrun.log 2>&1 &
}

# Ensure & pre-start Cloudflare Quick Tunnel IN PARALLEL before Android boots (saves ~8-12s!)
CACHED_CF="$HOME/.droidpocket-android/bin/cloudflared"
mkdir -p "$HOME/.droidpocket-android/bin"
if { [ "${USE_CLOUDFLARED:-0}" = "1" ] || [ "${BUILD_CLEAN_SNAPSHOT_ONLY:-0}" = "1" ]; } && [ -z "${TS_DNS:-}" ]; then
  if ! command -v cloudflared >/dev/null 2>&1; then
    if [ -x "$CACHED_CF" ]; then
      sudo cp "$CACHED_CF" /usr/local/bin/cloudflared && sudo chmod +x /usr/local/bin/cloudflared
    else
      echo "Installing cloudflared quick tunnel binary..."
      CF_ARCH="amd64"
      [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ] && CF_ARCH="arm64"
      sudo curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}" \
        -o /usr/local/bin/cloudflared && sudo chmod +x /usr/local/bin/cloudflared
      cp /usr/local/bin/cloudflared "$CACHED_CF" 2>/dev/null || true
    fi
  fi
  if [ "${USE_CLOUDFLARED:-0}" = "1" ] && [ "${BUILD_CLEAN_SNAPSHOT_ONLY:-0}" != "1" ]; then
    cf_spawn
  fi
fi

# Prefer native KVM on x86_64 (gives official certified Android 16 Play Store + ARM64 app translation);
# prefer Redroid Binder on ARM64 (Oracle Always-Free ARM) or when KVM isn't exposed.
if [ "$HAS_KVM" -eq 1 ] && [ "${FORCE_REDROID:-0}" != "1" ] && [ "$ARCH" = "x86_64" ]; then
  start_kvm_android16
elif [ "$HAS_BINDER" -eq 1 ]; then
  start_redroid_android16
elif [ "$HAS_KVM" -eq 1 ]; then
  start_kvm_android16
else
  echo "ERROR: Neither KVM (/dev/kvm) nor Android Binder (/dev/binder) is exposed on this host."
  echo "Free platforms that DO expose KVM or Binder:"
  echo "  1) GitHub Actions On-Demand Runner (.github/workflows/cloud-android.yml — free, no card)"
  echo "  2) GitHub Codespaces (.devcontainer included)"
  echo "  3) Oracle Cloud Always-Free ARM64 VM (cloud-android/Oracle/setup-oracle.sh)"
  echo "  4) DevPod / Local WSL2 or Linux PC"
  exit 1
fi

# A Tailscale Funnel hostname is permanent (same URL every run) and serves a
# real certificate, so the HTTPS Vercel page can open wss:// to it directly.
if [ -n "${TS_DNS:-}" ]; then
  FULL_URL="https://${TS_DNS}/"
  [ -n "${BRIDGE_TOKEN:-}" ] && FULL_URL="${FULL_URL}?token=${BRIDGE_TOKEN}"
  echo "https://${TS_DNS}" > /tmp/droidpocket-tunnel-base.txt
  echo "$FULL_URL" > /tmp/droidpocket-url.txt
  echo "=================================================================="
  echo " Permanent Tailscale Funnel URL: https://${TS_DNS}/"
  echo " (same URL on every run - no random subdomain)"
  echo "=================================================================="
fi

# Collect the already-started Cloudflare Quick Tunnel URL (with fallbacks)
if [ "${USE_CLOUDFLARED:-0}" = "1" ] && [ ! -s /tmp/droidpocket-url.txt ]; then
  CF_URL=""
  for i in $(seq 1 90); do
    CF_URL=$(grep -Eo 'https://[-a-z0-9]+\.trycloudflare\.com' /tmp/cloudflared.log 2>/dev/null | head -n1 || true)
    [ -n "$CF_URL" ] && break
    [ "$i" -eq 40 ] && cf_spawn
    sleep 0.5
  done
  if [ -z "$CF_URL" ]; then
    echo "  cloudflared produced no URL in 45s; switching to localhost.run SSH tunnel..."
    echo "----- cloudflared log -----"
    tail -n 25 /tmp/cloudflared.log 2>/dev/null || true
    echo "---------------------------"
    lr_spawn || true
    for _ in $(seq 1 90); do
      CF_URL=$(grep -Eo 'https://[-a-z0-9.]+(lhr\.life|localhost\.run)' /tmp/localhostrun.log 2>/dev/null | head -n1 || true)
      [ -n "$CF_URL" ] && break
      sleep 0.5
    done
    if [ -z "$CF_URL" ]; then
      echo "  localhost.run also failed:"
      tail -n 25 /tmp/localhostrun.log 2>/dev/null || true
      [ "${GITHUB_ACTIONS:-}" = "true" ] && echo "::error title=droidpocket-cf::No public tunnel URL (cloudflared + localhost.run both failed)"
      exit 1
    fi
  fi
  echo "$CF_URL" > /tmp/droidpocket-tunnel-base.txt
  FULL_URL="${CF_URL}/"
  [ -n "${BRIDGE_TOKEN:-}" ] && FULL_URL="${CF_URL}/?token=${BRIDGE_TOKEN}"
  echo "$FULL_URL" > /tmp/droidpocket-url.txt
  echo "=================================================================="
  if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
    echo " Public HTTPS/WSS Tunnel Ready (encrypted for Vercel handoff)"
  else
    echo " Public HTTPS/WSS Bridge URL: $FULL_URL"
  fi
  echo "=================================================================="
fi

if [ "${START_BRIDGE:-1}" = "0" ]; then
  echo "[3/3] Android 16 & tunnel ready (START_BRIDGE=0 -> caller will run bridge.mjs)."
  exit 0
fi

echo "[3/3] Starting low-latency WebSocket-to-ADB bridge on port 7860..."
pkill -f "cloud-android/bridge.mjs" 2>/dev/null || true
exec node "$HERE/bridge.mjs"

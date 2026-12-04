#!/usr/bin/env bash
# DroidPocket local launcher — runs Android 16 + Google Play on THIS machine.
#
#   bash cloud-android/run-local.sh              # local bridge on ws://127.0.0.1:7860
#   bash cloud-android/run-local.sh --tunnel     # also expose it over the internet
#   bash cloud-android/run-local.sh --lan        # bind the bridge to 0.0.0.0 only
#
# Why local: no network hop, your GPU instead of SwiftShader, real 60 fps, and no
# session limit. The web UI is the same one — paste the printed URL into the
# Cloud tab's "Bridge URL" field.
set -Eeuo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOKEN_FILE="$HOME/.droidpocket-token"
PORT="${PORT:-7860}"

USE_TUNNEL=0
BIND_HOST_VALUE="0.0.0.0"
for arg in "$@"; do
  case "$arg" in
    --tunnel) USE_TUNNEL=1 ;;
    --lan) BIND_HOST_VALUE="0.0.0.0" ;;
    --help|-h)
      sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (try --help)"
      exit 1
      ;;
  esac
done

die() { echo "ERROR: $*" >&2; exit 1; }

# ---------------------------------------------------------------- platform ---
IS_WSL=0
grep -qi microsoft /proc/version 2>/dev/null && IS_WSL=1

if [ "$(uname -s)" = "Darwin" ]; then
  cat >&2 <<'MSG'
macOS is not supported by this script (it needs KVM, which macOS does not have).

Use Android Studio's own emulator instead:
  1. Install Android Studio, open Device Manager, create an Android 16 (API 36)
     device with a Play Store image, and start it.
  2. From this repo:  npm install && node cloud-android/bridge.mjs
  3. Paste ws://127.0.0.1:7860 into the Cloud tab's Bridge URL field.

On Apple Silicon the emulator is arm64-native, so it is fast — but Android Studio's
emulator is the only sane way to get it running there.
MSG
  exit 1
fi

if [ "$(uname -m)" = "aarch64" ] || [ "$(uname -m)" = "arm64" ]; then
  echo "Note: ARM64 host detected — DroidPocket will use Redroid (Docker + binder)"
  echo "      instead of the x86_64 KVM emulator. Docker must be installed."
fi

# --------------------------------------------------------------- checks ------
if [ ! -e /dev/kvm ]; then
  cat >&2 <<MSG
ERROR: /dev/kvm is missing — hardware virtualization is not available.

$( if [ "$IS_WSL" = "1" ]; then cat <<'WSL'
You are in WSL2. Fix, in this order:
  1. Windows 11 (22H2+) is required for nested virtualization.
  2. In PowerShell as Administrator:   wsl --update
  3. Enable it once:  Edit %USERPROFILE%\.wslconfig  and add:

         [wsl2]
         nestedVirtualization=true

     then in PowerShell:   wsl --shutdown    (and start WSL again)
  4. If it is still missing, virtualization is disabled in your BIOS/UEFI:
     reboot and enable "Intel VT-x" / "AMD-V" / "SVM Mode".
WSL
else
cat <<'LINUX'
Fix, in this order:
  1. Enable "Intel VT-x" / "AMD-V" (SVM) in your BIOS/UEFI.
  2. Verify the CPU actually supports it:   grep -o -m1 -E 'vmx|svm' /proc/cpuinfo
  3. Make /dev/kvm accessible:   sudo usermod -aG kvm "$USER"   (then log out/in)
LINUX
fi )
MSG
  exit 1
fi

if [ ! -r /dev/kvm ] || [ ! -w /dev/kvm ]; then
  echo "Granting your user access to /dev/kvm (needs sudo once)..."
  sudo usermod -aG kvm "$USER" || true
  sudo chmod 666 /dev/kvm || true
  if [ ! -w /dev/kvm ]; then
    die "/dev/kvm exists but is not writable. Run: sudo usermod -aG kvm \$USER  then log out and back in."
  fi
fi

for bin in node curl unzip; do
  command -v "$bin" >/dev/null 2>&1 || die "'$bin' is required. On Debian/Ubuntu: sudo apt install -y $bin"
done
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  die "Node.js 20+ is required (found $(node -v 2>/dev/null || echo none)).
  Ubuntu 24.04 ships an older one; install a current LTS with:
      curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs"
fi
if ! command -v java >/dev/null 2>&1; then
  echo "Java not found — start.sh will install openjdk-headless via apt."
fi

MEM_MB="$(free -m 2>/dev/null | awk '/^Mem:/{print $2}')"
if [ -n "${MEM_MB:-}" ] && [ "$MEM_MB" -lt 7000 ]; then
  echo "WARNING: only ${MEM_MB} MB RAM detected. The emulator wants ~4 GB; 8 GB+ recommended."
fi
FREE_MB="$(df -Pm "$HOME" | awk 'NR==2{print $4}')"
if [ -n "${FREE_MB:-}" ] && [ "$FREE_MB" -lt 15000 ]; then
  echo "WARNING: only ${FREE_MB} MB free on \$HOME. The SDK + AVD + snapshot need ~20 GB."
fi

# ---------------------------------------------------------------- token ------
if [ ! -s "$TOKEN_FILE" ]; then
  (umask 077; openssl rand -hex 16 > "$TOKEN_FILE" 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$TOKEN_FILE")
fi
BRIDGE_TOKEN="$(tr -d '\n' < "$TOKEN_FILE")"
[ -n "$BRIDGE_TOKEN" ] || die "could not create a bridge token in $TOKEN_FILE"

# ----------------------------------------------------------------- gpu -------
if [ -n "${EMU_GPU:-}" ]; then
  GPU_NOTE="forced by EMU_GPU=$EMU_GPU"
elif [ -e /dev/dri/renderD128 ]; then
  GPU_NOTE="hardware (swangle_indirect over /dev/dri)"
else
  GPU_NOTE="software (swiftshader — no /dev/dri node found)"
fi

# ---------------------------------------------------------------- launch -----
cat <<INFO

==================================================================
 DroidPocket — LOCAL Android ${ANDROID_VERSION:-16} + Google Play
==================================================================
 GPU        : $GPU_NOTE
 Bridge     : ws://127.0.0.1:${PORT}/?token=${BRIDGE_TOKEN}
 Token      : saved in $TOKEN_FILE (reused, so the URL never changes)

 Paste this into the website's Cloud tab -> "Bridge URL":
     ws://127.0.0.1:${PORT}/?token=${BRIDGE_TOKEN}
$( [ "$IS_WSL" = "1" ] && echo "
 WSL2: keep this running, then open the site in your Windows browser.
 localhost is forwarded automatically." )
 The first run downloads the SDK + Play Store image and bakes a snapshot
 (10-20 min). Every start after that restores it in a few seconds.
==================================================================

INFO

export BRIDGE_TOKEN
export BIND_HOST="$BIND_HOST_VALUE"
export PORT
export ANDROID_VERSION="${ANDROID_VERSION:-16}"
export ANDROID_API="${ANDROID_API:-36}"
export USE_PLAYSTORE="${USE_PLAYSTORE:-1}"
[ "$USE_TUNNEL" = "1" ] && export USE_CLOUDFLARED=1
[ -n "${EMU_GPU:-}" ] && export EMU_GPU

exec bash "$HERE/start.sh"

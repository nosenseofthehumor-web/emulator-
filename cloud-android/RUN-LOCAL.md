# Run DroidPocket on your own PC

Local beats the cloud runner on everything that was slow: no network hop
(5–20 ms instead of 150–300 ms), your real GPU instead of SwiftShader, real
60 fps at 1080p, full-quality audio, and no session limit.

The website stays the same — you only change the **Bridge URL** in its Cloud tab.

---

## Requirements

| | Minimum | Comfortable |
|---|---|---|
| RAM | 8 GB | 16 GB |
| Free disk | 20 GB | 30 GB |
| CPU | Any x86_64 with VT-x / AMD-V **enabled in BIOS** | 4+ cores |
| OS | Windows 11 + WSL2, or Linux | Native Linux |

`/dev/kvm` is the thing that matters. Without it there is no hardware
virtualization and the emulator will refuse to start — the launcher checks this
first and tells you exactly what to fix.

---

## Windows (WSL2)

1. **Install WSL2 with Ubuntu** — PowerShell *as Administrator*:

   ```powershell
   wsl --install -d Ubuntu
   ```

   Reboot when it asks, then set a Linux username/password.

2. **Enable nested virtualization** (needed for `/dev/kvm` inside WSL2).
   Create or edit `%USERPROFILE%\.wslconfig`:

   ```ini
   [wsl2]
   nestedVirtualization=true
   memory=12GB
   processors=6
   ```

   Then:

   ```powershell
   wsl --update
   wsl --shutdown
   ```

3. **Enable VT-x / AMD-V in BIOS** if `ls /dev/kvm` is still missing after
   step 2. Reboot → BIOS/UEFI → CPU features → *Intel Virtualization Technology*
   or *SVM Mode* → enable → save.

4. **Inside Ubuntu:**

   ```bash
   sudo apt update && sudo apt install -y git curl unzip
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   ls -l /dev/kvm            # must exist and be writable (else see troubleshooting)
   ```

5. **Clone and run:**

   ```bash
   git clone https://github.com/nosenseofthehumor-web/emulator-.git
   cd emulator-
   bash cloud-android/run-local.sh
   ```

6. Keep that terminal open, then in **your Windows browser** open
   `https://emulator-mocha.vercel.app` → Cloud tab → paste the printed
   `ws://127.0.0.1:7860/?token=…` into **Bridge URL**.

   WSL2 forwards `localhost` to Windows automatically, so `127.0.0.1` just works.

---

## Linux

```bash
sudo apt update && sudo apt install -y git curl unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
git clone https://github.com/nosenseofthehumor-web/emulator-.git
cd emulator-
bash cloud-android/run-local.sh
```

Everything else (JDK, Android SDK, system image, AVD, snapshot) is installed by
the script on first run.

---

## macOS

Not supported — macOS has no KVM. Use Android Studio's own emulator (arm64
native, so it is fast) and then just start the bridge:

```bash
npm install
node cloud-android/bridge.mjs          # ws://127.0.0.1:7860
```

---

## What the launcher actually does

1. Verifies `/dev/kvm` and tells you the exact fix if it is missing.
2. Checks RAM/disk and Node ≥ 20.
3. Creates a **stable token** at `~/.droidpocket-token`, so your Bridge URL is
   identical every time (a fresh random token on every start would break the
   saved URL).
4. Detects the GPU: with `/dev/dri/renderD128` it uses hardware rendering
   (`swangle_indirect`), otherwise it falls back to software `swiftshader`.
5. Hands off to `cloud-android/start.sh`, which boots Android 16 + Google Play
   and serves the WebSocket-ADB bridge on port 7860.

| Flag | Effect |
|---|---|
| *(none)* | Local bridge only — fastest, nothing exposed |
| `--tunnel` | Also publishes a public URL (`cloudflared`) so you can use it from a phone or another network |
| `--lan` | Explicitly bind to `0.0.0.0` (default; token still required) |

First run takes 10–20 minutes (SDK + Play Store image + snapshot bake).
Every run after that restores the snapshot in a few seconds.

---

## Troubleshooting

**`/dev/kvm` missing in WSL2** — Windows 11 22H2+ is required. Check
`wsl --version`, run `wsl --update`, make sure `.wslconfig` has
`nestedVirtualization=true`, then `wsl --shutdown`. Then enable VT-x in BIOS.

**`Permission denied` on `/dev/kvm`**

```bash
sudo usermod -aG kvm "$USER"
newgrp kvm          # or close and reopen the terminal
```

**First run looks stuck on "Preparing native KVM Android"** — it is downloading
the Play Store system image (~2 GB). Watch progress with `tail -f
~/.droidpocket-android/logs/emulator.log`.

**Port 7860 already in use**

```bash
PORT=7861 bash cloud-android/run-local.sh
```

(Then paste `ws://127.0.0.1:7861/?token=…`.)

**Browser refuses `ws://127.0.0.1`** — run the UI locally instead:

```bash
npm install && npm run dev    # http://localhost:3000
```

**Rebooted and the emulator is gone** — just re-run
`bash cloud-android/run-local.sh`. The snapshot makes it ~5s.

**Run it in the background**

```bash
nohup bash cloud-android/run-local.sh > ~/droidpocket.log 2>&1 &
tail -f ~/droidpocket.log
```

**Stop everything**

```bash
pkill -f cloud-android/bridge.mjs; pkill -f qemu-system
```

**Audio** — guest audio is captured by scrcpy. If it is silent, check the app's
in-game volume first (`cmd media_session volume --stream 3 --set 15` from
`adb -s emulator-5554 shell`), then the browser tab's volume.

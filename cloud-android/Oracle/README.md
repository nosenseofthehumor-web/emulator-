# DroidPocket on Oracle Cloud Always Free (Android 16 + Google Play)

Run **Android 16** with **Google Play Store** 24/7 for free on an Oracle Always Free ARM64 VM (**4 OCPUs / 24 GB RAM / 200 GB SSD**). Your browser on Vercel only streams low-latency 60 FPS video (~50 MB local RAM).

## 1. Create the Free VM
- Sign up at `oracle.com/cloud/free`.
- **Compute → Instances → Create instance**:
  - Image: **Ubuntu 24.04** or **Ubuntu 22.04** (`aarch64`)
  - Shape: **VM.Standard.A1.Flex** → **4 OCPU / 24 GB RAM** (100% Always Free)
  - Boot volume: **100–200 GB**
- No inbound firewall ports need to be opened — traffic uses Tailscale Funnel (permanent URL) or Cloudflare Tunnel.

## 2. One-Command Setup (Android 16 + Google Play)
```bash
ssh ubuntu@<vm-public-ip>
git clone <your-repo-url> droidpocket
cd droidpocket/cloud-android/Oracle
ALLOWED_ORIGINS=https://YOUR-APP.vercel.app bash setup-oracle.sh
```
- Automatically builds `droidpocket-redroid:16-playstore` (`redroid/redroid:16.0.0-latest` + `MindTheGapps 16.0.0-arm64`), enables `--network host` + `memfd` + zero-animation 60 FPS tuning, and prints your `https://<machine>.<tailnet>.ts.net/?token=...` URL.
- Don't want a Tailscale account? Run with `TUNNEL=cloudflared bash setup-oracle.sh` for an instant `https://*.trycloudflare.com/?token=...` URL.

## 3. Google Play Sign-In Note (Redroid)
If Google Play says *"Device is not Play Protect certified"* on first login:
1. In DroidPocket's **Workbench → Play & Device** (or via SSH), copy the **GSF Android ID** printed at the end of `setup-oracle.sh`.
2. Paste it once at `https://www.google.com/android/uncertified/`, wait a couple of minutes, and reboot the container (`sudo docker restart droidpocket-android`).

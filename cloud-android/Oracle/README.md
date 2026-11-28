# DroidPocket on Oracle Cloud Always Free

Android runs on an Oracle VM (Redroid container). Your PC only opens the Vercel site.

## 1. Create the VM (Oracle console)
- Sign up at oracle.com/cloud/free. Pick your **home region carefully**; it can't be changed later.
- Compute → Instances → Create instance:
  - Image: **Ubuntu 22.04** (aarch64)
  - Shape: **VM.Standard.A1.Flex**, **4 OCPU / 24 GB RAM** (the Always Free maximum)
  - Boot volume: 100-200 GB
  - Add your SSH public key, keep a public IP
- "Out of capacity"? Retry later or at different times of day. This is common.
- You do **not** need to open any ports. Access goes out through Tailscale.

## 2. Run the setup
```bash
ssh ubuntu@<vm-public-ip>
# get the repo onto the VM (git clone <your-repo-url>), then:
cd <your-repo>/cloud-android/oracle
ALLOWED_ORIGINS=https://YOUR-APP.vercel.app bash setup-oracle.sh
```
- A Tailscale login link appears. Open it and approve.
- If Funnel/HTTPS isn't enabled on your tailnet, the script prints a link. Enable it, and the script continues.
- At the end it prints `https://<machine>.<tailnet>.ts.net/?token=...`.

## 3. Connect
Paste that URL into the app's Cloud tab **once** (it is saved in your browser). 
Do not put it in a `VITE_` variable on Vercel: that gets baked into public JavaScript and exposes the token.

## Tuning
Re-run with different settings (the Android data volume is kept):
```bash
RES=1080x2400 DPI=420 bash setup-oracle.sh   # sharper, but heavier on CPU (software rendering)
SPOOF=0 bash setup-oracle.sh                 # report as generic device instead of Samsung
```

## Troubleshooting
- `no binder support`: run `sudo apt install linux-generic`, reboot, re-run the script.
- Check status: `sudo docker ps`, `systemctl status droidpocket-bridge`, `tailscale funnel status`.
- Logs: `sudo docker logs droidpocket-android`, `journalctl -u droidpocket-bridge -f`.
- Rotate the token: `sudo rm /opt/droidpocket/token`, re-run the script, paste the new URL.

## Know the limits
- Redroid has **no Google Play Store**. Install apps by APK (your app supports this).
- No GPU: UI, browsing and normal apps are fine; heavy 3D games are not.
- The "Samsung" model name is cosmetic. It changes what apps read, not speed.
  Apps requiring Play Integrity will still fail.
- Not tested on a live Oracle VM by me; the bridge's auth was tested locally.

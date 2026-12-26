# Vela Browser for Windows

Vela is an independent Windows browser: Electron + Chromium underneath, its own interface, icon
and defaults.

**Portable EXE** — double-click to run, no installer, no emulator, no Android.

- Windows 10/11, 64-bit.
- Unsigned build: SmartScreen warns. Choose **More info → Run anyway**.
- First launch may take a few seconds while the portable wrapper unpacks.

## Highlights

- Real Chromium tabs (normal + private), favicons, back/forward, shortcuts and context menu.
- Shields: tracker blocking, per-page counter, per-site off switch, HTTPS upgrades, and a
  **Block YouTube video ads** switch that cancels YouTube ad requests and hides/skips in-player ads.
- Downloads with progress, pause/cancel and show-in-folder.
- Media extraction: YouTube, Vimeo and ~1,800 sites; single-file MP4 or audio-only M4A.
  The media engine ships twice and self-repairs if Windows removes it. 1080p+ merges appear when
  `ffmpeg` is on PATH.
- Media failures now show yt-dlp's real output instead of only “exited with code 1”. Vela retries
  the next available quality automatically. **Vela Browser (this app)** is now a cookie source:
  sign in to a site in a Vela tab and yt-dlp uses that session through a temporary cookie file
  that Vela deletes when the job ends. Chrome, Edge, Firefox and Brave cookies still work.
- VPN/proxy panel with real Chromium proxy routing for your own SOCKS5/HTTP proxy.
- Local rewards ledger, history, bookmarks, start page and settings.

## Media engine

If the Media panel ever reports a missing engine, press **Install media engine**. Vela extracts the
bundled `media-engine.bin`, verifies it by running it, and falls back to a one-time official
download if the file was quarantined. No reinstall and no build-artifact hunt required.

## Honest scope

- Independent prototype with its own product identity.
- Shields use a curated tracker list plus a YouTube-specific ad layer, not a full EasyList engine.
  YouTube can serve ads in ways no client-side rule catches, so the ad switch is best effort.
- VPN regions are UI-only; only the proxy field changes real routing.
- Rewards/BAT figures are simulated locally.
- Download only media you have the right to download.

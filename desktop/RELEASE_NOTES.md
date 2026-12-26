# Vela Browser for Windows

Vela is an independent Windows browser: Electron + Chromium underneath, its own interface, icon
and defaults. It is **not** Brave and carries no Brave branding.

**Portable EXE** — double-click to run, no installer, no emulator, no Android.

- Windows 10/11, 64-bit.
- Unsigned build: SmartScreen warns. Choose **More info → Run anyway**.
- First launch may take a few seconds while the portable wrapper unpacks.

## Highlights

- Real Chromium tabs (normal + private), favicons, back/forward, shortcuts and context menu.
- Shields: tracker blocking, per-page counter, per-site off switch, HTTPS upgrades.
- Downloads with progress, pause/cancel and show-in-folder.
- Media extraction: YouTube, Vimeo and ~1,800 sites; single-file MP4 or audio-only M4A.
  The media engine ships twice and self-repairs if Windows removes it. 1080p+ merges appear when
  `ffmpeg` is on PATH.
- VPN/proxy panel with real Chromium proxy routing for your own SOCKS5/HTTP proxy.
- Local rewards ledger, history, bookmarks, start page and settings.

## Media engine

If the Media panel ever reports a missing engine, press **Install media engine**. Vela extracts the
bundled `media-engine.bin`, verifies it by running it, and falls back to a one-time official
download if the file was quarantined. No reinstall and no build-artifact hunt required.

## Honest scope

- Independent prototype; not affiliated with Brave Software.
- Shields use a curated list, not a full ad-block engine.
- VPN regions are UI-only; only the proxy field changes real routing.
- Rewards/BAT figures are simulated locally.
- Download only media you have the right to download.

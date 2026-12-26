# Brave Desktop for Windows

A standalone Windows browser built with Electron + Chromium, wrapped around an original
Brave-inspired UI from this repository. **Portable EXE — no installer, no emulator, no Android.**

## Download

Grab `BraveDesktop-0.1.0-portable.exe` below and double-click it.

- Windows 10/11, 64-bit.
- Portable: the app unpacks to your temp folder at launch; no install step.
- SmartScreen will warn because the build is unsigned. Choose **More info → Run anyway**.
- First launch may take a few seconds while the portable wrapper unpacks.

## What's inside

- **Real Chromium tabs** — normal and private windows, tab strip with favicons, back/forward,
  stop/reload, `Ctrl+T` / `Ctrl+W` / `Ctrl+L` / `Ctrl+R`, middle-click to close, context menu.
- **Shields** — a curated third-party tracker list enforced in Chromium's network stack,
  per-page blocked counter and per-site off switch, HTTPS upgrades, private tabs on an
  in-memory partition.
- **Downloads** — Chromium download manager, progress, pause/cancel, show-in-folder, saved to
  `Downloads\Brave Desktop`.
- **Media extraction** — bundled `yt-dlp.exe` probes YouTube, Vimeo and ~1,800 other sites and
  downloads MP4 (single-file) or audio-only M4A. If `ffmpeg` is on your PATH, merged 1080p/1440p/4K
  options appear automatically.
- **VPN / proxy panel** — region picker and tunnel UI; actual traffic routing is available through
  Chromium's proxy stack (point it at your own SOCKS5/HTTP proxy, e.g. a WireGuard → SOCKS bridge).
- **Rewards ledger** — local, clearly-labelled sample ledger (no real BAT moves).
- **History, bookmarks, start page, Brave Brief samples, settings, keyboard shortcuts.**

## Honest scope

- This is an independent open-source prototype, **not** the official Brave browser and not
  affiliated with Brave Software. "Brave" here names the feature set, and the UI is original.
- Shields use a curated list, not the full Brave ad-block engine; some sites that rely on
  blocked scripts may need the per-site toggle.
- The VPN region list is a product prototype. Only the opt-in proxy field changes real routing.
- Rewards/BAT figures are simulated locally; nothing is custodial.
- Media extraction relies on yt-dlp and site terms of service. Download only what you have the
  right to download.

## Build it yourself

The EXE is produced by `.github/workflows/brave-desktop.yml` on a `windows-latest` runner:

```powershell
npm install
npm run build:desktop
cd desktop
npm install
# place yt-dlp.exe in desktop/bin/ (CI downloads it automatically)
npx electron-builder --win portable --publish never
```

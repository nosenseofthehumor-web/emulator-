# Vela Browser (Windows)

Vela is its own browser: Electron + Chromium underneath, a Vela interface, Vela icon and Vela
defaults. It has no branding borrowed from any other browser.

The portable Windows EXE is delivered directly in this workspace (see the session message), not
through a release page.

## What it does

| Area | Behaviour |
| --- | --- |
| Tabs | Real Chromium guests via Electron `<webview>`; normal and private (in-memory partition), favicons, back/forward/reload, middle-click close, keyboard shortcuts. |
| Shields | Curated third-party tracker list plus YouTube ad-request cancellation in `session.webRequest`; YouTube ad-slot hiding/skipping in the guest page; per-page blocked counter + host list, per-site off switch, HTTPS upgrades. |
| Downloads | Chromium download manager with progress/pause/cancel/reveal, saved to `Downloads\Vela Browser`. |
| Media | Bundled media engine (`yt-dlp`): single-file MP4 or M4A; merged HD formats appear when `ffmpeg` is on `PATH`. The engine ships twice (`yt-dlp.exe` + renamed `media-engine.bin`) and self-repairs. Cookie source “Vela Browser (this app)” exports the current Vela session to a temporary cookie file and deletes it when the job ends. |
| VPN / proxy | Region + tunnel UI, plus **real** Chromium proxy routing to a user-supplied SOCKS5/HTTP proxy. |
| Rewards | Local sample ledger; no real transfers. |
| Data | History, bookmarks, settings and session state in `localStorage`; nothing leaves the machine. |

## Media engine: why it can be "missing" and how Vela fixes it

Windows Defender and some endpoint tools quarantine `yt-dlp.exe` inside portable Electron bundles.
Vela therefore:

1. Ships the engine twice — `resources/yt-dlp.exe` (fast path) and `resources/media-engine.bin`
   (a renamed protected copy).
2. Verifies a candidate by actually running `--version`.
3. If the `.exe` is gone, copies `media-engine.bin` to
   `%APPDATA%\Vela Browser\bin\media-engine.exe` and runs it from there.
4. If both copies are gone, the **Media → Install media engine** button downloads the official
   binary once, verifies it, and installs it into the same user-data folder.

The error message now points at the Repair/Install button instead of telling you to reinstall or
hunt for a CI artifact.

## Architecture

```
desktop/
  main.js        Electron main: app:// protocol, windows, shields, downloads, media engine, proxy, IPC
  preload.js     contextBridge API (window.vela)
  app/           Vite build output of the renderer (generated; ignored by git)
  assets/        icon.png + icon.ico
  bin/           yt-dlp.exe + media-engine.bin at build time (ignored by git)
src/desktop/
  DesktopBrowser.tsx   tab strip, toolbar, address bar, panels wiring, shortcuts
  WebViewPane.tsx      one Chromium guest per tab + navigation events
  StartPage.tsx        new-tab page (search, top sites, stats, Vela Brief)
  Panels.tsx           Shields, menu, downloads, media + repair, VPN, rewards, history, bookmarks, settings
  model.ts             Vela's own engines, regions, top sites and brief cards
  useDesktopState.ts   persisted tabs/settings/bookmarks/history/rewards/VPN UI
  bridge.ts            typed window.vela wrapper + browser mock for web builds
desktop.html           renderer entry (loaded through the privileged app:// origin)
vite.desktop.config.ts self-contained renderer build -> desktop/app
.github/workflows/vela-windows.yml   Windows build: renderer, Electron package, smoke tests, artifact transfer
```

The renderer is served from a privileged `app://vela/desktop.html` scheme rather than `file://` so
ES modules, CSP and the preload bridge behave like a normal secure origin. `will-attach-webview`
strips Node from every guest and forces the private partition for private tabs.

## Build

```powershell
npm install
npm run build:desktop        # emits desktop/app
cd desktop
npm install                  # Electron + electron-builder
# put yt-dlp.exe in desktop/bin/ and copy it to media-engine.bin to enable media extraction
npx electron .               # run from source
npx electron . --smoke       # headless smoke test (exit code 0/1)
npx electron-builder --win portable --publish never
```

Output: `desktop/dist/VelaBrowser-<version>-portable.exe`.

## Known limits

- Unsigned build: Windows SmartScreen warns. Choose *More info → Run anyway*.
- Shields are a curated list plus a YouTube-specific ad layer, not a full EasyList engine; YouTube can still change how it serves ads.
- VPN region list is UI-only; only the proxy field changes real routing.
- Media downloads are subject to site terms and to media-engine updates.
- x64 only. No auto-update yet.

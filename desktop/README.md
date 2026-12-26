# Brave Desktop (Windows EXE)

A standalone Windows browser: Electron + Chromium underneath, an original Brave-inspired UI on
top. No Android, no emulator, no web preview — a real portable `.exe`.

**Download:** [BraveDesktop-0.1.0-portable.exe](https://github.com/nosenseofthehumor-web/emulator-/releases/download/desktop-v0.1.0/BraveDesktop-0.1.0-portable.exe)
([release page](https://github.com/nosenseofthehumor-web/emulator-/releases/tag/desktop-v0.1.0))

## What it does

| Area | Behaviour |
| --- | --- |
| Tabs | Real Chromium guests via Electron `<webview>`; normal and private (in-memory partition), favicons, back/forward/reload, middle-click close, keyboard shortcuts. |
| Shields | Curated third-party tracker list enforced in `session.webRequest`; per-page blocked counter + host list, per-site off switch, HTTPS upgrades. |
| Downloads | Chromium download manager with progress/pause/cancel/reveal, saved to `Downloads\Brave Desktop`. |
| Media | Bundled `yt-dlp.exe` probes YouTube/Vimeo/~1,800 sites; single-file MP4 or M4A; merged HD formats appear when `ffmpeg` is on `PATH`. |
| VPN / proxy | Region + tunnel UI (prototype), plus **real** Chromium proxy routing to a user-supplied SOCKS5/HTTP proxy. |
| Rewards | Local sample BAT ledger; no real transfers. |
| Data | History, bookmarks, settings and session state in `localStorage`; nothing leaves the machine. |

## Architecture

```
desktop/
  main.js        Electron main: app:// protocol, windows, shields, downloads, yt-dlp, proxy, IPC
  preload.js     contextBridge API (window.braveDesktop)
  app/           Vite build output of the renderer (generated; ignored by git)
  assets/        icon.png + icon.ico
  bin/           yt-dlp.exe at build time (ignored by git)
src/desktop/
  DesktopBrowser.tsx   tab strip, toolbar, address bar, panels wiring, shortcuts
  WebViewPane.tsx      one Chromium guest per tab + navigation events
  StartPage.tsx        new-tab page (search, top sites, stats, Brave Brief)
  Panels.tsx           Shields, menu, downloads, media, VPN, rewards, history, bookmarks, settings
  useDesktopState.ts   persisted tabs/settings/bookmarks/history/rewards/VPN UI
  bridge.ts            typed window.braveDesktop wrapper + browser mock for web builds
desktop.html           renderer entry (loaded through the privileged app:// origin)
vite.desktop.config.ts self-contained renderer build -> desktop/app
.github/workflows/brave-desktop.yml   Windows CI: build, smoke-test, package, release
```

The renderer is served from a privileged `app://brave/desktop.html` scheme rather than `file://`
so ES modules, CSP and the preload bridge behave like a normal secure origin. `will-attach-webview`
strips Node from every guest and forces the private partition for private tabs.

## Build locally

```powershell
npm install
npm run build:desktop        # emits desktop/app
cd desktop
npm install                  # Electron + electron-builder
# yt-dlp.exe is optional for UI work; place it in desktop/bin/ to enable media extraction
npx electron .               # run from source
npx electron . --smoke       # headless renderer smoke test (exit code 0/1)
npx electron-builder --win portable --publish never
```

Output: `desktop/dist/BraveDesktop-<version>-portable.exe`.

## CI release

`Brave Desktop (Windows EXE)` runs on `windows-latest` when desktop files change (or manually on
the default branch). It installs deps, builds the renderer, downloads the latest `yt-dlp.exe`,
smoke-tests **both** the source app and the packaged portable EXE (renderer mount, preload bridge,
bundled yt-dlp), then publishes/replaces the `desktop-v<version>` release asset.

## Known limits

- Unsigned build: Windows SmartScreen warns. Choose *More info → Run again*.
- Shields are a curated list, not the full Brave engine; some sites may need the per-site toggle.
- The VPN region list is UI-only; only the proxy field changes real routing.
- Media downloads are subject to site terms and to yt-dlp extractor updates.
- x64 only. No auto-update yet.
- Independent prototype, not affiliated with Brave Software.

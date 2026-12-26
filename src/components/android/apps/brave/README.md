# Brave for DroidPocket

The built-in Browser app of the DroidPocket Android image, rebuilt as a Brave-style
browser: Shields, private tabs, Rewards, Wallet, VPN + Firewall, Playlist, Reader
mode and an integrated video/audio downloader that writes real files into the
emulated `/sdcard`.

Open it from the device home screen, or press the orange **Brave** button in the
studio header (it switches to Local Sandbox and launches the app).

## Feature map

| Area | What you get |
| --- | --- |
| Tabs | Multi-tab browsing, tab grid, recently closed, private tabs (no history) with a Tor badge |
| Address bar | Brave Search by default, six search engines, `!w` `!g` `!d` `!b` `!s` bangs, history/bookmark suggestions |
| Shields | Per-site block counts, ads/trackers/fingerprinting/cookie-notice/phishing toggles, script blocking, HTTPS upgrades, per-site overrides, 7-day stats |
| Brave Rewards | Sandbox BAT ledger, sample ads, creator tips, auto-contribute, monthly statement |
| Brave Wallet | Network switcher, generated watch-only address, portfolio view (no keys, no signing) |
| VPN + Firewall | Connect/disconnect, 20 regions, auto-select, kill switch, split tunneling, session/monthly counters, Android status-bar indicator |
| Downloads | Direct `.mp4/.webm/.mp3/.m4a` files stream into IndexedDB with real progress, pause/resume/retry, save-to-PC; YouTube/Vimeo/HLS formats via an optional extractor bridge |
| Playlist | Completed downloads become offline playlist items, playable from the virtual disk |
| Reader + Leo | Opt-in reader proxy, then an on-device extractive summary |
| Pages | History, bookmarks, settings, about, shields stats |

## Real vs modelled

This app runs inside a browser tab (and inside the emulated Android shell), so the
boundary is made explicit in the UI:

- **Real**: HTTPS upgrades, iframe browsing, reader text (`r.jina.ai`, opt-in),
  YouTube/Vimeo embedded playback and oEmbed metadata, direct media downloads into
  the virtual filesystem, offline playlist playback, settings persistence.
- **Modelled**: Shields counters and blocked hostnames are deterministic per
  domain (a browser cannot intercept the requests of a cross-origin iframe), the
  VPN tunnel is UI state, and Rewards/Wallet use a local ledger.
- The Android status bar shows a lock + `VPN` chip while the modelled tunnel is
  connected (state is shared through `localStorage` + a `droidpocket:vpn` event).

## Architecture

```
brave/
  model.ts          types, defaults, engines, VPN regions, URL/tab helpers
  shields.ts        deterministic shield engine, per-site overrides
  media.ts          media probing, formats, cobalt bridge client, download manager
  useBrave.ts       persisted browser state (tabs, history, rewards, VPN, wallet…)
  useDownloads.ts   React subscription to the download manager
  useMediaProbe.ts  async probe hook
  text.ts           stripMarkdown + on-device summariser for Leo
  ui.tsx            shared mobile UI primitives (Sheet, Toggle, BraveMark…)
  StartPage.tsx     new tab page
  MediaViews.tsx    WebFrame / YouTube / direct media / Reader
  BraveOverlays.tsx menu, tab switcher, Shields panel, download sheet, toast
  BraveLibraryPages.tsx downloads, history, bookmarks, rewards, wallet, VPN, playlist, shields
  BraveSettingsPages.tsx settings + about
  BraveApp.tsx      shell: toolbar, viewport router, overlays
```

State is stored under `droidpocket_brave_v1`; download jobs under
`droidpocket_brave_downloads_v1`. Private tabs are never persisted.

## Direct downloads (works out of the box)

Open a direct media URL (for example a `.mp4` link), press **Save to /sdcard** and
choose a format/folder. The file is fetched with a streamed `fetch`, saved through
`saveFileToVirtualFs()` into `/sdcard/Movies` or `/sdcard/Music`, and appears in
Files, Gallery (images), Media and Playlist. If a CDN blocks cross-origin reads the
job fails with a CORS hint and an “Open source” action.

## YouTube / Vimeo / HLS downloads (extractor bridge)

Browsers cannot extract those streams: the player payload is CORS-protected and
the stream URLs are signature-bound. `/api/media` is a small Vercel function that
forwards to a cobalt-compatible extractor you host:

```bash
MEDIA_EXTRACTOR_URL="https://cobalt.example.internal"
MEDIA_EXTRACTOR_TOKEN=""       # optional
ALLOWED_ORIGIN="https://your-app.vercel.app"   # optional, recommended
```

`GET /api/media` reports `{ configured }`; the UI shows bridge status on the
Downloads and Settings pages. Without a bridge, YouTube still plays through the
privacy-friendly embed and jobs are queued with a clear “Needs bridge” state.

## QA checklist

1. Open Brave → new tab shows Shields stats, top sites, quick actions, news.
2. Tap the shield icon → per-site panel; toggling a protection updates the panel.
3. Open YouTube video → poster, embedded playback, format list, Download sheet.
4. Download a direct media file → pill progress → completion → Files/Playlist.
5. Connect VPN → status-bar indicator, counters tick, disconnect restores.
6. Claim a sample ad → BAT balance and activity update.
7. Toggle dark mode from the Android quick settings → whole app re-themes.

Unit tests live in `tests/brave.test.ts` (`node --import tsx --test tests/brave.test.ts`).

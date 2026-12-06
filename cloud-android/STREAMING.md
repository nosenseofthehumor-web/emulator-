# Browser video and touch recovery

The browser uses scrcpy H.264, WebCodecs and direct VideoFrame-to-2D-canvas
presentation. Decode acceleration remains a browser decision. Rendering Android
itself still happens on the remote emulator; this does not add a cloud GPU.
Doctor identifies this implementation as `stream-engine: live-canvas-3`.

- First-frame readiness requires a completed draw, not metadata alone.
- Startup attempts use hardware-preferred decoding, browser-selected decoding
  without optional encoder settings/audio, then software decoding. Manual modes
  keep the selected preset across every attempt; Auto may use a <=960px
  compatibility stream. Every attempt gets a fresh canvas and is labelled.
- Runtime errors reconnect after 1/3/8 seconds, with a bounded retry budget.
  Thirty seconds of rendered video restores the budget. Hidden/idle windows
  do not count as decoder stalls; sustained packets without draws do.
- If all video attempts fail, show the last error and Retry video. Screenshot
  capture is an explicit user choice, not silent successful-video fallback.
  Screenshot swipes are still replayed after release, not live gestures.
- Presentation retains at most one pending native VideoFrame and draws only
  the newest at the next display refresh. Superseded clones are closed, not
  replayed as a burst of stale frames. First-frame readiness waits for that
  actual canvas paint; FPS counts presentation, not just decoder output.
- Only Auto changes quality. Manual choices never switch themselves to Auto
  or reduce resolution during decoder recovery.
- Intentional frame coalescing at a healthy presentation rate is not treated
  as browser overload. Auto tolerates 16–19 fps dragging, requires three
  collapse samples below 15 fps, and holds at least 12 seconds between changes
  downward. Real increasing/runaway arrival lag remains an Auto signal.
- Governor warm-up starts after first paint and resets on recovery/visibility.
  Background counters are discarded; packet-clock resets on codec/PTS restart
  prevent fictitious lag. Old v5 ceilings are not reused.
- Identical decoder size events do not commit a React render per frame.
  Browser sharpening is opt-in; existing explicit preferences are retained.
- Touch writes respect backpressure, coalescing only pending adjacent moves.
  Down/Up/Cancel and successive taps keep their order. Live small movements
  reach Android; screenshot-only tap classification retains touch slop.
- Display fit/FHD change the emulator's rendered panel (never a physical phone).
  Full HD is 1080x1920 portrait / 1920x1080 on rotation, max 25 fps requested.
  This is a quality option, NOT a performance guarantee on CPU-only runners.

## Validation

```sh
node --import tsx --test tests/*.test.ts
npm run lint
npm run build
```

Real-Chromium integration tests (optional tools, no production dependency):

```sh
npm install --no-save --package-lock=false playwright-core @sparticuz/chromium
npm run dev
# In another terminal:
node tests/touch.browser.mjs
# Or set TOUCH_TEST_ORIGIN=http://localhost:3001 for another local Vite port.
```

The browser test uses the actual React pointer handlers but a mocked Android
session for controlled failures/backpressure. Separately, it decodes and draws
54 real H.264 test-pattern frames, including rotation and 1920x1080, through
the production decoder/renderer across three decoder lifecycles. It also
checks fresh retry canvases, manual retry, FHD shell requests and suppression
of per-frame panel commits. It also checks native-frame burst coalescing,
manual modes staying pinned under distress, and healthy Auto remaining at the
same quality despite pre-paint coalescing. These tests do not prove performance over a real
cloud bridge or on the user's browser/GPU. No emulator data is reset by them.

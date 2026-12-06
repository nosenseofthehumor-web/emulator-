# Browser video and touch recovery

The browser uses scrcpy H.264, WebCodecs and direct VideoFrame-to-2D-canvas
presentation. Decode acceleration remains a browser decision. Rendering Android
itself still happens on the remote emulator; this does not add a cloud GPU.
Doctor identifies this implementation as `stream-engine: live-canvas-2`.

- First-frame readiness requires a completed draw, not metadata alone.
- Startup attempts use hardware-preferred decoding, browser-selected decoding
  without optional encoder settings/audio, then a <=960px software-decoded
  compatibility stream. Each attempt gets a fresh canvas. The compatibility
  stream is labelled; it is not reported as full-resolution output.
- Runtime errors reconnect after 1/3/8 seconds, with a bounded retry budget.
  Thirty seconds of rendered video restores the budget. Hidden/idle windows
  do not count as decoder stalls; sustained packets without draws do.
- If all video attempts fail, show the last error and Retry video. Screenshot
  capture is an explicit user choice, not silent successful-video fallback.
  Screenshot swipes are still replayed after release, not live gestures.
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
of per-frame panel commits. These tests do not prove performance over a real
cloud bridge or on the user's browser/GPU. No emulator data is reset by them.

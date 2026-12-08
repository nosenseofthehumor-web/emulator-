# Browser video and touch

The browser streams scrcpy H.264, decodes through WebCodecs and presents the
latest decoded VideoFrame at the next display refresh. The implementation is
`live-canvas-6`. Android rendering/encoding still runs on the emulator host;
this does not add hardware acceleration to a CPU-only runner.

## Retained functionality

- Native Detail: **536×1168 at 240 dpi**, 6 Mbps target, up to 20 FPS requested.
  Both dimensions are encoder-aligned. No requested stream downscale and no
  automatic encoder-error downsizing. Actual frame rate depends on the runner,
  app and transport; smooth YouTube playback has NOT been established.
- Existing Auto, Crisp, Sharp, HD, display-fit and FHD quality choices remain.
  Only Auto changes quality automatically. Manual quality stays pinned through
  decoder recovery. Auto tolerates 16–19 FPS drags, uses three <15 FPS collapse
  samples and a minimum 12-second downward hold, with real lag/drop signals.
- Display-fit/FHD and native Detail never resize a physical phone. Detail
  additionally checks the connection's emulator property and verifies display
  override readback before startup.
- Detail snapshots previous size/density independently. Pause restores them,
  including `reset` for a previously absent override. Selecting another quality
  restores first, then applies that quality's own panel. Disconnect verifies
  restoration before closing ADB; unmount attempts cleanup too. Pause before
  closing/reloading: a dead browser/transport cannot guarantee cleanup delivery.
- All panel commands are serialized. A shell timeout cannot allow a later
  restoration to race a late mutation; failed restoration retains its backup.
- The H.264 decoder bounds its native submission queue to three chunks, waits
  for dequeue capacity, retains encoded reference dependencies and PTS, and does
  not reset at ordinary keyframes. A blocked write fails after three seconds.
  Decode queue size is not total native decoder memory or completed output.
- At most one decoded frame waits for paint; superseded clones are closed.
  First-frame readiness requires a completed paint, not just SPS dimensions.
  Codec configuration does not clear the canvas until a real frame is painted.
- Decoder attempts use hardware-preferred, default, then software preferences.
  Preferences are not proof of hardware decoding. Fresh retry canvases and
  bounded runtime recovery remain. Screenshots are an explicit fallback.
- Stream startup and teardown are ordered per ADB connection, including late
  cancelled startups. Hidden tabs close their encoder/audio session and resume
  the same quality on return. This is not a device-wide viewer lock: use one
  visible viewer and close older clients to avoid competing encoders.
- Touch writes preserve Down/Up/Cancel order, coalesce adjacent pending moves
  and respect backpressure. Small drags reach Android. Screenshot-only gestures
  replay after release and are not live dragging.
- Optional audio (Opus when supported, PCM fallback), browser sharpening,
  screenshots and the basic FPS badge remain. Zero-FPS samples stay visible;
  arrival drift without packets is labelled potentially stale, not total latency.

## Removed experiments and tools

The in-app Doctor, Quick report, playback/network and game graphics diagnostic
panels have been removed, including stress gestures, throughput benchmarks,
scoped log collection, stage-timing histories and browser scheduling heartbeat.
The optional playback jitter buffer/audio clock and native720 experiment are
also removed. There is no presentation selector; low-latency Live is the only
presentation path. Normal FPS/byte counters needed by the badge and Auto remain.
The host `/hoststat` endpoint is unchanged but is not polled by the frontend.

No cache key, emulator image, account settings or userdata format changes are
required. A runner-side bottleneck investigation has not been implemented as
part of this cleanup. It would require a separate scoped change.

## Validation

```sh
node --import tsx --test tests/*.test.ts
npm run lint
npm run build
```

Optional real-Chromium integration:

```sh
npm install --no-save --package-lock=false playwright-core @sparticuz/chromium
npm run dev
# another terminal (or set TOUCH_TEST_ORIGIN for a different port):
node tests/touch.browser.mjs
```

Component tests use stateful mocked Android transport to validate touch,
backpressure, decoder recovery, manual pins, native-panel restoration,
ordered encoder cleanup, hidden-tab suspension and physical-device exclusion.
They also assert removed diagnostic/experimental controls are absent.
Separately, actual Chromium WebCodecs decodes 54 H.264 frames across rotation,
Full HD and reconnects, plus a six-frame compressed burst; screenshots and PTS
are checked. Native VideoFrame bursts verify latest-frame presentation. These
controlled tests do not establish smooth playback over the user's live bridge.

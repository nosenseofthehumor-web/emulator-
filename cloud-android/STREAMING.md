# Browser video and touch recovery

The browser uses scrcpy H.264, WebCodecs and direct VideoFrame-to-2D-canvas
presentation. Decode acceleration remains a browser decision. Rendering Android
itself still happens on the remote emulator; this does not add a cloud GPU.
Doctor identifies this implementation as `stream-engine: live-canvas-5.1`.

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

## Live canvas 5.1: optional adaptive paced playback

Beside Stream quality, **Presentation mode** now offers:

- **Live · low latency** (default each page load): existing latest-frame RAF
  rendering; no added video buffer.
- **Playback · paced +120 ms**: a small decoded-frame jitter buffer, scheduled by
  guest PTS against a shared browser clock. It changes presentation, NOT encoder
  FPS/bitrate/resolution, guest display, apps, cache or runner configuration.
  Switching presentation does not restart the scrcpy encoder.

Playback targets 120 ms of additional playout delay. Up to six decoded frames
and a maximum 250 ms queued PTS span are retained. On each display tick, only
one frame is painted; expired history is closed instead of replayed as a burst.
Version 5 field reports showed worse throughput in Playback than Live and many
clock resyncs. Version 5.1 therefore fails open to live presentation rather than
adding another 120 ms wait after every delivery hole. It clears obsolete audio/
video scheduling and presents the next frame on the next RAF when a deadline is
>150 ms overdue / >400 ms ahead, a decoded arrival gap exceeds 250 ms, or the
arrival/source-gap mismatch exceeds 120 ms. Source PTS regressions also trigger
this path. The selected quality and presentation selector do not change.

While recovering, subsequent unstable frames remain on the live path without
repeated clock resets. Buffering resumes only after one second of healthy video
arrivals (not just a timer elapsing without data). Quick report shows state
`recovering`, `touch`, `buffered` or `live` and target buffer 0 during bypass.
These are safety bounds, not a guarantee of constant 120 ms glass-to-glass
latency. A 685 ms upstream delivery hole will still be visible. No interpolation or synthetic frames are generated, and the
20-FPS Detail preset remains a 20-FPS request.

Pointer Down flushes pending playout and uses the live presenter throughout the
hold. Up/Cancel, scrolling and navigation keys keep low latency for another
400 ms; incoming frames then re-establish the buffered timeline automatically.
The presentation selector stays on Playback during this temporary bypass. Lost
capture/cancellation releases the hold too. Screenshots and input coordinates
still use native decoded/canvas dimensions. Manual quality stays pinned.

When audio is enabled, Opus output and PCM buffers use guest packet PTS on the
same mapping as video. AudioContext output latency is compensated when the
browser reports it (bounded to 100 ms). Already scheduled audio nodes are
stopped on touch, mode change, codec reset/resync or disposal so they cannot
continue playing an old buffered epoch. Audio cannot repeatedly reanchor the
video clock; late/out-of-window chunks are dropped, and scheduling is bounded
to 450 ms ahead / 32 sources. Missing audio PTS uses arrival-based delay instead
of assuming a synthetic zero timestamp matches the video epoch. This is best-
effort sync, not measured lip-sync: guest timestamp compatibility and real audio
output latency still require validation on the actual runner/browser. If packet
PTS epochs are incompatible, audio may be dropped in Playback; Live remains an
immediate fallback. Android sound/audio settings are never changed.

The Quick report identifies selected presentation, current target buffer (0
while touch bypasses), queued decoded frames and resync count (explicit session lifetime total plus
count in the last sample, not an assumed 15-second rate). Switching Live/Playback
clears the UI comparison history and discards the encoder stats interval that
straddles the change. No encoder restart or arrival-drift rebaseline is required. Canvas wait now
explicitly includes intentional playout buffering. A passive 100 ms browser
heartbeat records local scheduling lateness and recent maxima, excluding hidden
periods. It adds no host/guest probes or network traffic, and is cancelled on
session teardown. This can expose local callback stalls but cannot by itself
identify network vs bridge vs Android delays. There is no new bridge-side timing
endpoint in this revision.

Native-mode startup waits for the asynchronous device-type probe instead of
recording a false failure while the emulator is still unknown. Successful video
startup clears stale stream errors. Physical devices still cannot enter native
panel modes.

Test: use one viewer, keep your existing Detail/audio/sharpening settings,
select Playback, play the same scene, then copy the default Quick report. Verify
`live-canvas-5.1` and `presentation: playback`. Pause before closing/reloading to
restore display overrides; presentation defaults back to Live on reload.

## Live canvas 4: decoder submission and stage timing

This revision keeps the same scrcpy H.264 transport, quality settings, native
panel leases, audio and input controls. It replaces the browser's decoder
wrapper, not the runner/image/codec server. No app or account data is changed.

The previously used library submitted chunks without a decode-queue bound,
assigned every H.264 chunk timestamp zero, and reset the native decoder on an
ordinary keyframe whenever a decode submission was still queued. These are
verified code-path behaviours, **not proof that they caused the user's host
load or all observed YouTube stalls**.

The new H.264 adapter:

- Uses encoder-relative microsecond PTS, including the first Annex B SPS/PPS +
  keyframe. It resets/reconfigures on a codec configuration, not on each normal
  keyframe. This avoids throwing away queued reference work at every IDR.
- Bounds WebCodecs **decode submission queue** to three chunks. It waits for a
  `dequeue` event instead of accumulating submissions, never arbitrarily drops
  delta packets, and fails after 3 seconds without capacity so normal bounded
  session recovery can run. Disposing/errors reject pending writes immediately.
  `decodeQueueSize` is not total native buffers or output frame count. This
  backpressure may propagate upstream into ADB; it cannot eliminate host/network
  backlog or manufacture missing frames.
- Hands native output to the existing latest-frame RAF presenter synchronously,
  without the library's additional draw-in-progress queue and RAF counter.
  At most one decoded display frame waits for the next paint; capture retains
  a separate latest clone for screenshots. Original/clone ownership is explicit.
- Does not clear the displayed canvas merely because an SPS resize notification
  arrived. Dimensions change at actual paint; touch coordinates still use the
  current canvas dimensions.
- Keeps the selected quality pinned during all hardware-preferred / default /
  software decoder recovery attempts. The report shows the requested decoder
  preference, which is NOT a claim of actual hardware acceleration.

Quick stream report now includes source PTS gaps, browser input gaps after ADB
demux, native submit-to-output time, submission wait, output gaps, canvas RAF
wait, draw submission cost, and presented-frame gaps. Timings show mean/p95/max
for the latest sample plus stage maxima over recent samples. Arrays are bounded
to 120 observations per stage and reset at each stats sample; the core timing collector adds
no interval, network call, motion test or CPU benchmark. Version 5 separately
adds the passive browser-only scheduling heartbeat described above. A zero summary means no
observations or sub-ms values, not proof that an idle stage is fast.

Important limits: input timing includes local scheduling/backpressure, not just
network transit; source PTS is encoder timing, not app-produced FPS; canvas draw
time does not measure GPU completion; these are not glass-to-glass or audio/video
sync measurements. A requested 20-FPS stream still cannot reproduce 30/60-FPS
YouTube motion. Sustained live improvement remains unverified until tested on
the actual runner with the same scene/settings.

## Lower-load Detail mode (recommended next comparison)

The native720 field report showed a saturated host (97% busy) and stalled
video. That does not isolate a single bottleneck, but is not evidence that
requesting still more pixels/FPS will help.

Choose **Detail · 536×1168 · up to 20 FPS (lower load)** on an emulator. It
requests native H.264 at 6 Mbps, 20 FPS, with no longest-side cap and no silent
encoder-error downsizing. Both dimensions are multiples of eight to avoid the
predictable capture rounding of the originally proposed 540×1170 panel. This
is approximately 55% less requested pixel throughput than 720×1560 at 25 FPS,
not a guarantee of 55% less CPU usage or better live frame rate. Android still
renders on the same software GPU. Verify actual decoded dimensions.

Like the native720 experiment, this mode verifies the guest panel and restores
its previous size/density on Pause/exit. No app data, login, system image,
workflow or cache key is changed. Unlike the experiment, the manual Detail
choice is remembered; other manually selected quality modes are not changed.
Pause before reload/tab closure so restoration can complete while connected.

### Reduce wasted encoder work

- Startup and teardown now share a queue per ADB connection. Quality switches,
  decoder recovery and cancelled startups wait for prior cleanup before starting
  the replacement. Existing low-level scrcpy cleanup remains bounded/best-effort
  if the transport itself fails; this cannot prove there are no orphan guest
  processes on an inaccessible runner.
- A hidden tab stops its video/audio session (or screenshot loop), not just its
  canvas paints. Returning to the visible tab resumes the SAME selected quality
  on a fresh canvas; it does not switch to Auto or change governor thresholds.
  Android and its apps continue running. The display lease is retained while
  hidden; Pause still releases it.
- This is **not** a device-wide/cross-origin viewer lock. Two visible windows,
  an older production client, or another browser can still run two streams.
  Pause/close the other viewer before testing. No bridge upgrade/restart is
  required for these frontend changes.

### Measure without a stress test

The default **Device diagnostics** button now opens **Quick stream report**.
It reads existing presentation samples (up to 15 recent samples/15 seconds),
requested encoder settings, and two plain read-only `wm` queries. It does not
swipe, run the 400 MB throughput benchmark, sample CPU or restart apps. Scroll
the scene yourself, then copy this report. A 0-FPS sample remains visible in
the toolbar rather than hiding the FPS badge. Arrival drift with no new packets
is explicitly labelled potentially stale, not continuous end-to-end latency.

The previous heavy report remains available as **Motion / CPU test**. It adds
load and injects gestures, so run it deliberately, not as a baseline of ordinary
scrolling. Playback/network and game graphics diagnostics remain separate.

## Optional native 720×1560 experiment

On a connected emulator, choose **Test · native 720×1560 · 25 FPS** in Stream
quality. This uses the existing scrcpy pipeline, not a new host encoder:

- Android `wm size 720x1560`, `wm density 300`, verified by readback before
  streaming. The connection itself must report `ro.kernel.qemu=1`.
- H.264 at 8 Mbps / up to 25 fps requested, `maxSize=0`, with scrcpy's automatic
  encoder-error downsizing disabled. All three decoder attempts retain this
  preset. Encoder alignment/rotation may affect decoded dimensions; verify the
  FPS badge tooltip and Doctor's panel/stream lines rather than assuming 1:1.
- Existing presentation, touch, audio and manual quality pinning stay in use.
  No workflow/cache key, emulator image, userdata or account settings change.
  Android may recreate an activity when its logical display changes.
- Previous size AND density overrides are captured once, before the test, not
  again during decoder recovery. **Pause** restores exactly those overrides
  (or resets each independently if it previously had no override). Resume
  re-enters the experiment. Selecting another quality restores first, then
  that quality can apply its own intended panel (including FHD/display fit).
- Disconnect waits for verified restoration before calling the parent to close
  ADB. React unmount also schedules restoration. Keep the tab and bridge alive
  until restoration completes: browser closure/crash or a dead transport cannot
  guarantee delivery of cleanup commands. The backup is connection-local, not
  durable across a page reload. Pause before closing/reloading the tab.
- Display commands share one serialized queue. A shell timeout does not advance
  past a command that may still execute later; restoration waits behind it.
  Failed restoration keeps its backup for a retry rather than assuming success.
- This experimental selection is not saved as the next page-load default.

Compare the same moving/scrolling scene against your previous mode, with the
same audio setting. Record presented FPS, decoded dimensions, kbps and lag from
the badge/Doctor. Compare after startup warm-up, not on a static screen. This
mode renders more guest pixels than Crisp; it is **not** a promise of smoother
playback on a CPU-only runner. Live cloud performance still requires a real
runner/browser measurement.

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

The native720 tests additionally exercise rollback, late shell writes, repeated
decoder attempts, pause/resume, screenshot exit, Disconnect-before-close,
React unmount and physical-device exclusion, using a stateful mock guest.

Detail/queue/quick-report tests cover reduced native encoder settings, strict
display rollback, delayed encoder teardown, hidden-tab stop/resume at pinned
quality, 3px touch movement at Detail dimensions, read-only report commands,
0-FPS telemetry, stale drift and bounded shell-report timeouts. Browser guest
transport is mocked; live runner quality remains to be measured.

Live canvas 4 validation also covers native queue capacity/dequeue, ordinary
keyframes retaining queued dependencies, exact output PTS, blocked-write
cancellation/error/timeout, and bounded timing histories. Real Chromium tests
decode 54 paced H.264 frames and an additional 6-frame compressed burst with
native WebCodecs, validate screenshots, and assert submission queue <=3.
These real decoder tests do not use a cloud Android transport.

Paced-playback validation adds deterministic tests for PTS-spaced bursts,
frame-count/span bounds, large-stall reanchors, touch cooldown, exact resource
cleanup, audio PTS scheduling/cancellation, raw timestamp fallback and passive
heartbeat disposal. Chromium additionally decodes three compressed H.264 frames
arriving as a burst and verifies spaced presentation, renders two AudioBuffers
through a real offline WebAudio graph at the shared 120 ms timeline, and checks
UI mode switches do not start another encoder. Delayed emulator detection is
covered without false/stale errors. These are controlled tests, not proof of
smooth cloud YouTube or real-device lip-sync.

Version 5.1 recovery tests additionally replay two 700 ms delivery holes and
verify the returning frames paint on the next tick (no new 120 ms hold), old
audio is cancelled, repeated unstable arrivals do not repeatedly reset the
clock, and one second of healthy arrivals is required before rebuffering. Mode
switch tests verify old/partial comparison samples are discarded without a new
guest encoder. This corrects a playback-policy weakness, not the upstream gaps.

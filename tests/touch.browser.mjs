// Local real-Chromium integration test. Does NOT connect to Android.
// Start `npm run dev`, then install optional test tools (no lockfile changes):
// npm install --no-save --package-lock=false playwright-core @sparticuz/chromium
// node tests/touch.browser.mjs
import assert from 'node:assert/strict';
import chromium, { inflate } from '@sparticuz/chromium';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { chromium as playwright } from 'playwright-core';

const origin = process.env.TOUCH_TEST_ORIGIN || 'http://localhost:3000';
// The sandbox is minimal Linux; use the browser package's bundled NSS libraries.
const libs = await inflate(fileURLToPath(new URL('../node_modules/@sparticuz/chromium/bin/al2023.tar.br', import.meta.url)));
const browser = await playwright.launch({ env: { ...process.env, LD_LIBRARY_PATH: `${join(libs, 'lib')}:${process.env.LD_LIBRARY_PATH || ''}` }, executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const componentSource = await (await page.request.get(`${origin}/src/components/webadb/WebAdbScreenPanel.tsx`)).text();
  const mainSource = await (await page.request.get(`${origin}/src/main.tsx`)).text();
  const reactPath = componentSource.match(/"([^"]*\/react\.js[^"]*)"/)[1];
  const reactDomPath = mainSource.match(/"([^"]*\/react-dom_client\.js[^"]*)"/)[1];
  const errors = [];
  page.on('pageerror', (error) => { errors.push(error.message); console.error('PAGE ERROR:', error.stack); });
  page.on('console', message => { if (message.type() === 'error') console.error('CONSOLE:', message.text()); });
  await page.route('**/src/utils/scrcpyStream.ts*', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    assert.ok(body.includes('export async function startScrcpySession('));
    body = body.replace('export async function startScrcpySession(', 'async function unusedRealStartScrcpySession(');
    body = body.replace(/export function isScrcpyWebCodecsSupported\(\) \{[^}]*\}/, 'export function isScrcpyWebCodecsSupported() { return true; }');
    body += '\nexport async function startScrcpySession(options) { return window.__startSession(options); }\n';
    await route.fulfill({ response, body });
  });
  await page.route('**/__touch-test*', (route) => route.fulfill({ contentType: 'text/html', body: `
    <html><head><link rel="stylesheet" href="/src/index.css"></head><body><div id="root"></div>
    <script type="module">
      import { injectIntoGlobalHook } from '/@react-refresh';
      injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const React = (await import('${reactPath}')).default;
      const { createRoot } = (await import('${reactDomPath}')).default;
      window.__writes = []; window.__releases = []; window.__active = 0; window.__peak = 0; window.__blocked = false;
      window.__liveSessions = 0; window.__peakSessions = 0; window.__blockDispose = false; window.__disposeWaiters = []; window.__blockStart = false; window.__startWaiters = [];
      window.__presentationModes = []; window.__interactions = [];
      window.__display = { size: null, density: null };
      window.__sessions = []; window.__failNext = 0; window.__commits = 0; window.__shell = [];
      window.__startSession = async (options) => {
        const { canvas, onResize } = options;
        window.__sessions.push(options); window.__latest = options;
        if (window.__failNext-- > 0) throw new Error('Simulated decoder failure');
        if (window.__blockStart) await new Promise(resolve => window.__startWaiters.push(resolve));
        const [w, h] = options.preset === 'native720' ? [720, 1560] : options.preset === 'detail' ? [536, 1168] : [720, 1600];
        canvas.width = w; canvas.height = h; onResize(w, h);
        window.__peakSessions = Math.max(window.__peakSessions, ++window.__liveSessions);
        let disposePromise;
        return { decoder: {framesRendered: 1}, resumeAudio() {}, setPresentationMode(mode) { window.__presentationModes.push(mode); }, interact(active) { window.__interactions.push(active); }, dispose() {
          return disposePromise ??= (async () => {
            if (window.__blockDispose) await new Promise(resolve => window.__disposeWaiters.push(resolve));
            window.__liveSessions--;
          })();
        }, controller: {
          async injectTouch(sample) {
            window.__writes.push(sample); window.__peak = Math.max(window.__peak, ++window.__active);
            if (window.__blocked) await new Promise(resolve => window.__releases.push(resolve));
            window.__active--;
          }
        }};
      };
      const { WebAdbScreenPanel } = await import('/src/components/webadb/WebAdbScreenPanel.tsx');
      const noop = () => {};
      const adb = { async framebuffer() { throw new Error('Mock screenshot unavailable'); }, subprocess: { noneProtocol: { async spawnWaitText(command) {
        window.__shell.push(command);
        if (command === 'getprop ro.kernel.qemu') {
          if (location.search.includes('slowprobe') && !window.__didBlockProbe) {
            window.__didBlockProbe = true;
            await new Promise(resolve => { window.__probeWaiter = resolve; });
          }
          return location.search.includes('physical') ? '0' : '1';
        }
        if (command === 'wm size') return 'Physical size: 360x800' + (window.__display.size ? String.fromCharCode(10) + 'Override size: ' + window.__display.size : '');
        if (command === 'wm density') return 'Physical density: 160' + (window.__display.density ? String.fromCharCode(10) + 'Override density: ' + window.__display.density : '');
        if (command.startsWith('wm size ')) window.__display.size = command.slice(8) === 'reset' ? null : command.slice(8);
        if (command.startsWith('wm density ')) window.__display.density = command.slice(11) === 'reset' ? null : command.slice(11);
        return '';
      } } } };
      window.__root = createRoot(document.getElementById('root'));
      window.__root.render(React.createElement(React.Profiler, { id: 'panel', onRender: () => window.__commits++ }, React.createElement(WebAdbScreenPanel, {
        adb, deviceInfo: { model: 'Touch test', androidVersion: '16', screenWidth: 720, screenHeight: 1600, transportKind: 'cloud' },
        connecting: false, connectStep: '', connectError: null, cloudBackendMode: 'actions', autoStopPolicy: 'manual', wholeScreen: true,
        onChangeCloudBackendMode: noop, onChangeAutoStopPolicy: noop, onToggleWholeScreen: noop,
        onConnectUsb: noop, onConnectWs: noop, onDisconnect: () => { window.__disconnectedDisplay = {...window.__display}; }, onFilesDropped: noop
      })));
    </script></body></html>` }));
  await page.goto(`${origin}/__touch-test`);
  const canvas = page.locator('canvas[tabindex="0"]');
  await canvas.waitFor();
  await page.waitForFunction(() => document.querySelector('select[aria-label="Stream quality"]')?.value.startsWith('scrcpy-'));
  // Wait for the emulator probe/startup effects to settle before exercising input.
  await page.waitForFunction(() => !document.body.innerText.includes('Starting stream'));
  const bounds = await canvas.boundingBox();
  assert.ok(bounds && bounds.width > 0 && bounds.height > 0);
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForFunction(() => window.__writes.length > 0);
  await page.mouse.move(x + 3, y + 2);
  await page.waitForFunction(() => window.__writes.some(s => s.action === 2));
  await page.mouse.up();
  await page.waitForFunction(() => window.__writes.at(-1)?.action === 1);
  let writes = await page.evaluate(() => window.__writes);
  assert.ok(writes.some(s => s.action === 2 && s.pointerX !== writes[0].pointerX), '3 CSS pixel drag must reach Android, not be swallowed by touch slop');
  assert.equal(writes.at(-1).pointerX, writes.findLast(s => s.action === 2).pointerX, 'release must not snap back to Down');

  await page.evaluate(() => { window.__writes = []; window.__peak = 0; });
  await page.mouse.down();
  await page.waitForFunction(() => window.__writes.length === 1 && window.__active === 0);
  await page.evaluate(() => { window.__blocked = true; });
  // Separate browser tasks reproduce the old fire-and-forget backlog, not just
  // coalescing many events inside one synchronous JavaScript invocation.
  await canvas.evaluate(async (element, {x, y}) => {
    for (let i = 1; i <= 120; i++) {
      element.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 1, clientX: x + i, clientY: y
      }));
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }, {x, y});
  await page.mouse.move(x + 120, y);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.__writes.length), 2, 'only Down and the first blocked Move may have reached the writer');
  await page.evaluate(() => { window.__blocked = false; window.__releases.shift()(); });
  await page.waitForFunction(() => window.__writes.at(-1)?.action === 1);
  writes = await page.evaluate(() => window.__writes);
  assert.deepEqual(writes.map(s => s.action), [0, 2, 2, 1]);
  assert.equal(writes.at(-1).pointerX, writes.at(-2).pointerX);
  assert.equal(await page.evaluate(() => window.__peak), 1);

  await page.evaluate(() => { window.__writes = []; });
  await page.mouse.down();
  await canvas.evaluate(element => element.dispatchEvent(new PointerEvent('pointercancel', {
    bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true
  })));
  await page.waitForFunction(() => window.__writes.at(-1)?.action === 3);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => window.__writes.map(s => s.action)), [0, 3]);
  await page.evaluate(() => { window.__writes = []; });
  await page.mouse.down();
  await canvas.evaluate(element => element.dispatchEvent(new PointerEvent('lostpointercapture', {
    bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true
  })));
  await page.waitForFunction(() => window.__writes.at(-1)?.action === 3);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => window.__writes.map(s => s.action)), [0, 3]);

  await page.evaluate(() => { window.__writes = []; });
  await page.mouse.click(x, y, { clickCount: 3 });
  await page.waitForFunction(() => window.__writes.filter(s => s.action === 1).length === 3);
  assert.deepEqual(await page.evaluate(() => window.__writes.filter(s => s.action !== 2).map(s => s.action)), [0, 1, 0, 1, 0, 1]);
  // Repeated dimension notifications from the real decoder must not commit a
  // whole React panel render for every video frame.
  await page.locator('.animate-ping').waitFor({ state: 'detached' });
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.__commits = 0;
  });
  await page.evaluate(async () => {
    for (let i = 0; i < 120; i++) {
      window.__latest.onResize(720, 1600);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  });
  assert.ok(await page.evaluate(() => window.__commits <= 1), 'unchanged dimensions must not commit a panel render per video frame');

  const baseline = await page.evaluate(() => window.__sessions.length);
  await page.evaluate(() => {
    window.__failNext = 2;
    window.__latest.onError(new Error('Simulated live stream termination'));
  });
  await page.getByRole('button', { name: 'Use screenshots', exact: true }).waitFor();
  assert.ok((await page.locator('select[aria-label="Stream quality"]').inputValue()).startsWith('scrcpy-'), 'video failures must not silently switch to screenshots');
  assert.equal(await page.evaluate((baseline) => {
    const attempts = window.__sessions.slice(baseline - 1);
    return new Set(attempts.map(attempt => attempt.canvas)).size;
  }, baseline), 3, 'each decoder retry must get a different canvas');
  assert.deepEqual(await page.evaluate((baseline) => window.__sessions.slice(baseline).map(attempt => attempt.decoderAcceleration), baseline), ['no-preference', 'prefer-software']);
  await page.getByRole('button', { name: 'Retry video', exact: true }).click();
  await page.waitForFunction((baseline) => window.__sessions.length >= baseline + 3 && !document.body.innerText.includes('Live video unavailable'), baseline);
  assert.equal(await page.evaluate(() => window.__latest.decoderAcceleration), 'prefer-hardware');

  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-1080p');
  await page.waitForFunction(() => window.__latest.preset === 'fhd');
  assert.ok(await page.evaluate(() => window.__shell.includes('wm size 1080x1920')));
  assert.ok(await page.evaluate(() => window.__shell.includes('wm density 480')));

  // Lower-load detail mode keeps native pixels, manual pin and original
  // display restoration through all decoder attempts.
  const detailStart = await page.evaluate(() => { window.__failNext = 2; return window.__sessions.length; });
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-detail');
  await page.waitForFunction(n => window.__sessions.length === n + 3 && window.__liveSessions === 1, detailStart);
  assert.deepEqual(await page.evaluate(n => window.__sessions.slice(n).map(s => s.preset), detailStart), ['detail', 'detail', 'detail']);
  assert.deepEqual(await page.evaluate(() => window.__display), { size: '536x1168', density: '240' });
  assert.equal(await page.evaluate(() => localStorage.getItem('droidpocket_stream_quality')), 'scrcpy-detail');
  const beforePresentation = await page.evaluate(() => window.__sessions.length);
  await page.locator('select[aria-label="Presentation mode"]').selectOption('playback');
  await page.waitForFunction(() => window.__presentationModes.at(-1) === 'playback');
  assert.equal(await page.evaluate(() => window.__sessions.length), beforePresentation, 'presentation switch must not restart guest encoder');
  assert.equal(await page.locator('select[aria-label="Stream quality"]').inputValue(), 'scrcpy-detail');
  const detailBounds = await canvas.boundingBox();
  await page.evaluate(() => { window.__writes = []; });
  await page.mouse.move(detailBounds.x + detailBounds.width / 2, detailBounds.y + detailBounds.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => window.__writes.length > 0);
  await page.mouse.move(detailBounds.x + detailBounds.width / 2 + 3, detailBounds.y + detailBounds.height / 2);
  await page.waitForFunction(() => window.__writes.some(s => s.action === 2));
  await page.mouse.up();
  await page.waitForFunction(() => window.__writes.at(-1)?.action === 1);
  const detailTouches = await page.evaluate(() => window.__writes);
  assert.ok(Math.abs(detailTouches[0].pointerX - 268) <= 2 && Math.abs(detailTouches[0].pointerY - 584) <= 2);
  assert.ok(detailTouches.some(s => s.action === 2 && s.pointerX > detailTouches[0].pointerX), 'small Detail drag reaches guest at native coordinates');

  assert.deepEqual(await page.evaluate(() => window.__interactions.slice(-2)), [true, false], 'touch temporarily bypasses playout delay');
  await page.evaluate(() => window.__latest.onStats({fps: 1, rx: 1, skipped: 0, width: 536, height: 1168, kbps: 100, lagMs: 20}));
  await page.locator('select[aria-label="Presentation mode"]').selectOption('live');
  await page.waitForFunction(() => window.__presentationModes.at(-1) === 'live');
  await page.getByRole('button', { name: 'Device diagnostics', exact: true }).click();
  await page.getByText('presented: no fresh video samples within 15s', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(async () => {
    const { PipelineProbe } = await import('/src/utils/pipelineProbe.ts');
    for (let i = 0; i < 3; i++) {
      const probe = new PipelineProbe();
      probe.input(0, 0n); probe.input(50, 50000n); probe.output(55, 52); probe.present(60, 5, 1);
      window.__latest.onStats({fps: 20, rx: 20, skipped: 0, width: 536, height: 1168, kbps: 4500, lagMs: 20, pipeline: probe.sample(0, 'prefer-hardware')});
    }
  });
  const beforeQuick = await page.evaluate(() => window.__shell.length);
  await page.getByRole('button', { name: 'Device diagnostics', exact: true }).click();
  await page.getByText('Quick stream report · read-only · no motion/CPU stress test', { exact: false }).waitFor();
  await page.getByText('mean 20 fps', { exact: false }).waitFor();
  await page.getByText('decode submit→output', { exact: false }).waitFor();
  await page.getByText('recent stage maxima (ms): source gap 50 · input gap 50', { exact: false }).waitFor();
  assert.deepEqual(await page.evaluate(n => window.__shell.slice(n), beforeQuick), ['wm size', 'wm density'], 'default Doctor must not swipe or run CPU benchmarks');
  assert.ok(await page.getByText('20 fps · 6 Mbps · maxSize=0', { exact: false }).count());
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => window.__latest.onStats({fps: 0, rx: 0, skipped: 0, width: 536, height: 1168, kbps: 0, lagMs: 18831}));
  await page.getByText('0 fps', { exact: true }).waitFor();
  assert.equal(await page.locator('select[aria-label="Stream quality"]').inputValue(), 'scrcpy-detail');

  // Visibility stops the encoder, not just painting. Returning recreates one
  // session at the SAME selected quality. Android itself is not stopped.
  const beforeHidden = await page.evaluate(() => window.__sessions.length);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', {configurable: true, value: true}); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(() => window.__liveSessions === 0);
  assert.equal(await page.locator('select[aria-label="Stream quality"]').inputValue(), 'scrcpy-detail');
  assert.equal(await page.evaluate(() => window.__sessions.length), beforeHidden);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', {configurable: true, value: false}); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(n => window.__sessions.length > n && window.__liveSessions === 1, beforeHidden);
  assert.equal(await page.evaluate(() => window.__latest.preset), 'detail');

  // Make teardown slow. A replacement must wait, not run two guest encoders.
  const beforeReplace = await page.evaluate(() => { window.__blockDispose = true; return window.__sessions.length; });
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-1080p');
  await page.waitForFunction(() => window.__disposeWaiters.length === 1);
  assert.equal(await page.evaluate(() => window.__sessions.length), beforeReplace);
  assert.equal(await page.evaluate(() => window.__liveSessions), 1);
  await page.evaluate(() => { window.__blockDispose = false; window.__disposeWaiters.shift()(); });
  await page.waitForFunction(n => window.__sessions.length === n + 1 && window.__latest.preset === 'fhd', beforeReplace);
  assert.equal(await page.evaluate(() => window.__peakSessions), 1);
  assert.deepEqual(await page.evaluate(() => window.__display), { size: '1080x1920', density: '480' });
  // Simulate a startup resolving late after React has cancelled it. Its new
  // session must be disposed fully before the next quality is allowed to start.
  const beforeLate = await page.evaluate(() => { window.__blockStart = true; return window.__sessions.length; });
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-fast');
  await page.waitForFunction(() => window.__startWaiters.length === 1);
  await page.evaluate(() => { window.__blockDispose = true; });
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-1080p');
  assert.equal(await page.evaluate(() => window.__sessions.length), beforeLate + 1);
  await page.evaluate(() => { window.__blockStart = false; window.__startWaiters.shift()(); });
  await page.waitForFunction(() => window.__disposeWaiters.length === 1);
  assert.equal(await page.evaluate(() => window.__sessions.length), beforeLate + 1);
  await page.evaluate(() => { window.__blockDispose = false; window.__disposeWaiters.shift()(); });
  await page.waitForFunction(n => window.__sessions.length === n + 2 && window.__latest.preset === 'fhd' && window.__liveSessions === 1, beforeLate);
  assert.equal(await page.evaluate(() => window.__peakSessions), 1);
  console.log('PASS Detail: pinned 3-attempt native panel, read-only quick report, visible 0-fps badge, hidden encoder suspension/resume, serialized slow teardown; peak live mock encoders = 1.');

  // Reversible native panel test through real component lifecycle. These are
  // mock guest commands, not measurements of an actual emulator's frame rate.
  const nativeStart = await page.evaluate(() => {
    window.__failNext = 2;
    return window.__sessions.length;
  });
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-native720');
  await page.waitForFunction(n => window.__sessions.length === n + 3 && !document.body.innerText.includes('Starting stream'), nativeStart);
  assert.deepEqual(await page.evaluate(n => window.__sessions.slice(n).map(s => s.preset), nativeStart), ['native720', 'native720', 'native720'], 'native mode must never silently retry with safe/downscaled video');
  assert.deepEqual(await page.evaluate(() => window.__display), { size: '720x1560', density: '300' });
  assert.notEqual(await page.evaluate(() => localStorage.getItem('droidpocket_stream_quality')), 'scrcpy-native720', 'experiment requires explicit opt-in on each page load');
  await page.getByRole('button', { name: 'Pause stream', exact: true }).click();
  await page.waitForFunction(() => window.__display.size === '1080x1920' && window.__display.density === '480');
  await page.getByRole('button', { name: 'Resume stream', exact: true }).click();
  await page.waitForFunction(() => window.__display.size === '720x1560' && document.querySelector('canvas[tabindex="0"]')?.height === 1560);
  // Touch still uses native decoded dimensions, not old FHD coordinates.
  const nativeBounds = await canvas.boundingBox();
  await page.evaluate(() => { window.__writes = []; });
  await page.mouse.click(nativeBounds.x + nativeBounds.width / 2, nativeBounds.y + nativeBounds.height / 2);
  await page.waitForFunction(() => window.__writes.at(-1)?.action === 1);
  const nativeTouch = await page.evaluate(() => window.__writes.at(-1));
  assert.ok(Math.abs(nativeTouch.pointerX - 360) <= 2);
  assert.ok(Math.abs(nativeTouch.pointerY - 780) <= 2);
  await page.locator('select[aria-label="Stream quality"]').selectOption('fb-5');
  await page.waitForFunction(() => window.__display.size === '1080x1920' && window.__display.density === '480');
  console.log('PASS native720: verified panel request, 3 pinned decoder attempts, pause/resume and screenshot-exit restore previous size/density; no saved experimental preference.');

  // The session controller above was mocked. Separately exercise REAL H.264
  // WebCodecs decoding, drawing, rotation, Full HD and repeated disposal.
  const fixtures = JSON.parse(await readFile(new URL('./fixtures/video-h264.json', import.meta.url), 'utf8'));
  const decoded = await page.evaluate(async (fixtures) => {
    const { runVideoSmoke } = await import('/tests/videoHarness.ts');
    return runVideoSmoke(fixtures);
  }, fixtures);
  assert.equal(decoded.length, 9);
  assert.ok(decoded.every(result => result.frames === 6));
  assert.equal(decoded.filter(result => result.width === 1920 && result.height === 1080).length, 3);
  const decodeBurst = await page.evaluate(async fixture => {
    const { runDecodeBurst } = await import('/tests/videoHarness.ts');
    return runDecodeBurst(fixture);
  }, fixtures[0]);
  assert.deepEqual(decodeBurst.timestamps, fixtures[0].packets.map((_, i) => i * 100000), 'real H.264 decode must retain encoder timestamp intervals');
  assert.equal(decodeBurst.sample.decoded, fixtures[0].packets.length);
  assert.ok(decodeBurst.sample.queuePeak <= 3, 'real WebCodecs submission must stay bounded');
  assert.ok(decodeBurst.presented > 0);
  console.log('PASS bounded native H.264 burst: all reference-dependent frames decoded, PTS preserved, native submission queue <=3; decoded screenshots also validated.');

  const paced = await page.evaluate(async fixture => {
    const { runPacedVideo } = await import('/tests/videoHarness.ts');
    return runPacedVideo(fixture);
  }, fixtures[0]);
  assert.equal(paced.decoded, 3); assert.equal(paced.dropped, 0); assert.equal(paced.queued, 0);
  assert.ok(paced.paints[1] - paced.paints[0] >= 25 && paced.paints[2] - paced.paints[1] >= 25, 'real compressed arrival burst must be paced, not painted as a burst');
  const audioSmoke = await page.evaluate(async () => (await import('/tests/videoHarness.ts')).runAudioPlayoutSmoke());
  assert.equal(audioSmoke.videoTarget, 120); assert.equal(audioSmoke.before, 0);
  assert.equal(audioSmoke.during, 0.5); assert.equal(audioSmoke.second, 0.25); assert.equal(audioSmoke.after, 0);
  const heartbeat = await page.evaluate(async () => {
    const { PipelineProbe } = await import('/src/utils/pipelineProbe.ts');
    const { observeBrowserScheduling } = await import('/src/utils/browserScheduling.ts');
    const probe = new PipelineProbe(), stop = observeBrowserScheduling(probe);
    try {
      await new Promise(r => setTimeout(r, 120));
      const until = performance.now() + 200;
      while (performance.now() < until) {} // Controlled local browser stall, no Android connection.
      await new Promise(r => setTimeout(r, 150));
      return probe.sample(0, 'no-preference').browserDelayMs.max;
    } finally { stop(); }
  });
  assert.ok(heartbeat >= 80, 'passive heartbeat must expose local scheduling stalls');
  console.log('PASS playback: real H.264 burst presents at spaced PTS; native offline WebAudio aligns to shared 120ms clock; passive heartbeat detects a controlled local stall.');

  const burst = await page.evaluate(async () => {
    const { runPresentationBurst } = await import('/tests/videoHarness.ts');
    return runPresentationBurst();
  });
  assert.equal(burst.beforePaint, 0);
  assert.equal(burst.afterPaint, 1);
  assert.equal(burst.coalesced, 119);
  assert.ok(Math.abs(burst.red - 119) <= 1, 'display must contain the newest frame, not the oldest queued frame');

  // Advance only the governor's monotonic clock, not browser/network timers.
  // The actual component effects and stats handlers remain under test.
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-fast');
  await page.waitForFunction(() => window.__latest.preset === 'fast');
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.__realNow = performance.now.bind(performance);
    window.__clockOffset = 20000;
    Object.defineProperty(performance, 'now', { configurable: true, value: () => window.__realNow() + window.__clockOffset });
  });
  let starts = await page.evaluate(() => window.__sessions.length);
  for (let i = 0; i < 4; i++) await page.evaluate(async () => {
    window.__clockOffset += 1000;
    window.__latest.onStats({ fps: 10, rx: 10, skipped: 0, kbps: 2000, lagMs: 4000, width: 720, height: 1600 });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.equal(await page.locator('select[aria-label="Stream quality"]').inputValue(), 'scrcpy-fast', 'manual quality must not be overridden by Auto');
  assert.equal(await page.evaluate(() => window.__sessions.length), starts, 'bad stats must not restart a manually pinned stream');

  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-auto');
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.__clockOffset += 20000;
  });
  starts = await page.evaluate(() => window.__sessions.length);
  for (let i = 0; i < 3; i++) await page.evaluate(async () => {
    window.__clockOffset += 1000;
    window.__latest.onStats({ fps: 25, rx: 50, skipped: 25, kbps: 2000, lagMs: 0, width: 720, height: 1600 });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.equal(await page.evaluate(() => window.__sessions.length), starts, 'healthy Auto with coalesced frames must not downgrade/restart');
  await page.evaluate(() => { Object.defineProperty(performance, 'now', { configurable: true, value: window.__realNow }); });
  const beforePlayback = await page.evaluate(() => window.__shell.length);
  await page.getByRole('button', { name: 'Playback diagnostics', exact: true }).click();
  await page.getByText('Playback / network diagnostics (read-only)', { exact: false }).waitFor();
  const playbackCommands = await page.evaluate((start) => window.__shell.slice(start), beforePlayback);
  assert.ok(playbackCommands.some(command => command === 'dumpsys connectivity'));
  assert.ok(playbackCommands.every(command => /^(date -u|settings get|dumpsys (connectivity|package)|pidof |logcat -d)/.test(command)), 'playback diagnostics must be read-only, with no motion test or external probe');
  assert.deepEqual(errors, []);
  console.log('PASS real Chromium / actual React canvas handlers: small drag, release coordinates, 120-move backpressure, cancellation, lost capture, rapid taps; peak outstanding touch writes = 1. Android transport is mocked.');
  console.log('PASS recovery: fresh retry canvases, decoder preferences, explicit failure UI, manual retry, real FHD panel commands, at most one React commit for 120 identical dimension updates.');
  console.log('PASS actual software H.264 decoding/drawing: 54 frames, portrait, landscape and 1920x1080, across 3 decoder lifecycles.');
  console.log('PASS read-only playback diagnostics entry: no motion probe, account changes or external requests.');
  console.log('PASS display pacing: 120 native VideoFrames coalesce to one latest-frame paint; manual quality stays pinned under distress; healthy Auto coalescing causes no restart.');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  // Explicit Disconnect must restore while ADB is still connected, before
  // handing control back to the parent (which may immediately close ADB).
  const beforeDisconnect = await page.evaluate(() => ({...window.__display}));
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-native720');
  await page.waitForFunction(() => window.__display.size === '720x1560');
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.waitForFunction(() => !!window.__disconnectedDisplay);
  assert.deepEqual(await page.evaluate(() => window.__disconnectedDisplay), beforeDisconnect);
  await page.locator('select[aria-label="Stream quality"]').selectOption('scrcpy-native720');
  await page.waitForFunction(() => window.__display.size === '720x1560');
  await page.evaluate(() => window.__root.unmount());
  await page.waitForFunction(expected => JSON.stringify(window.__display) === JSON.stringify(expected), beforeDisconnect);
  await page.evaluate(() => localStorage.setItem('droidpocket_stream_quality', 'scrcpy-detail'));
  await page.goto(`${origin}/__touch-test?slowprobe`);
  await page.waitForFunction(() => typeof window.__probeWaiter === 'function');
  assert.equal(await page.evaluate(() => window.__sessions.length), 0);
  assert.ok(!(await page.locator('body').innerText()).includes('Live video unavailable'), 'pending emulator probe is not a startup failure');
  await page.evaluate(() => window.__probeWaiter());
  await page.waitForFunction(() => window.__liveSessions === 1 && window.__latest.preset === 'detail');
  await page.getByRole('button', { name: 'Device diagnostics', exact: true }).click();
  await page.getByText('wm density: Physical density: 160', { exact: false }).waitFor();
  assert.equal(await page.getByText('last-video-error:', { exact: false }).count(), 0, 'successful startup clears stale errors');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Pause stream', exact: true }).click();
  await page.evaluate(() => localStorage.setItem('droidpocket_stream_quality', 'scrcpy-auto'));
  await page.goto(`${origin}/__touch-test?physical`);
  await page.waitForFunction(() => window.__sessions?.length > 0 && !document.body.innerText.includes('Starting stream'));
  assert.equal(await page.locator('option[value="scrcpy-native720"]').count(), 0);
  assert.equal(await page.locator('option[value="scrcpy-detail"]').count(), 0);
  assert.ok(await page.evaluate(() => !window.__shell.some(c => /^wm (size|density) /.test(c))), 'physical phone must not receive panel mutations');
  assert.deepEqual(errors, []);
  console.log('PASS native720 cleanup: restore before Disconnect callback and on React unmount; physical-device selector excluded and no panel mutation.');

} finally {
  await browser.close();
}

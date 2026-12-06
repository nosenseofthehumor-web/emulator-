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
  page.on('pageerror', (error) => { errors.push(error.message); console.error('PAGE ERROR:', error.message); });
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
  await page.route('**/__touch-test', (route) => route.fulfill({ contentType: 'text/html', body: `
    <html><head><link rel="stylesheet" href="/src/index.css"></head><body><div id="root"></div>
    <script type="module">
      import { injectIntoGlobalHook } from '/@react-refresh';
      injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const React = (await import('${reactPath}')).default;
      const { createRoot } = (await import('${reactDomPath}')).default;
      window.__writes = []; window.__releases = []; window.__active = 0; window.__peak = 0; window.__blocked = false;
      window.__sessions = []; window.__failNext = 0; window.__commits = 0; window.__shell = [];
      window.__startSession = async (options) => {
        const { canvas, onResize } = options;
        window.__sessions.push(options); window.__latest = options;
        if (window.__failNext-- > 0) throw new Error('Simulated decoder failure');
        canvas.width = 720; canvas.height = 1600; onResize(720, 1600);
        return { decoder: {framesRendered: 1}, resumeAudio() {}, async dispose() {}, controller: {
          async injectTouch(sample) {
            window.__writes.push(sample); window.__peak = Math.max(window.__peak, ++window.__active);
            if (window.__blocked) await new Promise(resolve => window.__releases.push(resolve));
            window.__active--;
          }
        }};
      };
      const { WebAdbScreenPanel } = await import('/src/components/webadb/WebAdbScreenPanel.tsx');
      const noop = () => {};
      const adb = { subprocess: { noneProtocol: { async spawnWaitText(command) { window.__shell.push(command); return command === 'getprop ro.kernel.qemu' ? '1' : ''; } } } };
      createRoot(document.getElementById('root')).render(React.createElement(React.Profiler, { id: 'panel', onRender: () => window.__commits++ }, React.createElement(WebAdbScreenPanel, {
        adb, deviceInfo: { model: 'Touch test', androidVersion: '16', screenWidth: 720, screenHeight: 1600, transportKind: 'cloud' },
        connecting: false, connectStep: '', connectError: null, cloudBackendMode: 'actions', autoStopPolicy: 'manual', wholeScreen: true,
        onChangeCloudBackendMode: noop, onChangeAutoStopPolicy: noop, onToggleWholeScreen: noop,
        onConnectUsb: noop, onConnectWs: noop, onDisconnect: noop, onFilesDropped: noop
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
} finally {
  await browser.close();
}

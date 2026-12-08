// Real browser/app routing test with mocked ADB connection, not a Windows boot test.
import assert from 'node:assert/strict';
import chromium, { inflate } from '@sparticuz/chromium';
import { chromium as playwright } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const origin = process.env.TOUCH_TEST_ORIGIN || 'http://localhost:3001';
const libs = await inflate(fileURLToPath(new URL('../node_modules/@sparticuz/chromium/bin/al2023.tar.br', import.meta.url)));
const browser = await playwright.launch({ env: { ...process.env, LD_LIBRARY_PATH: `${join(libs, 'lib')}:${process.env.LD_LIBRARY_PATH || ''}` }, executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const api = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', route => { api.push(route.request().url()); return route.fulfill({ json: { ok: false } }); });
  await page.route('**/src/utils/webAdb.ts*', async route => {
    const response = await route.fetch();
    let body = await response.text();
    assert.ok(body.includes('export async function connectRemoteWsAdb('));
    body = body.replace('export async function connectRemoteWsAdb(', 'async function unusedRealConnect(');
    body += '\nexport async function connectRemoteWsAdb(url, step, stopHook) { window.__localAttempt = {url, stopHook}; throw new Error("fixture unreachable"); }';
    await route.fulfill({ response, body });
  });
  await page.goto(origin);
  await page.evaluate(() => {
    localStorage.setItem('droidpocket_code_verifier_v1', 'existing-cloud-verifier');
    localStorage.setItem('droidpocket_code_owner_v1', 'existing-cloud-owner');
    localStorage.setItem('droidpocket_ws_url', 'wss://cloud.example/?token=cloud');
    localStorage.setItem('droidpocket_wake_key', 'cloud-wake');
    localStorage.setItem('droidpocket_session_id_v1', 'cloud-session');
  });
  const saved = await page.evaluate(() => ({ ...localStorage }));
  const link = `${origin}/?bridge=${encodeURIComponent('ws://127.0.0.1:7860/')}&token=local-test`;
  await page.goto(link);
  await page.waitForFunction(() => window.__localAttempt);
  assert.equal(await page.getByText('Enter your code', { exact: true }).count(), 0);
  assert.deepEqual(await page.evaluate(() => window.__localAttempt), { url: 'ws://127.0.0.1:7860/?token=local-test', stopHook: '' });
  await page.getByText(/Could not connect to Android on this PC/).waitFor();
  assert.equal(new URL(page.url()).search, '');
  assert.equal(api.length, 0, 'local failure must never fall back to cloud lifecycle');
  for (const [key, value] of Object.entries(saved)) {
    if (key.includes('code_') || key.includes('ws_url') || key.includes('wake_key') || key.includes('session_id')) {
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), value, key);
    }
  }
  await page.reload();
  await page.waitForFunction(() => window.__localAttempt);
  assert.equal(api.length, 0, 'refresh must stay local');
  // Same browser, different tab: its cloud gate must remain intact.
  const cloud = await page.context().newPage();
  await cloud.goto(origin);
  await cloud.getByText('Enter your code', { exact: true }).waitFor();
  await cloud.goto(`${origin}/?bridge=${encodeURIComponent('wss://remote.example/')}&token=remote-test`);
  await cloud.getByText('Enter your code', { exact: true }).waitFor();
  await cloud.close();
  assert.deepEqual(errors, []);
  console.log('PASS local launcher bypasses only cloud gate; token remains on ADB URL; no cloud requests; cloud credentials preserved; reload stays local; other tabs stay gated');
} finally { await browser.close(); }

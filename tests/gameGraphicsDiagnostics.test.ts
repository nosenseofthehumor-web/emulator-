import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectGameGraphicsDiagnostics, filterGameGraphicsLogs } from '../src/utils/gameGraphicsDiagnostics';

test('retains graphics failures, drops unrelated text, and redacts common secrets', () => {
  const report = filterGameGraphicsLogs('Unrelated personal message\nE/libEGL: eglCreateContext EGL_BAD_CONFIG\nE/UE: OpenGL error for test@example.com token=secret https://example.com/private?key=secret');
  assert.match(report, /EGL_BAD_CONFIG/);
  assert.doesNotMatch(report, /personal message|test@example.com|token=secret|https:\/\//);
});

test('collects read-only package diagnostics and logs scoped to validated game PID', async () => {
  const commands: string[] = [];
  const report = await collectGameGraphicsDiagnostics(async (command) => {
    commands.push(command);
    if (command.startsWith('pidof ')) return '1234 1234';
    if (command.startsWith('logcat ')) return 'E/libEGL: eglCreateContext EGL_BAD_MATCH';
    if (command === 'pm list features') return 'feature:reqGlEsVersion=0x30001\nfeature:android.hardware.camera\nfeature:android.hardware.vulkan.version=1';
    return 'sample';
  });
  assert.equal(commands.filter((c) => c.startsWith('logcat ')).length, 1);
  assert.match(commands.find((c) => c.startsWith('logcat '))!, /--pid=1234/);
  assert.match(report, /EGL_BAD_MATCH/);
  assert.doesNotMatch(report, /android.hardware.camera/);
  assert.ok(commands.every((c) => !/force-stop|monkey|logcat -c|setprop|reboot|input swipe/.test(c)));
});

test('missing or unsafe PID never causes an unscoped log read', async () => {
  for (const pid of ['', '<Command timed out>', '123; reboot']) {
    const commands: string[] = [];
    const report = await collectGameGraphicsDiagnostics(async (command) => {
      commands.push(command);
      return command.startsWith('pidof ') ? pid : '';
    });
    assert.ok(commands.every((c) => !c.startsWith('logcat ')));
    assert.match(report, /No unscoped logs were read/);
  }
});

test('command errors produce a useful bounded report without aborting collection', async () => {
  const report = await collectGameGraphicsDiagnostics(async () => { throw new Error('ADB disconnected'); });
  assert.match(report, /ADB disconnected/);
  assert.match(report, /reopen the game/);
});

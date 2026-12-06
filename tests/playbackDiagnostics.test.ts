import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectPlaybackDiagnostics, playbackErrorLines } from '../src/utils/playbackDiagnostics';
const NOW = Date.parse('2026-12-03T12:00:00Z');

test('filters targeted errors and removes URLs, addresses and credential-bearing lines', () => {
  const text = playbackErrorLines([
    'I/App: unrelated message',
    'E/HttpDataSource: response 403 https://example.com/video?secret=abc user@example.com 192.0.2.4',
    'E/Cronet: error Authorization: Bearer super-secret',
    'E/HttpDataSource: response 403 {"token":"super-secret"}',
    'E/MediaCodec: codec error -1100',
  ].join('\n'));
  assert.match(text, /response 403/);
  assert.match(text, /MediaCodec/);
  assert.doesNotMatch(text, /unrelated|super-secret|example\.com|192\.0\.2\.4|Bearer/);
});

test('reads clock and scoped app errors without writes, external probes or account access', async () => {
  const commands: string[] = [];
  const report = await collectPlaybackDiagnostics(async (command) => {
    commands.push(command);
    if (command.startsWith('date ')) return '2026-12-03T12:00:00Z';
    if (command === 'settings get global auto_time') return '1';
    if (command === 'settings get global private_dns_mode') return 'opportunistic';
    if (command.startsWith('settings get')) return 'null';
    if (command === 'dumpsys connectivity') return 'Capabilities: INTERNET&VALIDATED';
    if (command.startsWith('dumpsys package')) return 'versionName=21.1\naccount=user@example.com';
    if (command === 'pidof com.google.android.youtube') return '123';
    if (command === 'pidof com.android.chrome') return '456';
    if (command.includes('--pid=123')) return 'E/HttpDataSource: response 403';
    return '';
  }, () => NOW);
  assert.match(report, /android-minus-browser-seconds: 0/);
  assert.match(report, /android-http-proxy: not configured/);
  assert.match(report, /Server refusal/);
  assert.doesNotMatch(report, /account=user/);
  assert.ok(commands.filter((c) => c.startsWith('logcat ')).every((c) => /--pid=\d+/.test(c)));
  assert.ok(commands.every((c) => /^(date -u|settings get|dumpsys (connectivity|package)|pidof |logcat -d)/.test(c)));
  assert.ok(commands.every((c) => !/curl|wget|am force-stop|pm clear|settings put|accounts|https?:/.test(c)));
});

test('missing/unsafe PIDs never cause global logcat reads; failed probes still produce a report', async () => {
  const commands: string[] = [];
  const report = await collectPlaybackDiagnostics(async (command) => {
    commands.push(command);
    if (command.startsWith('pidof ')) return '123; unwanted-command';
    throw new Error('transport unavailable');
  }, () => NOW);
  assert.ok(!commands.some((c) => c.startsWith('logcat')));
  assert.match(report, /no validated live PID/);
  assert.match(report, /does not by itself prove a cloud-IP block/);
});

test('reports clock discrepancy and custom proxy without leaking its address', async () => {
  const report = await collectPlaybackDiagnostics(async (command) => {
    if (command.startsWith('date ')) return '2026-12-03T11:00:00Z';
    if (command === 'settings get global http_proxy') return 'private-proxy.internal:8080';
    return '';
  }, () => NOW);
  assert.match(report, /over five minutes/);
  assert.match(report, /configured \(address omitted\)/);
  assert.doesNotMatch(report, /private-proxy/);
});

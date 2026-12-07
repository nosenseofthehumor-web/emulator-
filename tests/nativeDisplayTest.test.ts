import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DETAIL_PANEL, NativeDisplayTest, parseDisplaySnapshot } from '../src/utils/nativeDisplayTest';
import { withDeadline } from '../src/utils/asyncDeadline';
import { presetForMode, presetMaxSize, presetAllowsDownsize, presetSettings, targetFpsForMode } from '../src/utils/scrcpyStream';

function device(initialSize: string | null = '432x960', initialDensity: string | null = '192') {
  let size = initialSize, density = initialDensity;
  const commands: string[] = [];
  const shell = async (command: string) => {
    commands.push(command);
    if (command === 'getprop ro.kernel.qemu') return '1';
    if (command === 'wm size') return `Physical size: 360x800\n${size ? `Override size: ${size}` : ''}`;
    if (command === 'wm density') return `Physical density: 160\n${density ? `Override density: ${density}` : ''}`;
    if (command.startsWith('wm size ')) size = command.slice(8) === 'reset' ? null : command.slice(8);
    if (command.startsWith('wm density ')) density = command.slice(11) === 'reset' ? null : command.slice(11);
    return '';
  };
  return { commands, shell, state: () => ({ size, density }) };
}

test('native720 is uncapped at 25 fps, not a 720px longest-side stream', () => {
  assert.equal(presetForMode('scrcpy-native720', 0), 'native720');
  assert.equal(presetMaxSize('native720'), 0);
  assert.equal(presetAllowsDownsize('native720'), false);
  assert.equal(presetAllowsDownsize('fhd'), true);
  assert.equal(targetFpsForMode('scrcpy-native720'), 25);
});

test('requires readable original overrides before making any mutation', async () => {
  assert.throws(() => parseDisplaySnapshot('permission denied', 'Physical density: 160'));
  assert.throws(() => parseDisplaySnapshot('Physical size: 360x800\nOverride size: unknown', 'Physical density: 160'));
  const commands: string[] = [];
  const test = new NativeDisplayTest(async c => { commands.push(c); return c === 'getprop ro.kernel.qemu' ? '1' : ''; });
  await assert.rejects(test.configure(true));
  assert.deepEqual(commands, ['getprop ro.kernel.qemu', 'wm size', 'wm density']);
});

test('test retries retain the first snapshot, then restore exact previous overrides', async () => {
  const d = device();
  const test = new NativeDisplayTest(d.shell);
  await test.configure(true);
  assert.deepEqual(d.state(), { size: '720x1560', density: '300' });
  await test.configure(true); // decoder recovery/audio change must not replace backup
  await test.release();
  assert.deepEqual(d.state(), { size: '432x960', density: '192' });
  await test.release(); // idempotent
});

test('physical defaults are restored with reset, including independent density override', async () => {
  for (const dpi of [null, '213']) {
    const d = device(null, dpi);
    const test = new NativeDisplayTest(d.shell);
    await test.configure(true);
    await test.release();
    assert.deepEqual(d.state(), { size: null, density: dpi });
    assert.ok(d.commands.includes('wm size reset'));
  }
});

test('a failed native density mutation rolls back both values and refuses the test', async () => {
  const d = device();
  const test = new NativeDisplayTest(async c => {
    if (c === 'wm density 300') throw new Error('denied');
    return d.shell(c);
  });
  await assert.rejects(test.configure(true), /denied/);
  assert.deepEqual(d.state(), { size: '432x960', density: '192' });
});

test('ignored native changes fail readback and roll back instead of pretending native success', async () => {
  const d = device();
  const test = new NativeDisplayTest(c => c === 'wm size 720x1560' ? Promise.resolve('Error') : d.shell(c));
  await assert.rejects(test.configure(true), /did not apply/);
  assert.deepEqual(d.state(), { size: '432x960', density: '192' });
});

test('timed-out late shell writes cannot overtake cleanup or the next quality', async () => {
  const d = device();
  let unblock!: () => void;
  const blocked = new Promise<void>(resolve => { unblock = resolve; });
  const test = new NativeDisplayTest(async c => {
    if (c === 'wm size 720x1560') await blocked;
    return d.shell(c);
  });
  const start = test.configure(true);
  await assert.rejects(withDeadline(start, 10, 'timed out'), /timed out/);
  const restore = test.release();
  const next = test.configure(false, { size: '1080x1920', density: '480' });
  assert.ok(!d.commands.includes('wm size 1080x1920'));
  unblock();
  await Promise.all([start, restore, next]);
  assert.deepEqual(d.state(), { size: '1080x1920', density: '480' });
  assert.ok(d.commands.indexOf('wm size 432x960') < d.commands.indexOf('wm size 1080x1920'));
});

test('cancelled queued startup never applies a stale native panel after release', async () => {
  const d = device();
  const test = new NativeDisplayTest(d.shell);
  await test.configure(true);
  const restore = test.release();
  const stale = test.configure(true, undefined, () => true);
  await Promise.all([restore, stale]);
  assert.deepEqual(d.state(), { size: '432x960', density: '192' });
});

test('restoration failure retains backup and blocks next display mutation until retry succeeds', async () => {
  const d = device();
  let fail = false;
  const test = new NativeDisplayTest(async c => {
    if (fail && c === 'wm size 432x960') return '';
    return d.shell(c);
  });
  await test.configure(true);
  fail = true;
  await assert.rejects(test.configure(false, { size: '1080x1920', density: '480' }), /restoration/);
  assert.ok(!d.commands.includes('wm size 1080x1920'));
  fail = false;
  await test.release();
  assert.deepEqual(d.state(), { size: '432x960', density: '192' });
});

test('physical devices are refused independently of the UI probe', async () => {
  const commands: string[] = [];
  const test = new NativeDisplayTest(async c => { commands.push(c); return '0'; });
  await assert.rejects(test.configure(true), /emulator-only/);
  assert.deepEqual(commands, ['getprop ro.kernel.qemu']);
});

test('Detail requests substantially fewer native pixels per second without a stream downscale', () => {
  const cfg = presetSettings('detail');
  assert.equal(presetForMode('scrcpy-detail', 0), 'detail');
  assert.deepEqual(DETAIL_PANEL, { size: '536x1168', density: '240' });
  assert.equal(cfg.maxSize, 0);
  assert.equal(cfg.maxFps, 20);
  assert.equal(cfg.videoBitRate, 6_000_000);
  assert.equal(cfg.downsizeOnError, false);
  assert.ok(536 * 1168 * cfg.maxFps < 720 * 1560 * 25 * 0.46);
});

test('Detail panel uses strict readback and restores original independent overrides', async () => {
  const d = device(null, '192');
  const controller = new NativeDisplayTest(d.shell);
  await controller.configure(true, DETAIL_PANEL);
  assert.deepEqual(d.state(), { size: '536x1168', density: '240' });
  await controller.configure(true, DETAIL_PANEL);
  await controller.release();
  assert.deepEqual(d.state(), { size: null, density: '192' });
});

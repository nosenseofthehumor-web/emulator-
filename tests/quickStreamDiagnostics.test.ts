import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PipelineProbe } from '../src/utils/pipelineProbe';
import { collectQuickStreamDiagnostics, type PresentedSample } from '../src/utils/quickStreamDiagnostics';

const sample = (at: number, fps: number, rx = fps): PresentedSample => ({ at, fps, rx, kbps: rx * 200, lagMs: 18831, w: 536, h: 1168, skipped: 0 });

test('quick report issues only two read-only display queries, no gestures or benchmark', async () => {
  const commands: string[] = [];
  const report = await collectQuickStreamDiagnostics(async command => {
    commands.push(command);
    return command === 'wm size' ? 'Physical size: 360x800\nOverride size: 536x1168' : 'Physical density: 160\nOverride density: 240';
  }, ['requested: 20 fps'], [sample(9000, 19), sample(10000, 20)], 10000);
  assert.deepEqual(commands, ['wm size', 'wm density']);
  assert.match(report, /mean 20 fps/);
  assert.match(report, /min 19 \/ max 20/);
  assert.match(report, /536x1168/);
  assert.match(report, /not end-to-end latency/);
});

test('zero packets is explicitly idle-or-stalled, with potentially stale drift', async () => {
  const report = await collectQuickStreamDiagnostics(async () => '', [], [sample(1000, 0)], 1500);
  assert.match(report, /last value 18831 ms may be stale/);
  assert.match(report, /idle screen or stalled delivery, not distinguished/);
  assert.match(report, /presented: 0 fps/);
});

test('old or future samples are not presented as live measurements', async () => {
  const report = await collectQuickStreamDiagnostics(async () => '', [], [sample(0, 25), sample(20000, 20)], 16000);
  assert.match(report, /no fresh video samples/);
  assert.doesNotMatch(report, /mean/);
});

test('hung display queries time out independently and retain sampled telemetry', async () => {
  const report = await collectQuickStreamDiagnostics(command => command === 'wm size' ? new Promise(() => {}) : Promise.resolve('Physical density: 160'), [], [sample(0, 17)], 1, 5);
  assert.match(report, /wm size: <timed out>/);
  assert.match(report, /wm density: Physical density: 160/);
  assert.match(report, /presented: 17 fps/);
});

test('pipeline report labels stage timing and hardware hints without claiming end-to-end measurements', async () => {
  const probe = new PipelineProbe();
  probe.input(0, 0n); probe.input(400, 50000n);
  probe.output(410, 405); probe.present(420, 10, 1);
  const pipeline = probe.sample(0, 'prefer-hardware');
  const report = await collectQuickStreamDiagnostics(async () => '', [], [{ ...sample(1000, 20), pipeline }], 1001);
  assert.match(report, /not proof of hardware decoding/);
  assert.match(report, /decode submit→output/);
  assert.match(report, /source gap 50 · input gap 400 · decode 5/);
  assert.match(report, /draw cost is not GPU completion/);
  assert.match(report, /may include local backpressure/);
});

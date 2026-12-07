import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PipelineProbe } from '../src/utils/pipelineProbe';

test('source, input, decoder and presentation timing are separate observations', () => {
  const p = new PipelineProbe();
  p.input(0, 0n); p.input(100, 50000n);
  p.output(110, 105); p.output(120, 115);
  p.present(125, 5, 2); p.present(175, 10, 3);
  p.queue(3); p.coalesce();
  const s = p.sample(1, 'prefer-hardware');
  assert.equal(s.sourceGap.mean, 50);
  assert.equal(s.inputGap.mean, 100);
  assert.equal(s.decodeMs.mean, 5);
  assert.equal(s.outputGap.mean, 10);
  assert.equal(s.presentGap.mean, 50);
  assert.equal(s.presentWaitMs.mean, 7.5);
  assert.equal(s.drawMs.max, 3);
  assert.equal(s.decoded, 2);
  assert.equal(s.coalesced, 1);
  assert.equal(s.queuePeak, 3);
  assert.equal(s.queueNow, 1);
  const next = p.sample(0, 'prefer-software');
  assert.equal(next.decoded, 0); assert.equal(next.presentGap.max, 0);
  assert.equal(next.queuePeak, 1);
});

test('timing memory is bounded and rejects invalid/negative observations', () => {
  const p = new PipelineProbe();
  for (let i = 0; i < 1000; i++) p.add('drawMs', i);
  p.add('drawMs', Infinity); p.add('drawMs', -1); p.add('drawMs', NaN);
  const s = p.sample(0, 'no-preference');
  assert.equal(s.drawMs.mean, 939.5);
  assert.equal(s.drawMs.p95, 993);
  assert.equal(s.drawMs.max, 999);
});

test('source reconfiguration does not turn PTS epochs into source stalls', () => {
  const p = new PipelineProbe();
  p.input(0, 900000000n);
  p.resetSource();
  p.input(50, 0n); p.input(100, 50000n);
  const s = p.sample(0, 'no-preference');
  assert.equal(s.sourceGap.max, 50);
  assert.equal(s.inputGap.max, 50);
});

test('discarding a partial stats window clears previous mode gaps and counters', () => {
  const p = new PipelineProbe();
  p.input(0, 0n); p.input(700, 50000n); p.output(705, 700); p.present(820, 115, 1);
  p.clearWindow();
  p.input(1000, 100000n); p.output(1002, 1000); p.present(1005, 3, 1);
  const s = p.sample(0, 'prefer-hardware');
  assert.equal(s.inputGap.max, 0); assert.equal(s.presentGap.max, 0);
  assert.equal(s.decoded, 1); assert.equal(s.presentWaitMs.max, 3);
});

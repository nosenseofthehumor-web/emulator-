import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QualityGovernor, type GovernorSample } from '../src/utils/qualityGovernor';
const sample = (nowMs: number, overrides: Partial<GovernorSample> = {}): GovernorSample => ({
  nowMs, fps: 25, rx: 25, skipped: 0, lagMs: 0, dragging: true, ...overrides,
});
const governor = () => new QualityGovernor({ rungs: 3, targetFps: 25 }, 2, 0);

test('healthy presentation with burst coalescing must not lose quality', () => {
  const gov = governor();
  for (let t = 4000; t < 90000; t += 1000) {
    assert.equal(gov.sample(sample(t, { fps: 25, rx: 50, skipped: 25 })).action, 'hold');
  }
  assert.equal(gov.rung, 2);
});
test('16–19 fps dragging is tolerated instead of repeatedly shrinking the picture', () => {
  const gov = governor();
  for (let t = 4000; t < 90000; t += 1000) {
    assert.equal(gov.sample(sample(t, { fps: 16 + (t / 1000) % 4, rx: 40, skipped: 22 })).action, 'hold');
  }
  assert.equal(gov.rung, 2);
});
test('three real collapse samples can step down after the minimum hold', () => {
  const gov = governor();
  assert.equal(gov.sample(sample(12000, { fps: 10, rx: 10 })).action, 'hold');
  assert.equal(gov.sample(sample(13000, { fps: 10, rx: 10 })).action, 'hold');
  assert.equal(gov.sample(sample(14000, { fps: 10, rx: 10 })).action, 'down');
  for (let t = 15000; t < 26000; t += 1000) assert.equal(gov.sample(sample(t, { fps: 10, rx: 10 })).action, 'hold');
  assert.equal(gov.sample(sample(26000, { fps: 10, rx: 10 })).action, 'down');
});
test('stale lag on an idle screen does not cause a downgrade cascade', () => {
  const gov = governor();
  for (let t = 4000; t < 90000; t += 1000) assert.equal(gov.sample(sample(t, { fps: 0, rx: 0, lagMs: 5000, dragging: false })).action, 'hold');
});
test('warm-up can restart at first draw or after a tab becomes visible', () => {
  const gov = governor();
  gov.restart(2, 60000);
  for (let t = 60000; t < 64000; t += 1000) assert.equal(gov.sample(sample(t, { fps: 0, rx: 40, skipped: 40, lagMs: 9000 })).action, 'hold');
});

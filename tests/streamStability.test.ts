import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DecodeHealth, StreamRecovery, displayPanel } from '../src/utils/streamStability';

test('explicit Full HD requests real 1080x1920 pixels, not a CSS upscale', () => {
  assert.deepEqual(displayPanel(1366, 768, 1, true), { size: '1080x1920', density: '480' });
});

test('display fit preserves screen aspect, aligns pixels and caps at FHD', () => {
  assert.deepEqual(displayPanel(1920, 1080), { size: '1080x1920', density: '480' });
  assert.equal(displayPanel(1366, 768).size, '768x1360');
  assert.equal(displayPanel(3840, 2160, 2).size, '1080x1920');
  assert.equal(displayPanel(1080, 1920).size, '1080x1920');
  assert.equal(displayPanel(1920, 1200).size, '1080x1728');
  assert.equal(displayPanel(NaN, 0, Infinity).size, '1080x1920');
});

test('idle or hidden screens do not cause decoder-stall reconnects', () => {
  const health = new DecodeHealth(0);
  assert.equal(health.sample(9000, 0, 0, true), false);
  assert.equal(health.sample(10000, 0, 50, false), false);
  assert.equal(health.sample(11000, 0, 1, true), false);
});

test('sustained incoming video with no drawn frames signals a decoder stall', () => {
  const health = new DecodeHealth(0);
  assert.equal(health.sample(1000, 25, 25, true), false);
  assert.equal(health.sample(4000, 0, 12, true), false);
  assert.equal(health.sample(12000, 0, 12, true), true);
  assert.equal(health.sample(13000, 1, 12, true), false);
});

test('runtime reconnection has bounded backoff and does not reset on brief successes', () => {
  const recovery = new StreamRecovery();
  assert.equal(recovery.nextDelay(), 1000);
  recovery.frame(1000, true);
  recovery.frame(2000, true);
  assert.equal(recovery.nextDelay(), 3000);
  assert.equal(recovery.nextDelay(), 8000);
  assert.equal(recovery.nextDelay(), null);
});

test('30 seconds of rendered video restores the retry budget; idle time does not', () => {
  const recovery = new StreamRecovery();
  recovery.nextDelay();
  recovery.nextDelay();
  recovery.nextDelay();
  recovery.frame(0, true);
  recovery.frame(1000, false);
  recovery.frame(40000, true);
  assert.equal(recovery.nextDelay(), null);
  recovery.frame(50000, true);
  recovery.frame(80000, true);
  assert.equal(recovery.nextDelay(), 1000);
});

test('video resuming after long idle does not immediately trigger recovery', () => {
  const health = new DecodeHealth(0);
  assert.equal(health.sample(60000, 0, 25, true), false);
  assert.equal(health.sample(61000, 1, 25, true), false);
});

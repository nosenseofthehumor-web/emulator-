import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TouchQueue, type TouchSample } from '../src/utils/touchQueue';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function blockedWriter() {
  const sent: TouchSample[] = [];
  const releases: Array<() => void> = [];
  let active = 0, peak = 0;
  const queue = new TouchQueue(async (sample) => {
    sent.push(sample);
    peak = Math.max(peak, ++active);
    await new Promise<void>((resolve) => releases.push(resolve));
    active--;
  });
  return { queue, sent, peak: () => peak, release: async () => { releases.shift()?.(); await tick(); } };
}

test('120 blocked drag moves keep one write in flight and only the newest pending position', async () => {
  const h = blockedWriter();
  h.queue.push({ action: 'down', x: 0, y: 0 });
  for (let x = 1; x <= 120; x++) h.queue.push({ action: 'move', x, y: 0 });
  assert.equal(h.sent.length, 1);
  await h.release();
  assert.deepEqual(h.sent[1], { action: 'move', x: 120, y: 0 });
  assert.equal(h.peak(), 1);
  await h.release();
});

test('quick release flushes the final move before Up without losing the next tap', async () => {
  const h = blockedWriter();
  for (const sample of [
    { action: 'down', x: 0, y: 0 }, { action: 'move', x: 1, y: 0 },
    { action: 'move', x: 9, y: 0 }, { action: 'up', x: 9, y: 0 },
    { action: 'down', x: 50, y: 0 }, { action: 'up', x: 50, y: 0 },
  ] as TouchSample[]) h.queue.push(sample);
  for (let i = 0; i < 5; i++) await h.release();
  assert.deepEqual(h.sent.map(({ action, x }) => [action, x]), [
    ['down', 0], ['move', 9], ['up', 9], ['down', 50], ['up', 50],
  ]);
  assert.equal(h.peak(), 1);
});

test('cancellation is retained after the pending movement', async () => {
  const h = blockedWriter();
  h.queue.push({ action: 'down', x: 0, y: 0 });
  h.queue.push({ action: 'move', x: 2, y: 3 });
  h.queue.push({ action: 'cancel', x: 2, y: 3 });
  await h.release(); await h.release(); await h.release();
  assert.deepEqual(h.sent.map((sample) => sample.action), ['down', 'move', 'cancel']);
});

test('reconnect discards stale queued input', async () => {
  const h = blockedWriter();
  h.queue.push({ action: 'down', x: 0, y: 0 });
  h.queue.push({ action: 'move', x: 9, y: 0 });
  h.queue.dispose();
  h.queue.push({ action: 'up', x: 9, y: 0 });
  await h.release();
  assert.equal(h.sent.length, 1);
});

test('write failure reports once and does not send orphaned moves', async () => {
  const errors: unknown[] = [];
  const sent: TouchSample[] = [];
  const queue = new TouchQueue(async (sample) => {
    sent.push(sample); throw new Error('Disconnected');
  }, (error) => errors.push(error));
  queue.push({ action: 'down', x: 0, y: 0 });
  queue.push({ action: 'move', x: 1, y: 0 });
  await tick();
  assert.equal(errors.length, 1);
  assert.equal(sent.length, 1);
});

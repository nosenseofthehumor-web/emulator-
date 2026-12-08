import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StreamWorkQueue, streamWorkFor } from '../src/utils/streamWorkQueue';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
};

test('replacement startup waits for previous encoder teardown', async () => {
  const queue = new StreamWorkQueue();
  const close = deferred();
  const events: string[] = [];
  const stop = queue.enqueue(async () => { events.push('closing'); await close.promise; events.push('closed'); });
  const next = queue.enqueue(async () => { events.push('start'); });
  await Promise.resolve();
  assert.deepEqual(events, ['closing']);
  close.resolve();
  await Promise.all([stop, next]);
  assert.deepEqual(events, ['closing', 'closed', 'start']);
});

test('cancelled startup cleanup settles before a new startup can run', async () => {
  const queue = new StreamWorkQueue();
  const cleanup = deferred();
  let nextStarted = false;
  const abandoned = queue.enqueue(async () => { await cleanup.promise; throw new Error('cancelled'); });
  const rejected = assert.rejects(abandoned, /cancelled/);
  const next = queue.enqueue(async () => { nextStarted = true; });
  await Promise.resolve();
  assert.equal(nextStarted, false);
  cleanup.resolve();
  await Promise.all([rejected, next]);
  assert.equal(nextStarted, true);
});

test('queue is shared only by the same ADB connection', () => {
  const device = {};
  assert.equal(streamWorkFor(device), streamWorkFor(device));
  assert.notEqual(streamWorkFor(device), streamWorkFor({}));
});

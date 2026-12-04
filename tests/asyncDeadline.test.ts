import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withDeadline } from '../src/utils/asyncDeadline';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

test('returns successful results', async () => {
  assert.equal(await withDeadline(Promise.resolve(42), 100, 'timeout'), 42);
});

test('preserves operation errors', async () => {
  await assert.rejects(withDeadline(Promise.reject(new Error('ADB disconnected')), 100, 'timeout'),
    /ADB disconnected/);
});

test('a stalled operation hits its stage deadline', async () => {
  await assert.rejects(withDeadline(new Promise(() => {}), 10, 'connecting server timed out'),
    /connecting server timed out/);
});

test('late resources are closed exactly once after a deadline', async () => {
  let resolve!: (resource: string) => void;
  let disposed = 0;
  const pending = new Promise<string>((r) => { resolve = r; });
  await assert.rejects(withDeadline(pending, 10, 'timeout', undefined, (resource) => {
    assert.equal(resource, 'late-client');
    disposed++;
  }), /timeout/);
  resolve('late-client');
  await delay(0);
  assert.equal(disposed, 1);
});

test('unmount aborts startup and disposes a client that arrives later', async () => {
  const controller = new AbortController();
  let resolve!: (value: number) => void;
  let disposed = false;
  const pending = new Promise<number>((r) => { resolve = r; });
  const guarded = withDeadline(pending, 100, 'timeout', controller.signal, () => { disposed = true; });
  controller.abort(new Error('mode changed'));
  await assert.rejects(guarded, /mode changed/);
  resolve(1);
  await delay(0);
  assert.equal(disposed, true);
});

test('pre-aborted attempts still clean late resources', async () => {
  const controller = new AbortController();
  controller.abort(new Error('already cancelled'));
  let closed = false;
  await assert.rejects(withDeadline(Promise.resolve(1), 100, 'timeout', controller.signal,
    () => { closed = true; }), /already cancelled/);
  await delay(0);
  assert.equal(closed, true);
});

test('late rejection and failed late cleanup do not leak unhandled rejections', async () => {
  let reject!: (error: Error) => void;
  const pending = new Promise<number>((_, r) => { reject = r; });
  await assert.rejects(withDeadline(pending, 10, 'timeout'), /timeout/);
  reject(new Error('late failure'));
  let resolve!: (value: number) => void;
  const late = new Promise<number>((r) => { resolve = r; });
  await assert.rejects(withDeadline(late, 10, 'timeout', undefined, async () => {
    throw new Error('close failed');
  }), /timeout/);
  resolve(1);
  await delay(5);
});

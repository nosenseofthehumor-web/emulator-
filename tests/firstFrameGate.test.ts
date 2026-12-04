import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFirstFrameGate } from '../src/utils/firstFrameGate';
import { withDeadline } from '../src/utils/asyncDeadline';

test('no frame means startup cannot succeed even with an open stream', async () => {
  const gate = createFirstFrameGate(() => assert.fail('not a live stream yet'));
  assert.throws(() => gate.start(), /first frame/);
  await assert.rejects(withDeadline(gate.ready, 10, 'first frame timed out'), /first frame timed out/);
  gate.dispose();
});

test('draw completes readiness and enables live error handling', async () => {
  const errors: Error[] = [];
  const gate = createFirstFrameGate((error) => errors.push(error));
  gate.drawn();
  await gate.ready;
  gate.start();
  gate.fail(new Error('video ended'));
  gate.fail(new Error('server also ended'));
  assert.deepEqual(errors.map((e) => e.message), ['video ended']);
});

test('startup errors reject the attempt instead of triggering screenshot fallback', async () => {
  const gate = createFirstFrameGate(() => assert.fail('should retry startup first'));
  gate.fail(new Error('decoder failed'));
  await assert.rejects(gate.ready, /decoder failed/);
  assert.throws(() => gate.start(), /decoder failed/);
});

test('exit immediately after first draw cannot publish a dead session', async () => {
  const gate = createFirstFrameGate(() => assert.fail('not published yet'));
  gate.drawn();
  gate.fail(new Error('server exited'));
  await gate.ready;
  assert.throws(() => gate.start(), /server exited/);
});

test('disposed attempts do not send stale errors or become running', async () => {
  const gate = createFirstFrameGate(() => assert.fail('stale error'));
  gate.drawn();
  await gate.ready;
  gate.dispose();
  gate.fail(new Error('old server exited'));
  assert.throws(() => gate.start(), /disposed/);
});

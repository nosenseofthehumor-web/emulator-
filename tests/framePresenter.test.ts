import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FramePresenter, type PaintScheduler } from '../src/utils/framePresenter';

function display() {
  const callbacks = new Map<number, FrameRequestCallback>();
  let id = 0;
  const scheduler: PaintScheduler = {
    request(callback) { callbacks.set(++id, callback); return id; },
    cancel(id) { callbacks.delete(id); },
  };
  return { scheduler, queued: () => callbacks.size, tick() {
    const batch = [...callbacks.values()]; callbacks.clear();
    for (const callback of batch) callback(0);
  } };
}
function frame(id: number) { return { id, closes: 0, close() { this.closes++; } }; }

test('a 120-frame burst draws only the latest frame at the next display refresh', () => {
  const screen = display();
  const painted: number[] = [];
  const presenter = new FramePresenter<ReturnType<typeof frame>>((f) => painted.push(f.id), undefined, undefined, screen.scheduler);
  const frames = Array.from({ length: 120 }, (_, i) => frame(i));
  frames.forEach((f) => presenter.push(f));
  assert.equal(screen.queued(), 1);
  assert.deepEqual(painted, []);
  screen.tick();
  assert.deepEqual(painted, [119]);
  assert.equal(presenter.framesPresented, 1);
  assert.equal(presenter.framesCoalesced, 119);
  assert.ok(frames.every((f) => f.closes === 1));
});

test('regularly paced input is presented without an extra frame queue', () => {
  const screen = display();
  const painted: number[] = [];
  const presenter = new FramePresenter<ReturnType<typeof frame>>((f) => painted.push(f.id), undefined, undefined, screen.scheduler);
  for (let i = 0; i < 60; i++) { presenter.push(frame(i)); screen.tick(); }
  assert.equal(presenter.framesPresented, 60);
  assert.equal(presenter.framesCoalesced, 0);
  assert.equal(screen.queued(), 0);
});

test('dispose cancels scheduled drawing and closes pending and late frames once', () => {
  const screen = display();
  const pending = frame(1), late = frame(2);
  const presenter = new FramePresenter(() => assert.fail('draw after disposal'), undefined, undefined, screen.scheduler);
  presenter.push(pending); presenter.dispose(); presenter.push(late); screen.tick();
  assert.equal(pending.closes, 1); assert.equal(late.closes, 1);
  assert.equal(screen.queued(), 0);
});

test('drawing errors fail readiness rather than counting a black frame as presented', () => {
  const screen = display();
  const errors: unknown[] = [];
  const presenter = new FramePresenter(() => { throw new Error('Context lost'); },
    () => assert.fail('must not report a completed draw'), (error) => errors.push(error), screen.scheduler);
  const f = frame(1);
  presenter.push(f); screen.tick();
  assert.equal(presenter.framesPresented, 0);
  assert.equal(errors.length, 1);
  assert.equal(f.closes, 1);
});

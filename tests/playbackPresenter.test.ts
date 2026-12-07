import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlaybackPresenter } from '../src/utils/playbackPresenter';
import { PlayoutClock } from '../src/utils/playoutClock';
import { CanvasVideoRenderer } from '../src/utils/videoRenderer';

function harness() {
  let now = 0, id = 0;
  const callbacks = new Map<number, FrameRequestCallback>();
  const scheduler = { request: (cb: FrameRequestCallback) => { callbacks.set(++id, cb); return id; }, cancel: (id: number) => { callbacks.delete(id); } };
  return { now: () => now, scheduler, setTime: (at: number) => { now = at; }, queued: () => callbacks.size,
    tick(at: number) { now = at; const batch = [...callbacks.values()]; callbacks.clear(); batch.forEach(cb => cb(at)); } };
}
function frame(id: number) { return { id, closes: 0, close() { this.closes++; } }; }

test('a three-frame arrival burst is paced by PTS rather than coalesced into one paint', () => {
  const h = harness(), clock = new PlayoutClock('playback', h.now), painted: number[] = [];
  const p = new PlaybackPresenter<ReturnType<typeof frame>>(f => painted.push(f.id), undefined, undefined, undefined, h.scheduler, h.now);
  for (let i = 0; i < 3; i++) p.push(frame(i), clock.target(i * 50000));
  h.tick(119); assert.deepEqual(painted, []);
  h.tick(120); assert.deepEqual(painted, [0]);
  h.tick(169); assert.deepEqual(painted, [0]);
  h.tick(170); h.tick(220);
  assert.deepEqual(painted, [0, 1, 2]);
  assert.equal(p.framesCoalesced, 0); assert.equal(h.queued(), 0);
});

test('buffer is bounded by six frames and 250ms span, and never burst-replays after a stall', () => {
  const h = harness(), painted: number[] = [], frames = Array.from({length: 20}, (_, i) => frame(i));
  const p = new PlaybackPresenter<ReturnType<typeof frame>>(f => painted.push(f.id), undefined, undefined, undefined, h.scheduler, h.now);
  frames.forEach((f, i) => p.push(f, i * 50));
  assert.equal(p.queued, 6);
  h.tick(2000);
  assert.deepEqual(painted, [19]);
  assert.ok(frames.every(f => f.closes === 1));
  assert.equal(p.framesCoalesced, 19);
});

test('a large delivery gap falls back live immediately and clears old audio/video epoch listeners', () => {
  const h = harness(), clock = new PlayoutClock('playback', h.now);
  clock.target(0);
  let resets = 0; clock.onReset(() => resets++);
  h.setTime(700);
  assert.equal(clock.target(50000), 700);
  assert.equal(clock.state(), 'recovering');
  assert.equal(clock.resyncs, 1); assert.equal(resets, 1);
  // An old audio packet must not repeatedly reset the video mapping.
  assert.equal(clock.target(0, 'audio'), 700);
  assert.equal(clock.resyncs, 1);
});

test('touch flushes paced frames, paints live, then returns to buffering after cooldown without recreating renderer', () => {
  const h = harness(), clock = new PlayoutClock('playback', h.now), painted: unknown[] = [];
  const canvas = { width: 20, height: 20, getContext: () => ({ drawImage: (f: unknown) => painted.push(f) }) } as unknown as HTMLCanvasElement;
  const renderer = new CanvasVideoRenderer(canvas, { clock, scheduler: h.scheduler, now: h.now });
  const clone = () => ({ ...frame(1), displayWidth: 20, displayHeight: 20 });
  const a = clone(), b = clone(), c = clone();
  const original = (copy: unknown) => ({ clone: () => copy } as VideoFrame);
  renderer.draw(original(a), 0);
  assert.equal(renderer.bufferedFrames, 1);
  clock.interact(true);
  assert.equal(a.closes, 1); assert.equal(renderer.bufferedFrames, 0);
  renderer.draw(original(b), 50000); h.tick(16);
  assert.deepEqual(painted, [b]); assert.equal(b.closes, 1);
  clock.interact(false);
  for (let at = 50; at <= 500; at += 50) { h.setTime(at); clock.observeVideo(at * 1000); }
  renderer.draw(original(c), 500000);
  h.tick(619); assert.equal(painted.length, 1);
  h.tick(620); assert.deepEqual(painted, [b, c]);
  renderer.dispose(); clock.dispose(); assert.equal(h.queued(), 0);
});

test('dispose and errors close all frames exactly once and stop RAF scheduling', () => {
  const h = harness(), frames = [frame(1), frame(2)];
  let errors = 0;
  const p = new PlaybackPresenter<ReturnType<typeof frame>>(() => { throw new Error('lost context'); }, undefined, () => errors++, undefined, h.scheduler, h.now);
  p.push(frames[0], 100); p.push(frames[1], 150);
  h.tick(100);
  assert.equal(errors, 1); assert.ok(frames.every(f => f.closes === 1)); assert.equal(h.queued(), 0);
  const late = frame(3); p.push(late, 200); assert.equal(late.closes, 1);
});

test('raw/missing PTS uses bounded arrival delay, and held touch never expires prematurely', () => {
  const h = harness(), clock = new PlayoutClock('playback', h.now);
  assert.equal(clock.target(), 120);
  clock.interact(true); h.setTime(5000);
  assert.equal(clock.isBuffered(), false); assert.equal(clock.target(0), 5000);
  clock.interact(false); h.setTime(5399); assert.equal(clock.isBuffered(), false);
  h.setTime(5400); assert.equal(clock.isBuffered(), true);
});

test('repeated 700ms holes do not add a new buffer wait; resume pacing only after stable arrivals', () => {
  const h = harness(), clock = new PlayoutClock('playback', h.now), painted: number[] = [];
  const canvas = { width: 20, height: 20, getContext: () => ({ drawImage: (f: { id: number }) => painted.push(f.id) }) } as unknown as HTMLCanvasElement;
  const renderer = new CanvasVideoRenderer(canvas, { clock, scheduler: h.scheduler, now: h.now });
  let id = 0;
  const draw = (at: number, pts: number) => {
    h.setTime(at);
    const copy = { ...frame(++id), displayWidth: 20, displayHeight: 20 };
    renderer.draw({ clone: () => copy } as unknown as VideoFrame, pts);
  };
  draw(0, 0); h.tick(120); assert.deepEqual(painted, [1]);
  draw(700, 50000); h.tick(701); assert.deepEqual(painted, [1, 2]);
  draw(1400, 100000); h.tick(1401); assert.deepEqual(painted, [1, 2, 3]);
  assert.equal(clock.state(), 'recovering'); assert.equal(clock.resyncs, 1);
  assert.equal(renderer.bufferedFrames, 0);
  for (let at = 1450; at <= 2500; at += 50) { draw(at, 100000 + (at - 1400) * 1000); h.tick(at); }
  assert.equal(clock.state(), 'buffered');
  assert.equal(clock.resyncs, 1); assert.ok(renderer.bufferedFrames <= 6);
  renderer.dispose(); clock.dispose();
});

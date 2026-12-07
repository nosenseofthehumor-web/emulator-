import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayoutClock } from '../src/utils/playoutClock';
import { AudioPlayout } from '../src/utils/audioPlayout';

function harness() {
  let now = 0;
  const sources: Array<{ startAt: number; stops: number; onended?: () => void }> = [];
  const context = { get currentTime() { return now / 1000; }, outputLatency: 0,
    createBufferSource() {
      const source = { startAt: -1, stops: 0, connect() {}, disconnect() {}, start(at: number) { this.startAt = at; }, stop() { this.stops++; }, onended: undefined };
      sources.push(source); return source;
    } } as unknown as AudioContext;
  const clock = new PlayoutClock('playback', () => now);
  const audio = new AudioPlayout(context, {} as AudioNode, clock, () => now);
  const buffer = { duration: 0.02 } as AudioBuffer;
  return { clock, audio, buffer, sources, setTime: (at: number) => { now = at; } };
}

test('video and audio use one guest PTS epoch and audio buffers remain contiguous', () => {
  const h = harness();
  const videoDue = h.clock.target(1000000);
  h.audio.schedule(h.buffer, 1000000); h.audio.schedule(h.buffer, 1020000);
  assert.equal(videoDue, h.sources[0].startAt * 1000);
  assert.ok(Math.abs(h.sources[1].startAt - 0.14) < 0.0001);
  h.audio.dispose();
  assert.ok(h.sources.every(s => s.stops === 1));
});

test('touch/mode changes cancel already scheduled audio instead of leaving the old playback delay', () => {
  const h = harness();
  h.audio.schedule(h.buffer, 0);
  h.clock.interact(true);
  assert.equal(h.sources[0].stops, 1);
  h.audio.schedule(h.buffer, 20000);
  assert.equal(h.sources[1].startAt, 0.045);
  h.clock.interact(false); h.setTime(500);
  h.audio.schedule(h.buffer, 500000);
  assert.equal(h.sources[1].stops, 1);
  h.clock.setMode('live'); assert.equal(h.sources[2].stops, 1);
  h.audio.dispose();
});

test('large audio timestamp skew does not resync video or schedule an unbounded backlog', () => {
  const h = harness();
  h.clock.target(1000000);
  h.audio.schedule(h.buffer, 9000000);
  assert.equal(h.sources.length, 0); assert.equal(h.clock.resyncs, 0);
  h.audio.schedule(h.buffer); // no PTS uses arrival-based delay, not timestamp zero
  assert.equal(h.sources[0].startAt, 0.12);
  h.audio.dispose();
  h.audio.schedule(h.buffer, 1000000);
  assert.equal(h.sources.length, 1);
});

test('unstable video delivery cancels the buffered audio epoch and uses live scheduling', () => {
  const h = harness();
  h.clock.observeVideo(0); h.audio.schedule(h.buffer, 0);
  assert.equal(h.sources[0].startAt, 0.12);
  h.setTime(700); h.clock.observeVideo(50000);
  assert.equal(h.clock.state(), 'recovering'); assert.equal(h.sources[0].stops, 1);
  h.audio.schedule(h.buffer, 50000);
  assert.ok(Math.abs(h.sources[1].startAt - 0.745) < 0.0001);
  h.audio.dispose();
});

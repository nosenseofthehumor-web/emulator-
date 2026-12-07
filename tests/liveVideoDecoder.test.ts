import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { ScrcpyVideoCodecId } from '@yume-chan/scrcpy';
import { LiveVideoDecoder } from '../src/utils/liveVideoDecoder';
import type { CanvasVideoRenderer } from '../src/utils/videoRenderer';
import { PipelineProbe } from '../src/utils/pipelineProbe';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/video-h264.json', import.meta.url), 'utf8'))[0];
const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

class Frame {
  displayWidth = 180; displayHeight = 320; closes = 0;
  constructor(readonly timestamp: number) {}
  clone() { return new Frame(this.timestamp); }
  close() { this.closes++; }
}
class Native extends EventTarget {
  static latest: Native;
  state = 'unconfigured';
  decodeQueueSize = 0;
  chunks: Array<{ timestamp: number; type: string }> = [];
  configs: unknown[] = [];
  resets = 0;
  constructor(readonly callbacks: { output(frame: unknown): void; error(error: Error): void }) { super(); Native.latest = this; }
  reset() { this.resets++; this.chunks = []; this.decodeQueueSize = 0; this.state = 'unconfigured'; }
  configure(config: unknown) { this.configs.push(config); this.state = 'configured'; }
  decode(chunk: { timestamp: number; type: string }) {
    assert.equal(this.state, 'configured');
    this.chunks.push(chunk); this.decodeQueueSize++;
  }
  consume() {
    const chunk = this.chunks.shift()!;
    this.decodeQueueSize--; this.dispatchEvent(new Event('dequeue'));
    const frame = new Frame(chunk.timestamp);
    this.callbacks.output(frame);
    assert.equal(frame.closes, 1, 'decoder must close its original output frame');
  }
  close() { this.state = 'closed'; }
}

function harness(t: { after(fn: () => void): void }) {
  const oldDecoder = globalThis.VideoDecoder;
  const oldChunk = globalThis.EncodedVideoChunk;
  globalThis.VideoDecoder = Native as unknown as typeof VideoDecoder;
  globalThis.EncodedVideoChunk = class { constructor(init: unknown) { Object.assign(this, init); } } as unknown as typeof EncodedVideoChunk;
  t.after(() => { globalThis.VideoDecoder = oldDecoder; globalThis.EncodedVideoChunk = oldChunk; });
  const frames: number[] = [], sources: Array<number | undefined> = [], errors: Error[] = [];
  const probe = new PipelineProbe();
  const decoder = new LiveVideoDecoder({
    codec: ScrcpyVideoCodecId.H264,
    renderer: { draw: (frame: VideoFrame, source?: number) => { frames.push(frame.timestamp); sources.push(source); } } as unknown as CanvasVideoRenderer,
    hardwareAcceleration: 'prefer-hardware', probe, onError: e => errors.push(e),
  });
  t.after(() => decoder.dispose());
  const writer = decoder.writable.getWriter();
  const config = () => writer.write({ type: 'configuration', data: bytes(fixture.configuration) });
  const data = (pts: bigint, keyframe = false) => writer.write({ type: 'data', data: bytes(fixture.packets[0]), pts, keyframe });
  return { decoder, writer, native: Native.latest, config, data, frames, sources, errors, probe };
}

test('submission is bounded to three queued chunks and resumes on dequeue without dropping delta packets', async t => {
  const h = harness(t);
  await h.config();
  await h.data(0n, true); await h.data(50000n); await h.data(100000n);
  let written = false;
  const fourth = h.data(150000n).then(() => { written = true; });
  await setImmediate();
  assert.equal(written, false);
  assert.equal(h.native.decodeQueueSize, 3);
  h.native.consume(); await fourth;
  assert.equal(h.native.decodeQueueSize, 3);
  while (h.native.chunks.length) h.native.consume();
  assert.deepEqual(h.frames, [0, 50000, 100000, 150000]);
  assert.equal(h.decoder.framesSkipped, 0);
  const sample = h.probe.sample(0, 'prefer-hardware');
  assert.equal(sample.decoded, 4);
  assert.equal(sample.queuePeak, 3);
  assert.deepEqual(h.errors, []);
});

test('ordinary keyframes do not reset/discard queued frames', async t => {
  const h = harness(t);
  await h.config();
  await h.data(900000000n, true); await h.data(900050000n); await h.data(900100000n, true);
  assert.equal(h.native.resets, 1, 'only configuration resets the decoder');
  assert.equal(h.native.configs.length, 1);
  while (h.native.chunks.length) h.native.consume();
  assert.deepEqual(h.frames, [0, 50000, 100000], 'actual relative PTS must survive to output, not all zero');
  assert.deepEqual(h.sources, [900000000, 900050000, 900100000], 'presentation clock receives the original guest epoch for A/V sync');
});

test('configuration resets require a new keyframe and emit size changes only once', async t => {
  const h = harness(t);
  const sizes: unknown[] = [];
  h.decoder.sizeChanged(size => sizes.push(size));
  await h.config(); await h.data(0n, true); h.native.consume();
  assert.deepEqual(sizes, [{ width: 180, height: 320 }]);
  await h.config();
  await assert.rejects(h.data(50000n, false), /Expected H.264 keyframe/);
  assert.equal(h.native.resets, 2);
});

test('disposal rejects a capacity-blocked write and no late output can draw', async t => {
  const h = harness(t);
  await h.config();
  await h.data(0n, true); await h.data(50000n); await h.data(100000n);
  const pending = h.data(150000n);
  const rejected = assert.rejects(pending, /disposed/);
  await setImmediate();
  h.decoder.dispose(); await rejected;
  const late = new Frame(200000);
  h.native.callbacks.output(late);
  assert.equal(late.closes, 1);
  assert.deepEqual(h.frames, []);
});

test('native errors reject blocked submission and notify the session once', async t => {
  const h = harness(t);
  await h.config();
  await h.data(0n, true); await h.data(50000n); await h.data(100000n);
  const pending = h.data(150000n);
  const rejected = assert.rejects(pending, /codec failed/);
  await setImmediate();
  h.native.callbacks.error(new Error('codec failed')); await rejected;
  h.native.callbacks.error(new Error('duplicate error'));
  assert.equal(h.errors.length, 1);
});

test('a decoder that never dequeues fails bounded submission instead of accumulating indefinitely', async t => {
  const h = harness(t);
  await h.config();
  await h.data(0n, true); await h.data(50000n); await h.data(100000n);
  await assert.rejects(h.data(150000n), /stopped accepting frames/);
  assert.equal(h.native.decodeQueueSize, 3);
});

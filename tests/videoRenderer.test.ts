import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CanvasVideoRenderer } from '../src/utils/videoRenderer';

function canvasMock() {
  let width = 720, height = 1600, clears = 0;
  const contexts: string[] = [];
  const frames: unknown[] = [];
  const context = { imageSmoothingEnabled: false, drawImage: (frame: unknown) => frames.push(frame) };
  const canvas = {
    get width() { return width; }, set width(value: number) { width = value; clears++; },
    get height() { return height; }, set height(value: number) { height = value; clears++; },
    getContext(type: string) { contexts.push(type); return context; },
  } as unknown as HTMLCanvasElement;
  return { canvas, contexts, frames, clears: () => clears };
}

test('video presentation draws at the display tick without locking WebGL/bitmap contexts', () => {
  const h = canvasMock();
  let paint!: FrameRequestCallback;
  const renderer = new CanvasVideoRenderer(h.canvas, {
    scheduler: { request: (callback) => { paint = callback; return 1; }, cancel: () => {} },
  });
  let closed = 0;
  const clone = { displayWidth: 720, displayHeight: 1600, close: () => { closed++; } };
  renderer.draw({ clone: () => clone } as unknown as VideoFrame);
  assert.deepEqual(h.frames, []);
  paint(16);
  assert.deepEqual(h.contexts, ['2d']);
  assert.deepEqual(h.frames, [clone]);
  assert.equal(closed, 1);
  assert.equal(renderer.framesPresented, 1);
  renderer.dispose();
});

test('identical video dimensions do not clear the display on each frame', () => {
  const h = canvasMock();
  const renderer = new CanvasVideoRenderer(h.canvas);
  for (let i = 0; i < 120; i++) renderer.setSize(720, 1600);
  assert.equal(h.clears(), 0);
  renderer.setSize(1920, 1080);
  assert.equal(h.clears(), 2);
  assert.equal(h.canvas.width, 1920);
  assert.equal(h.canvas.height, 1080);
});

test('a canvas context failure is explicit, not a silently black display', () => {
  assert.throws(() => new CanvasVideoRenderer({ getContext: () => null } as unknown as HTMLCanvasElement), /video display canvas/);
});

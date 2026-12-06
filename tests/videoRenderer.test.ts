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

test('video presentation does not probe or lock WebGL/bitmap contexts', () => {
  const h = canvasMock();
  const renderer = new CanvasVideoRenderer(h.canvas);
  const frame = {} as VideoFrame;
  renderer.draw(frame);
  assert.deepEqual(h.contexts, ['2d']);
  assert.deepEqual(h.frames, [frame]);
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

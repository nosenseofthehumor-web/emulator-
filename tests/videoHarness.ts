import { WebCodecsVideoDecoder } from '@yume-chan/scrcpy-decoder-webcodecs';
import { ScrcpyVideoCodecId } from '@yume-chan/scrcpy';
import { CanvasVideoRenderer } from '../src/utils/videoRenderer';

interface Fixture { width: number; height: number; configuration: string; packets: string[] }
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const nextPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Actual Annex B H.264 -> WebCodecs -> production renderer. No mocked decoder. */
export async function runVideoSmoke(fixtures: Fixture[]) {
  const results: Array<{ width: number; height: number; frames: number }> = [];
  // Reconnect three times; rotate and then decode Full HD in each session.
  for (let session = 0; session < 3; session++) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    let onDraw: (() => void) | undefined;
    let drawError: unknown;
    const renderer = new CanvasVideoRenderer(canvas, {
      onPresented: () => onDraw?.(),
      onError: (error) => { drawError = error; },
    });
    const decoder = new WebCodecsVideoDecoder({
      codec: ScrcpyVideoCodecId.H264,
      hardwareAcceleration: 'prefer-software',
      renderer,
    });
    const writer = decoder.writable.getWriter();
    try {
      for (const fixture of fixtures) {
        await writer.write({ type: 'configuration', data: bytes(fixture.configuration) });
        let drawn = 0;
        for (let i = 0; i < fixture.packets.length; i++) {
          let resolve!: () => void;
          const ready = new Promise<void>((yes) => { resolve = yes; });
          let timer: ReturnType<typeof setTimeout> | undefined;
          const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`No H.264 frame at ${fixture.width}x${fixture.height}`)), 8000);
          });
          onDraw = resolve;
          try {
            await writer.write({ type: 'data', data: bytes(fixture.packets[i]), keyframe: i === 0, pts: BigInt(i * 100000) });
            await Promise.race([ready, deadline]);
            drawn++;
          } finally { clearTimeout(timer); }
          await nextPaint();
        }
        if (canvas.width !== fixture.width || canvas.height !== fixture.height) throw new Error('Rotation/FHD dimensions were not applied');
        const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        if (!pixels.some((value, i) => i % 4 !== 3 && value > 30)) throw new Error('Decoded display is black');
        results.push({ width: canvas.width, height: canvas.height, frames: drawn });
      }
      await nextPaint();
      if (drawError) throw drawError;
      if (renderer.framesPresented === 0) throw new Error('No presented frames counted');
    } finally {
      renderer.dispose();
      decoder.dispose();
      writer.releaseLock();
      canvas.remove();
    }
  }
  return results;
}

/** Real native VideoFrames, one display tick: no FIFO or burst of canvas blits. */
export async function runPresentationBurst() {
  const source = document.createElement('canvas');
  source.width = 160; source.height = 90;
  const output = document.createElement('canvas');
  const context = source.getContext('2d')!;
  const renderer = new CanvasVideoRenderer(output);
  try {
    for (let i = 0; i < 120; i++) {
      context.fillStyle = `rgb(${i},0,0)`;
      context.fillRect(0, 0, 160, 90);
      const frame = new VideoFrame(source, { timestamp: i * 16667 });
      renderer.draw(frame);
      frame.close();
    }
    const beforePaint = renderer.framesPresented;
    await nextPaint();
    const afterPaint = renderer.framesPresented;
    const coalesced = renderer.framesCoalesced;
    const red = output.getContext('2d')!.getImageData(0, 0, 1, 1).data[0];
    return { beforePaint, afterPaint, coalesced, red };
  } finally { renderer.dispose(); }
}

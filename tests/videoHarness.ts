import { LiveVideoDecoder } from '../src/utils/liveVideoDecoder';
import { ScrcpyVideoCodecId } from '@yume-chan/scrcpy';
import { PipelineProbe } from '../src/utils/pipelineProbe';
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
    const decoder = new LiveVideoDecoder({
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
        const snapshot = await decoder.snapshot();
        if (!snapshot || snapshot.type !== 'image/png' || snapshot.size < 32) throw new Error('Decoded screenshot capture failed');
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

/** Real compressed-frame burst: preserve dependencies and PTS with bounded submission. */
export async function runDecodeBurst(fixture: Fixture) {
  const canvas = document.createElement('canvas');
  const probe = new PipelineProbe();
  let failure: unknown;
  const renderer = new CanvasVideoRenderer(canvas, {
    onPresented: t => probe.present(t.at, t.waitMs, t.drawMs),
    onCoalesced: () => probe.coalesce(),
    onError: error => { failure = error; },
  });
  const timestamps: number[] = [];
  const draw = renderer.draw.bind(renderer);
  renderer.draw = frame => { timestamps.push(frame.timestamp); draw(frame); };
  const decoder = new LiveVideoDecoder({
    codec: ScrcpyVideoCodecId.H264, hardwareAcceleration: 'prefer-software',
    renderer, probe, onError: error => { failure = error; },
  });
  const writer = decoder.writable.getWriter();
  try {
    await writer.write({ type: 'configuration', data: bytes(fixture.configuration) });
    for (let i = 0; i < fixture.packets.length; i++) {
      const pts = BigInt(i * 100000);
      probe.input(performance.now(), pts);
      await writer.write({ type: 'data', data: bytes(fixture.packets[i]), keyframe: i === 0, pts });
    }
    const deadline = performance.now() + 8000;
    while (decoder.framesRendered < fixture.packets.length) {
      if (failure) throw failure;
      if (performance.now() > deadline) throw new Error('Real H.264 burst failed to produce every frame');
      await nextPaint();
    }
    await nextPaint();
    if (failure) throw failure;
    return { timestamps, sample: probe.sample(decoder.queueSize, 'prefer-software'), presented: renderer.framesPresented };
  } finally { renderer.dispose(); decoder.dispose(); writer.releaseLock(); }
}

/** Real compressed frames arriving together, preserved as three paced paints. */
export async function runPacedVideo(fixture: Fixture) {
  const { PlayoutClock } = await import('../src/utils/playoutClock');
  const clock = new PlayoutClock('playback');
  const canvas = document.createElement('canvas');
  const paints: number[] = [];
  let failure: unknown;
  const renderer = new CanvasVideoRenderer(canvas, { clock, onPresented: t => paints.push(t.at), onError: e => { failure = e; } });
  const decoder = new LiveVideoDecoder({ codec: ScrcpyVideoCodecId.H264, hardwareAcceleration: 'prefer-software', renderer, onError: e => { failure = e; } });
  const writer = decoder.writable.getWriter();
  try {
    await writer.write({ type: 'configuration', data: bytes(fixture.configuration) });
    for (let i = 0; i < 3; i++) await writer.write({ type: 'data', data: bytes(fixture.packets[i]), keyframe: i === 0, pts: BigInt(i * 50000) });
    const deadline = performance.now() + 8000;
    while (paints.length < 3) {
      if (failure) throw failure;
      if (performance.now() > deadline) throw new Error('Paced H.264 burst did not present all three frames');
      await nextPaint();
    }
    return { paints, decoded: decoder.framesRendered, dropped: renderer.framesCoalesced, queued: renderer.bufferedFrames };
  } finally { renderer.dispose(); decoder.dispose(); clock.dispose(); writer.releaseLock(); }
}

/** Native WebAudio graph rendered offline: no speakers or autoplay permission. */
export async function runAudioPlayoutSmoke() {
  const { AudioPlayout } = await import('../src/utils/audioPlayout');
  const { PlayoutClock } = await import('../src/utils/playoutClock');
  const context = new OfflineAudioContext(2, 24000, 48000);
  const clock = new PlayoutClock('playback', () => 0);
  const player = new AudioPlayout(context as unknown as AudioContext, context.destination, clock, () => 0);
  try {
    const buffer = context.createBuffer(2, 960, 48000);
    buffer.getChannelData(0).fill(0.5);
    buffer.getChannelData(1).fill(0.25);
    const videoTarget = clock.target(1000000);
    player.schedule(buffer, 1000000); player.schedule(buffer, 1020000);
    const audio = await context.startRendering();
    return { videoTarget, before: audio.getChannelData(0)[4800], during: audio.getChannelData(0)[6000], second: audio.getChannelData(1)[7000], after: audio.getChannelData(0)[9000] };
  } finally { player.dispose(); clock.dispose(); }
}

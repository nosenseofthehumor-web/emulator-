import type { AdbScrcpyAudioStreamMetadata } from '@yume-chan/adb-scrcpy';
import type { ScrcpyMediaStreamPacket } from '@yume-chan/scrcpy';
import { WritableStream } from '@yume-chan/stream-extra';

// scrcpy "raw" audio = signed 16-bit little-endian PCM, 48 kHz, stereo.
const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const BYTES_PER_FRAME = CHANNELS * 2;

export interface ScrcpyAudioPlayer {
  resume: () => void;
  dispose: () => void;
}

/** Plays the phone's audio in the browser. Returns null if the device has no audio stream. */
export function playScrcpyAudio(meta: AdbScrcpyAudioStreamMetadata): ScrcpyAudioPlayer | null {
  if (meta.type !== 'success') return null;

  const Ctx: typeof AudioContext | undefined =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  const ctx = new Ctx({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  let nextTime = 0;
  let stopped = false;

  const play = (bytes: Uint8Array) => {
    const frames = Math.floor(bytes.byteLength / BYTES_PER_FRAME);
    if (frames === 0 || stopped) return;
    const now = ctx.currentTime;
    // Too far behind real time: drop this chunk so sound never drifts out of sync.
    if (nextTime > now + 0.4) return;

    const view = new DataView(bytes.buffer, bytes.byteOffset, frames * BYTES_PER_FRAME);
    const buffer = ctx.createBuffer(CHANNELS, frames, SAMPLE_RATE);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let i = 0; i < frames; i++) {
      left[i] = view.getInt16(i * BYTES_PER_FRAME, true) / 32768;
      right[i] = view.getInt16(i * BYTES_PER_FRAME + 2, true) / 32768;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    // Small cushion after an underrun to avoid crackling.
    if (nextTime < now + 0.02) nextTime = now + 0.06;
    source.start(nextTime);
    nextTime += buffer.duration;
  };

  void meta.stream
    .pipeTo(
      new WritableStream<ScrcpyMediaStreamPacket>({
        write(packet) {
          if (packet.type === 'data') play(packet.data);
        },
      })
    )
    .catch(() => {
      // Stream closes when the session ends
    });

  const resume = () => {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  };
  resume();

  return {
    resume,
    dispose: () => {
      stopped = true;
      void ctx.close().catch(() => {});
    },
  };
}

import { AudioPlayout } from './audioPlayout';
import type { PlayoutClock } from './playoutClock';
import type { AdbScrcpyAudioStreamMetadata } from '@yume-chan/adb-scrcpy';
import type { ScrcpyMediaStreamPacket } from '@yume-chan/scrcpy';
import { WritableStream } from '@yume-chan/stream-extra';

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const BYTES_PER_FRAME = CHANNELS * 2;

export interface ScrcpyAudioPlayer {
  resume: () => void;
  dispose: () => void;
}

export function isWebCodecsOpusSupported(): boolean {
  return typeof window !== 'undefined' && 'AudioDecoder' in window;
}

/**
 * Plays Android audio in the browser.
 * Supports ultra-low-bandwidth Opus (64 kbps via WebCodecs AudioDecoder) and raw PCM fallback.
 */
export function playScrcpyAudio(meta: AdbScrcpyAudioStreamMetadata, clock?: PlayoutClock): ScrcpyAudioPlayer | null {
  if (meta.type !== 'success') return null;

  const Ctx: typeof AudioContext | undefined =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  const ctx = new Ctx({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  // Android app audio is mastered low; a software emulator + 64 kbps Opus makes it
  // quieter still, so lift it ~5 dB before it reaches the speakers.
  const gain = ctx.createGain();
  gain.gain.value = 1.8;
  gain.connect(ctx.destination);
  let stopped = false;
  const timestampHasPts = new Map<number, boolean>();
  const playout = new AudioPlayout(ctx, gain, clock);

  let opusDecoder: AudioDecoder | null = null;
  if (meta.codec.webCodecId === 'opus' && typeof AudioDecoder !== 'undefined') {
    try {
      opusDecoder = new AudioDecoder({
        output(audioData: AudioData) {
          try {
            const frames = audioData.numberOfFrames;
            const ch = Math.min(2, Math.max(1, audioData.numberOfChannels));
            if (frames > 0 && !stopped) {
              const buffer = ctx.createBuffer(ch, frames, audioData.sampleRate || SAMPLE_RATE);
              const fmt = audioData.format || 'f32-planar';
              if (fmt.endsWith('-planar')) {
                for (let c = 0; c < ch; c++) {
                  const plane = new Float32Array(frames);
                  audioData.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
                  buffer.copyToChannel(plane, c);
                }
              } else {
                const interleaved = new Float32Array(frames * ch);
                audioData.copyTo(interleaved, { planeIndex: 0, format: 'f32' });
                for (let c = 0; c < ch; c++) {
                  const channelData = buffer.getChannelData(c);
                  for (let i = 0; i < frames; i++) {
                    channelData[i] = interleaved[i * ch + c];
                  }
                }
              }
              playout.schedule(buffer, timestampHasPts.get(audioData.timestamp) ? audioData.timestamp : undefined);
            }
          } finally {
            timestampHasPts.delete(audioData.timestamp);
            audioData.close();
          }
        },
        error() {
          // Ignore transient audio decode glitches
        },
      });
      opusDecoder.configure({
        codec: 'opus',
        sampleRate: SAMPLE_RATE,
        numberOfChannels: CHANNELS,
      });
    } catch {
      opusDecoder = null;
    }
  }

  const playPcm = (bytes: Uint8Array, pts?: bigint) => {
    const frames = Math.floor(bytes.byteLength / BYTES_PER_FRAME);
    if (frames === 0 || stopped) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, frames * BYTES_PER_FRAME);
    const buffer = ctx.createBuffer(CHANNELS, frames, SAMPLE_RATE);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let i = 0; i < frames; i++) {
      left[i] = view.getInt16(i * BYTES_PER_FRAME, true) / 32768;
      right[i] = view.getInt16(i * BYTES_PER_FRAME + 2, true) / 32768;
    }
    playout.schedule(buffer, pts === undefined ? undefined : Number(pts));
  };

  let timestampUs = 0;
  void meta.stream
    .pipeTo(
      new WritableStream<ScrcpyMediaStreamPacket>({
        write(packet) {
          if (stopped) return;
          if (opusDecoder) {
            if (packet.type === 'configuration') return;
            try {
              const stamp = packet.pts !== undefined ? Number(packet.pts) : timestampUs;
              if (timestampHasPts.size >= 256) timestampHasPts.delete(timestampHasPts.keys().next().value!);
              timestampHasPts.set(stamp, packet.pts !== undefined);
              opusDecoder.decode(
                new EncodedAudioChunk({
                  type: 'key',
                  timestamp: stamp,
                  data: packet.data,
                })
              );
              timestampUs += 20_000;
            } catch {
              // Ignore dropped chunk
            }
            return;
          }
          if (packet.type === 'data') {
            playPcm(packet.data, packet.pts);
          }
        },
      })
    )
    .catch(() => {
      // Stream closes when session ends
    });

  const resume = () => {
    if (ctx.state === 'suspended') void ctx.resume().then(() => { if (!stopped && clock?.isBuffered()) clock.reset(); }).catch(() => {});
  };
  resume();

  return {
    resume,
    dispose: () => {
      stopped = true;
      playout.dispose();
      timestampHasPts.clear();
      try {
        opusDecoder?.close();
      } catch {
        // Ignore
      }
      void ctx.close().catch(() => {});
    },
  };
}

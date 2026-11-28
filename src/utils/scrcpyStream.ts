import type { Adb } from '@yume-chan/adb';
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy';
import { DefaultServerPath, type ScrcpyControlMessageWriter } from '@yume-chan/scrcpy';
import {
  BitmapVideoFrameRenderer,
  WebCodecsVideoDecoder,
} from '@yume-chan/scrcpy-decoder-webcodecs';
import { playScrcpyAudio, type ScrcpyAudioPlayer } from './scrcpyAudio';
import {
  ReadableStream as AdbReadableStream,
  WritableStream as AdbWritableStream,
  type MaybeConsumable,
} from '@yume-chan/stream-extra';

let cachedServerBinary: Uint8Array | null = null;

async function loadScrcpyServerBinary(): Promise<Uint8Array> {
  if (cachedServerBinary) return cachedServerBinary;
  const res = await fetch('/scrcpy-server.bin');
  if (!res.ok) {
    throw new Error(`Failed to load scrcpy-server.bin (${res.status})`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  cachedServerBinary = buf;
  return buf;
}

function uint8ArrayToStream(bytes: Uint8Array): AdbReadableStream<MaybeConsumable<Uint8Array>> {
  let sent = false;
  return new AdbReadableStream<MaybeConsumable<Uint8Array>>({
    pull(controller) {
      if (sent) {
        controller.close();
        return;
      }
      sent = true;
      controller.enqueue(bytes);
    },
  });
}

export interface ScrcpySession {
  client: AdbScrcpyClient<AdbScrcpyOptions3_3_3<true>>;
  decoder: WebCodecsVideoDecoder;
  controller: ScrcpyControlMessageWriter | undefined;
  /** Call from a click/touch so the browser allows sound to start. */
  resumeAudio: () => void;
  dispose: () => Promise<void>;
}

export type ScrcpyPreset = 'fast' | 'hd' | 'safe';

export interface StartScrcpyOptions {
  adb: Adb;
  canvas: HTMLCanvasElement;
  preset: ScrcpyPreset;
  /** Forward phone audio to the browser (needs Android 11+). */
  audio?: boolean;
  onResize: (width: number, height: number) => void;
  onError: (err: Error) => void;
}

export function isScrcpyWebCodecsSupported(): boolean {
  return WebCodecsVideoDecoder.isSupported;
}

const PRESETS: Record<ScrcpyPreset, { maxSize: number; videoBitRate: number; maxFps: number }> = {
  fast: { maxSize: 1024, videoBitRate: 4_000_000, maxFps: 60 },
  hd: { maxSize: 0, videoBitRate: 8_000_000, maxFps: 60 },
  // Lowest-risk settings, used as a last retry before falling back to slow screenshots.
  safe: { maxSize: 720, videoBitRate: 2_000_000, maxFps: 30 },
};

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export async function startScrcpySession({
  adb,
  canvas,
  preset,
  audio = false,
  onResize,
  onError,
}: StartScrcpyOptions): Promise<ScrcpySession> {
  if (!WebCodecsVideoDecoder.isSupported) {
    throw new Error('Browser WebCodecs VideoDecoder is not supported.');
  }

  const serverBytes = await loadScrcpyServerBinary();
  await AdbScrcpyClient.pushServer(adb, uint8ArrayToStream(serverBytes), DefaultServerPath);

  const cfg = PRESETS[preset];
  const options = new AdbScrcpyOptions3_3_3({
    video: true,
    audio,
    audioCodec: 'raw',
    control: true,
    clipboardAutosync: false,
    tunnelForward: true,
    videoCodec: 'h264',
    maxFps: cfg.maxFps,
    maxSize: cfg.maxSize,
    videoBitRate: cfg.videoBitRate,
    powerOn: true,
    cleanup: true,
  });

  let client: AdbScrcpyClient<AdbScrcpyOptions3_3_3<true>> | undefined;
  let decoder: WebCodecsVideoDecoder | undefined;
  let removeResizeListener: (() => void) | undefined;
  // Keep the tail of the server log so a failure can say WHY, instead of silently degrading.
  let serverLog = '';

  try {
    client = await AdbScrcpyClient.start(adb, DefaultServerPath, options);

    void client.output
      .pipeTo(
        new AdbWritableStream<string>({
          write(chunk) {
            serverLog = (serverLog + chunk + '\n').slice(-900);
          },
        })
      )
      .catch(() => {
        // Ignore stream close on disconnect
      });

    const videoStream = await withTimeout(
      client.videoStream,
      15_000,
      'Timed out waiting for the phone to start streaming video.'
    );
    const renderer = new BitmapVideoFrameRenderer(canvas);
    decoder = new WebCodecsVideoDecoder({
      codec: videoStream.metadata.codec,
      renderer,
      hardwareAcceleration: 'prefer-hardware',
    });

    removeResizeListener = decoder.sizeChanged(({ width, height }) => {
      if (width > 0 && height > 0) {
        onResize(width, height);
      }
    });

    let disposed = false;
    let audioPlayer: ScrcpyAudioPlayer | null = null;
    if (audio && client.audioStream) {
      void client.audioStream
        .then((meta) => {
          if (disposed) return;
          audioPlayer = playScrcpyAudio(meta);
        })
        .catch(() => {
          // Audio is optional; video keeps working without it
        });
    }

    const liveClient = client;
    const liveDecoder = decoder;
    const liveRemoveResize = removeResizeListener;

    void videoStream.stream.pipeTo(liveDecoder.writable).catch((err) => {
      if (!disposed) {
        onError(new Error(`${err instanceof Error ? err.message : String(err)} ${serverLog}`.trim()));
      }
    });

    void liveClient.exited.catch((err) => {
      if (!disposed) {
        onError(new Error(`${err instanceof Error ? err.message : String(err)} ${serverLog}`.trim()));
      }
    });

    return {
      client: liveClient,
      decoder: liveDecoder,
      controller: liveClient.controller,
      resumeAudio: () => audioPlayer?.resume(),
      dispose: async () => {
        if (disposed) return;
        disposed = true;
        audioPlayer?.dispose();
        liveRemoveResize();
        try {
          liveDecoder.dispose();
        } catch {
          // Ignore decoder cleanup errors
        }
        try {
          await liveClient.close();
        } catch {
          // Ignore client close errors
        }
      },
    };
  } catch (err) {
    // Give the server a moment to flush its log, then clean up whatever was half-started.
    await new Promise((r) => setTimeout(r, 250));
    try {
      removeResizeListener?.();
      decoder?.dispose();
    } catch {
      // Ignore
    }
    try {
      await client?.close();
    } catch {
      // Ignore
    }
    const base = err instanceof Error ? err.message : String(err);
    const log = serverLog.trim();
    throw new Error(log ? `${base} | server: ${log.split('\n').slice(-3).join(' / ')}` : base);
  }
}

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

export interface StartScrcpyOptions {
  adb: Adb;
  canvas: HTMLCanvasElement;
  preset: 'fast' | 'hd';
  /** Forward phone audio to the browser (needs Android 11+). */
  audio?: boolean;
  onResize: (width: number, height: number) => void;
  onError: (err: Error) => void;
}

export function isScrcpyWebCodecsSupported(): boolean {
  return WebCodecsVideoDecoder.isSupported;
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

  const options = new AdbScrcpyOptions3_3_3({
    video: true,
    audio,
    audioCodec: 'raw',
    control: true,
    clipboardAutosync: false,
    tunnelForward: true,
    videoCodec: 'h264',
    maxFps: 60,
    maxSize: preset === 'fast' ? 1024 : 0,
    videoBitRate: preset === 'fast' ? 4_000_000 : 8_000_000,
    powerOn: true,
    cleanup: true,
  });

  const client = await AdbScrcpyClient.start(adb, DefaultServerPath, options);

  // Always drain output stream so the scrcpy server process never blocks
  void client.output
    .pipeTo(
      new AdbWritableStream<string>({
        write() {
          // Consume server logs silently
        },
      })
    )
    .catch(() => {
      // Ignore stream close on disconnect
    });

  const videoStream = await client.videoStream;
  const renderer = new BitmapVideoFrameRenderer(canvas);
  const decoder = new WebCodecsVideoDecoder({
    codec: videoStream.metadata.codec,
    renderer,
    hardwareAcceleration: 'prefer-hardware',
  });

  const removeResizeListener = decoder.sizeChanged(({ width, height }) => {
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

  void videoStream.stream.pipeTo(decoder.writable).catch((err) => {
    if (!disposed) {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  });

  void client.exited.catch((err) => {
    if (!disposed) {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  });

  return {
    client,
    decoder,
    controller: client.controller,
    resumeAudio: () => audioPlayer?.resume(),
    dispose: async () => {
      if (disposed) return;
      disposed = true;
      audioPlayer?.dispose();
      removeResizeListener();
      try {
        decoder.dispose();
      } catch {
        // Ignore decoder cleanup errors
      }
      try {
        await client.close();
      } catch {
        // Ignore client close errors
      }
    },
  };
}

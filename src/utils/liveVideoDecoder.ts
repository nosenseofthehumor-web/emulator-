import { h264ParseConfiguration, ScrcpyVideoCodecId, type ScrcpyMediaStreamPacket } from '@yume-chan/scrcpy';
import { WritableStream } from '@yume-chan/stream-extra';
import type { CanvasVideoRenderer } from './videoRenderer';
import type { PipelineProbe } from './pipelineProbe';

/**
 * H.264 live decoder with bounded submission, real timestamps, and no second
 * draw scheduler. Never discard delta packets: later frames depend on them.
 * WebCodecs dequeue is submission capacity, NOT proof of decoded output.
 */
export class LiveVideoDecoder {
  static get isSupported() { return typeof globalThis.VideoDecoder !== 'undefined'; }
  readonly writable: WritableStream<ScrcpyMediaStreamPacket>;
  readonly maxQueued = 3;
  private readonly native: VideoDecoder;
  private config?: VideoDecoderConfig;
  private configuration?: Uint8Array;
  private needsKey = true;
  private stopped = false;
  private failure?: Error;
  private capture?: VideoFrame;
  private listeners = new Set<(size: { width: number; height: number }) => void>();
  private waiters = new Set<(error: Error) => void>();
  private submitted = new Map<number, number>();
  private timestamp = -1;
  private ptsOrigin?: bigint;
  private streamController?: { error(reason: unknown): void };
  framesRendered = 0;
  framesSkipped = 0;
  width = 0;
  height = 0;
  get queueSize() { return this.native.decodeQueueSize; }

  constructor(private readonly options: {
    codec: ScrcpyVideoCodecId;
    renderer: CanvasVideoRenderer;
    hardwareAcceleration?: HardwareAcceleration;
    probe?: PipelineProbe;
    onError?: (error: Error) => void;
  }) {
    if (options.codec !== ScrcpyVideoCodecId.H264) throw new Error('Live decoder requires H.264.');
    this.native = new VideoDecoder({
      output: (frame) => {
        if (this.stopped || this.failure) { frame.close(); return; }
        try {
          const now = performance.now();
          const submitted = this.submitted.get(frame.timestamp);
          this.submitted.delete(frame.timestamp);
          options.probe?.output(now, submitted);
          this.framesRendered++;
          this.setSize(frame.displayWidth, frame.displayHeight);
          this.capture?.close();
          this.capture = frame.clone();
          // Renderer clones once and retains only the latest frame until RAF.
          const sourcePts = this.ptsOrigin === undefined ? undefined : Number(this.ptsOrigin) + frame.timestamp;
          options.renderer.draw(frame, sourcePts);
        } catch (error) { this.fail(error); }
        finally { frame.close(); }
      },
      error: (error) => this.fail(error),
    });
    this.writable = new WritableStream<ScrcpyMediaStreamPacket>({
      start: (controller) => { this.streamController = controller; },
      write: (packet) => this.write(packet),
      abort: () => this.dispose(),
    });
  }

  sizeChanged = (listener: (size: { width: number; height: number }) => void) => {
    this.listeners.add(listener);
    if (this.width && this.height) listener({ width: this.width, height: this.height });
    return () => { this.listeners.delete(listener); };
  };

  private setSize(width: number, height: number) {
    if (this.width === width && this.height === height) return;
    this.width = width; this.height = height;
    // Do not resize/clear the canvas at SPS receipt. The renderer resizes only
    // when a real frame is painted, keeping the previous image during rotation.
    for (const listener of this.listeners) listener({ width, height });
  }

  private fail(reason: unknown) {
    if (this.stopped || this.failure) return;
    const error = reason instanceof Error ? reason : new Error(String(reason));
    this.failure = error;
    for (const reject of [...this.waiters]) reject(error);
    try { this.streamController?.error(error); } catch { /* stream already closed */ }
    this.options.onError?.(error);
  }

  private check() {
    if (this.failure) throw this.failure;
    if (this.stopped) throw new Error('Video decoder disposed.');
  }

  private async capacity() {
    this.check();
    if (this.native.decodeQueueSize < this.maxQueued) return;
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.native.removeEventListener('dequeue', check);
        this.waiters.delete(fail);
      };
      const fail = (error: Error) => { cleanup(); reject(error); };
      const check = () => {
        if (this.native.decodeQueueSize >= this.maxQueued) return;
        cleanup(); resolve();
      };
      const timer = setTimeout(() => fail(new Error('Browser video decoder stopped accepting frames.')), 3000);
      this.waiters.add(fail);
      this.native.addEventListener('dequeue', check);
      check(); // Handles capacity becoming available while installing listener.
    });
    this.check();
  }

  private async write(packet: ScrcpyMediaStreamPacket) {
    this.check();
    if (packet.type === 'configuration') {
      const parsed = h264ParseConfiguration(packet.data);
      const hex = (n: number) => n.toString(16).padStart(2, '0');
      this.config = {
        codec: `avc1.${hex(parsed.profileIndex)}${hex(parsed.constraintSet)}${hex(parsed.levelIndex)}`,
        hardwareAcceleration: this.options.hardwareAcceleration ?? 'no-preference',
        optimizeForLatency: true,
      };
      this.configuration = packet.data.slice();
      // Only codec reconfiguration resets the decoder. An ordinary keyframe
      // must not discard already queued frames every keyframe interval.
      this.options.renderer.reset?.();
      this.native.reset();
      this.submitted.clear();
      this.capture?.close(); this.capture = undefined;
      this.needsKey = true;
      this.ptsOrigin = undefined;
      this.timestamp = -1;
      this.options.probe?.resetSource();
      this.setSize(parsed.croppedWidth, parsed.croppedHeight);
      return;
    }
    if (!this.config || !this.configuration) throw new Error('Missing H.264 configuration.');
    if (this.needsKey && packet.keyframe === false) throw new Error('Expected H.264 keyframe after configuration.');
    const waitingAt = performance.now();
    await this.capacity();
    this.options.probe?.add('decodeWaitMs', performance.now() - waitingAt);
    let data = packet.data;
    const key = packet.keyframe !== false;
    if (this.needsKey) {
      this.native.configure(this.config);
      // Annex B requires SPS/PPS with the first keyframe after configure.
      data = new Uint8Array(this.configuration.length + packet.data.length);
      data.set(this.configuration); data.set(packet.data, this.configuration.length);
      this.needsKey = false;
    }
    if (packet.pts !== undefined) {
      this.ptsOrigin ??= packet.pts;
      // Preserve intervals without exposing an unsafe epoch-sized Number.
      this.timestamp = Number(packet.pts - this.ptsOrigin);
    } else this.timestamp = this.timestamp < 0 ? 0 : this.timestamp + 33333;
    const timestamp = this.timestamp;
    // Metadata stays bounded even if a codec drops output internally.
    if (this.submitted.size >= 120) this.submitted.delete(this.submitted.keys().next().value!);
    this.submitted.set(timestamp, performance.now());
    this.native.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data: data as Uint8Array<ArrayBuffer> }));
    this.options.probe?.queue(this.native.decodeQueueSize);
  }

  async snapshot(): Promise<Blob | undefined> {
    if (!this.capture || this.stopped) return undefined;
    const frame = this.capture.clone();
    try {
      const canvas = document.createElement('canvas');
      canvas.width = frame.displayWidth; canvas.height = frame.displayHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Screenshot canvas unavailable.');
      context.drawImage(frame, 0, 0);
      return await new Promise<Blob | undefined>(resolve => canvas.toBlob(blob => resolve(blob ?? undefined), 'image/png'));
    } finally { frame.close(); }
  }

  dispose() {
    if (this.stopped) return;
    this.stopped = true;
    for (const reject of [...this.waiters]) reject(new Error('Video decoder disposed.'));
    if (this.native.state !== 'closed') this.native.close();
    this.capture?.close(); this.capture = undefined;
    this.submitted.clear(); this.listeners.clear();
  }
}

import { AdbNoneProtocolSpawner, type Adb } from '@yume-chan/adb';
import { withDeadline } from './asyncDeadline';
import { createFirstFrameGate } from './firstFrameGate';
import { CanvasVideoRenderer } from './videoRenderer';
import { LiveVideoDecoder } from './liveVideoDecoder';
import { PlayoutClock, type PresentationMode } from './playoutClock';
import { observeBrowserScheduling } from './browserScheduling';
import { PipelineProbe, type PipelineSample } from './pipelineProbe';
import { StreamClock } from './streamClock';
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy';
import {
  DefaultServerPath,
  ScrcpyInstanceId,
  type ScrcpyControlMessageWriter,
  type ScrcpyMediaStreamPacket,
} from '@yume-chan/scrcpy';
import {
  isWebCodecsOpusSupported,
  playScrcpyAudio,
  type ScrcpyAudioPlayer,
} from './scrcpyAudio';
import {
  ReadableStream as AdbReadableStream,
  WritableStream as AdbWritableStream,
  type MaybeConsumable,
} from '@yume-chan/stream-extra';

export const STREAM_ENGINE_VERSION = 'live-canvas-5.1';

let cachedServerBinary: Uint8Array | null = null;

async function loadScrcpyServerBinary(signal: AbortSignal): Promise<Uint8Array> {
  if (cachedServerBinary) return cachedServerBinary;
  const res = await fetch('/scrcpy-server.bin', { signal });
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
  decoder: LiveVideoDecoder;
  readonly framesPresented: number;
  controller: ScrcpyControlMessageWriter | undefined;
  /** Call from a click/touch so the browser allows sound to start. */
  resumeAudio: () => void;
  setPresentationMode: (mode: PresentationMode) => void;
  interact: (active: boolean) => void;
  dispose: () => Promise<void>;
}

export type ScrcpyPreset = 'eco' | 'turbo' | 'balanced' | 'crisp' | 'fast' | 'hd' | 'fhd' | 'safe' | 'native720' | 'detail';

export interface StartScrcpyOptions {
  /** Abandon startup when the owning screen switches modes or disconnects. */
  signal?: AbortSignal;
  /** Hardware preference is a hint; a retry can let the browser choose another decoder. */
  decoderAcceleration?: HardwareAcceleration;
  adb: Adb;
  canvas: HTMLCanvasElement;
  preset: ScrcpyPreset;
  /** Forward phone audio to the browser (uses 64 kbps Opus when supported). */
  audio?: boolean;
  presentationMode?: PresentationMode;
  /** Optional low-latency MediaFormat codec options. */
  lowLatencyCodecOpts?: boolean;
  onResize: (width: number, height: number) => void;
  onError: (err: Error) => void;
  /**
   * Called about once a second. `rx` is video packets received from the phone,
   * `skipped` includes intentional coalescing before display refresh, not only
   * decoder loss. Compare against presentation rate before judging overload.
   */
  onStats?: (stats: {
    fps: number;
    rx: number;
    skipped: number;
    width: number;
    height: number;
    /** Video payload in the last second, kbit/s. */
    kbps: number;
    /**
     * How far packet arrival has drifted behind the encoder's own timestamps,
     * in ms. Flat when the link keeps up, climbing when packets queue in the
     * tunnel. Independent of how busy the screen is, unlike fps.
     */
    lagMs: number;
    pipeline?: PipelineSample;
  }) => void;
}

export function isScrcpyWebCodecsSupported(): boolean {
  return LiveVideoDecoder.isSupported;
}

const PRESETS: Record<
  ScrcpyPreset,
  { maxSize: number; videoBitRate: number; maxFps: number; codecOpts?: string }
> = {
  // NOTE: scrcpy's max_size caps the LONGEST side, not the width. A 720x1600
  // device streamed at max_size=720 is really 324x720 — which is why the old
  // "turbo" preset looked blurry. Sizes below are longest-side values.
  // The numbers that were measured smooth on a laptop: 720 longest side, which
  // is a 324x720 video from a 720x1600 panel. Costs ~12 MP/s of encoder
  // throughput. Above this a software H.264 encoder collapses, so every sharper
  // mode asks for 30 fps instead of 60 and tells the codec it is realtime.
  // Emergency rung: a slow link or a runner that is struggling elsewhere. Below
  // this, text stops being readable at all.
  eco: {
    maxSize: 640,
    videoBitRate: 1_500_000,
    maxFps: 30,
    codecOpts: 'i-frame-interval=2,max-bframes=0,priority=0',
  },
  turbo: {
    maxSize: 720,
    videoBitRate: 2_600_000,
    maxFps: 60,
    codecOpts: 'i-frame-interval=2,max-bframes=0,bitrate-mode=2,priority=0',
  },
  // Bigger than the 720x1600 cloud panel's short side, so on that panel this is
  // simply 432x960 (0.41 MP) at 30 fps: more real pixels per frame than turbo at
  // twice the frame rate. Whether the runner can afford it is measured at
  // runtime by the quality governor, not assumed.
  balanced: {
    maxSize: 960,
    videoBitRate: 3_500_000,
    // 25 fps cap and 1s keyframes: same smooth-pacing treatment as fast/hd.
    maxFps: 25,
    codecOpts: 'i-frame-interval=1,max-bframes=0,priority=0',
  },
  // 1:1 with a 360x800 Android panel. Same encode cost as turbo (~0.3 MP per
  // frame) but nothing is downscaled, so text is genuinely sharp instead of
  // resampled mush. This is the preset the panel switcher pairs with.
  //
  // Keyframe interval is 2 s everywhere, not 4: the tunnel is reliable TCP, so
  // there is no packet loss to recover from, but the *decoder* drops frames when
  // the browser cannot keep up and one skipped P-frame corrupts the picture until
  // the next keyframe. 2 s halves the keyframe tax while keeping that damage
  // window short; 4 s turns every hiccup into seconds of mush.
  crisp: {
    // Native resolution (no max_size) so nothing is resampled. VBR instead of
    // CBR: rate-controlled CBR starves high-motion scenes like sport, which is
    // exactly what made the picture look like a 3gp clip.
    maxSize: 0,
    videoBitRate: 8_000_000,
    maxFps: 30,
    codecOpts: 'i-frame-interval=2,max-bframes=0,priority=0',
  },
  fast: {
    maxSize: 1280,
    // 4.5 Mbps (was 5): ~10% smaller frames transfer faster through the
    // guest->host handoff, which is the per-frame bottleneck at this size.
    videoBitRate: 4_500_000,
    // 25 fps cap: the pipeline sustains ~22-25 at this size, so asking for 30
    // makes the encoder overshoot and jitter. Capping at the sustainable rate
    // gives steady pacing instead of bursts. 1s keyframes recover faster from
    // any dropped frame, which reads as stutter if the interval is 2s.
    maxFps: 25,
    codecOpts: 'i-frame-interval=1,max-bframes=0,priority=0',
  },
  hd: {
    // 0 = no limit: encode the panel's real resolution (1080x2400 on a local PC).
    // Heaviest option; the fps chip tells you whether the machine can afford it.
    maxSize: 0,
    // 9 Mbps (was 10): same handoff reasoning as fast.
    videoBitRate: 9_000_000,
    // Capped at 25 fps and 1s keyframes for the same reason as fast: steady
    // pacing at the sustainable rate beats chasing 30 and stuttering.
    maxFps: 25,
    codecOpts: 'i-frame-interval=1,max-bframes=0,priority=0',
  },
  fhd: {
    maxSize: 1920,
    videoBitRate: 8_000_000,
    maxFps: 25,
    codecOpts: 'i-frame-interval=1,max-bframes=0,priority=0',
  },
  detail: {
    maxSize: 0,
    videoBitRate: 6_000_000,
    maxFps: 20,
    codecOpts: 'i-frame-interval=2,max-bframes=0,priority=0',
  },
  native720: {
    maxSize: 0, // Native guest pixels, never a longest-side cap.
    videoBitRate: 8_000_000,
    maxFps: 25,
    codecOpts: 'i-frame-interval=2,max-bframes=0,priority=0',
  },
  safe: {
    maxSize: 960,
    videoBitRate: 2_000_000,
    maxFps: 30,
  },
};

/**
 * Local emulators (the Windows installer, run-local.sh) sit next to a real GPU,
 * so they can stream native resolution. Remote cloud runners encode on the
 * vCPU and stay on the turbo preset unless the user asks for more.
 */
export function isLocalBridge(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem('droidpocket_ws_url') || '';
    return /^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(raw);
  } catch {
    return false;
  }
}

export const STREAM_QUALITY_KEY = 'droidpocket_stream_quality';

/** Host of the bridge this tab is connected to, for the UI to display. */
export function bridgeHost(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    const raw = localStorage.getItem('droidpocket_ws_url') || '';
    if (!raw) return '';
    return new URL(raw.replace(/^ws/, 'http')).host;
  } catch {
    return '';
  }
}

export interface HostStat {
  cpus: number;
  busyPct: number;
  load: number[];
  procs: Array<{ name: string; vcpu: number }>;
}

/**
 * Ask the bridge for the runner's own CPU usage.
 *
 * The guest cannot see this: with `-gpu swiftshader_indirect` every pixel is
 * rasterised in the emulator process on the host, so "the guest is 38% idle"
 * says nothing about whether the runner is saturated. Returns null when the
 * bridge is older than the endpoint, or is not reachable.
 */
export async function fetchHostStat(timeoutMs = 5000): Promise<HostStat | null> {
  if (typeof localStorage === 'undefined') return null;
  let raw = '';
  try {
    raw = localStorage.getItem('droidpocket_ws_url') || '';
  } catch {
    return null;
  }
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.replace(/^ws/, 'http'));
  } catch {
    return null;
  }
  const token = url.searchParams.get('token') || '';
  url.pathname = '/hoststat';
  url.search = '';
  url.hash = '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.toString(), {
      headers: token ? { 'X-Bridge-Token': token } : {},
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data && data.ok ? (data as HostStat) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type StreamPresetMode =
  | 'scrcpy-auto'
  | 'scrcpy-turbo'
  | 'scrcpy-crisp'
  | 'scrcpy-crisp-m'
  | 'scrcpy-crisp-l'
  | 'scrcpy-fast'
  | 'scrcpy-hd'
  | 'scrcpy-display'
  | 'scrcpy-1080p'
  | 'scrcpy-native720'
  | 'scrcpy-detail';

// Native720 is deliberately not persisted: this experiment needs explicit opt-in.
const PRESET_MODES: StreamPresetMode[] = [
  'scrcpy-auto',
  'scrcpy-turbo',
  'scrcpy-crisp',
  'scrcpy-crisp-m',
  'scrcpy-crisp-l',
  'scrcpy-fast',
  'scrcpy-hd',
  'scrcpy-display',
  'scrcpy-1080p',
  'scrcpy-detail',
];

/**
 * Panels where the streamed video is the panel's own resolution (1:1), so the
 * encode cost is the panel's pixel count and nothing is resampled. Bigger panel
 * = more real pixels = more detail, at proportionally more encode cost.
 */
export type CrispMode = 'scrcpy-crisp' | 'scrcpy-crisp-m' | 'scrcpy-crisp-l';

export const CRISP_PANELS: Record<CrispMode, { size: string; density: string }> = {
  'scrcpy-crisp': { size: '360x800', density: '160' }, // 0.29 MP
  'scrcpy-crisp-m': { size: '432x960', density: '192' }, // 0.41 MP
  'scrcpy-crisp-l': { size: '540x1200', density: '240' }, // 0.65 MP
};

export function isCrispMode(mode: string): mode is CrispMode {
  return mode in CRISP_PANELS;
}

/**
 * The panel Auto renders at: exactly 2x the AVD's physical 360x800. The guest
 * draws real 720x1600 detail (text at 2x samples) while SwiftShader still
 * presents into the cheap 0.29 MP physical framebuffer, so the expensive part
 * of a frame stays cheap and the detail comes from the logical render. Measured
 * on the cloud runner: 720x1600 panel + 1280 stream = 26 fps, the same rate as
 * the 1:1 360x800 rung but with a supersampled picture instead of an upscaled
 * one. This is the panel every non-Crisp mode wants; the manual Crisp modes
 * keep their own 1:1 panels for people who prefer no resampling at all.
 */
export const SHARP_PANEL = { size: '720x1600', density: '320' };

export function presetSettings(preset: ScrcpyPreset) {
  return { ...PRESETS[preset], downsizeOnError: presetAllowsDownsize(preset) };
}

/** Native quality comparisons must fail visibly instead of silently resizing. */
export function presetAllowsDownsize(preset: ScrcpyPreset): boolean {
  return preset !== 'native720' && preset !== 'detail';
}

/** Longest side requested; 0 means native. */
export function presetMaxSize(preset: ScrcpyPreset): number {
  return PRESETS[preset].maxSize;
}

/**
 * The Auto ladder, cheapest to most expensive, each rung strictly more pixels
 * per frame than the one below it.
 *
 * Every rung is judged against the same floor (MIN_SMOOTH_FPS), because "smooth"
 * means 25-30 fps to a person regardless of what the preset asks for; turbo asks
 * for 60 and delivering 30 is fine.
 *
 * Note there is deliberately no rung above 960 here: 540x1200 (0.65 MP) was
 * measured at 7-8 fps on the cloud runner, so putting it on the ladder would
 * only teach the governor to climb into a cliff and fall back out of it.
 *
 * The ladder never resizes the Android panel. On the 720x1600 cloud panel the
 * top rung becomes 432x960; on a device already showing a 360x800 panel it is
 * simply native 1:1. Leaving the panel alone means Auto is safe to enable on a
 * real phone, where shrinking the display would be far more disruptive than a
 * resolution change.
 */
export interface AutoRung {
  preset: ScrcpyPreset;
  label: string;
  /** Android panel this rung renders at (SHARP_PANEL for the emulator ladder). */
  panel?: { size: string; density: string };
}

/**
 * The pipeline has a fixed ~35 ms per-frame cost on the cloud runner (SwiftShader
 * presentation + the guest->host handoff), so it tops out near 28 fps whatever
 * resolution you ask for. Pixels are nearly free: 0.18 MP, 0.29 MP and 0.74 MP
 * delivered all landed within noise of 26 fps. The ladder therefore walks up in
 * *sharpness*, not in frame rate, and both rungs render on the 720x1600 panel
 * (SHARP_PANEL) so the picture is supersampled rather than upscaled.
 *
 * Rung 0 is the measured config: 720x1600 render, 1280 stream, 26 fps. Rung 1
 * is native (the full 720x1600 delivered); it is unmeasured, so the governor
 * only climbs to it after rung 0 holds the smoothness floor, and steps back if
 * it does not. There is no Eco rung: shrinking the video does not make this
 * pipeline faster, it only makes it blurrier.
 */
export const AUTO_LADDER: AutoRung[] = [
  // Smooth rung: 960 stream (432x960 delivered). The pipeline's per-frame cost
  // rises with motion (larger frames to transfer and encode), so 1280 can drop
  // to 13-19 fps while swiping even with the guest idle. This rung is the
  // fallback the governor steps down to when interaction is not smooth.
  { preset: 'balanced', label: 'Smooth · 720x1600 panel · 960', panel: SHARP_PANEL },
  // Sharp rung: the measured 26 fps config on static content. Starts here; the
  // governor steps down to Smooth if swiping drops below the floor.
  { preset: 'fast', label: 'Sharp · 720x1600 panel · 1280', panel: SHARP_PANEL },
  // Native rung: full 720x1600 delivered. Earned by holding the floor on Sharp.
  { preset: 'hd', label: 'Sharp+ · 720x1600 panel · native', panel: SHARP_PANEL },
];

/**
 * For a real phone, where resizing the panel would be far more disruptive than
 * a resolution change: cap the encode size and leave the display alone.
 */
export const AUTO_LADDER_CAPPED: AutoRung[] = [
  { preset: 'eco', label: 'Eco · 640' },
  { preset: 'turbo', label: 'Turbo · 720 @60' },
  { preset: 'balanced', label: 'Balanced · 960' },
];

/** Pick the ladder once per session: 1:1 rungs only where resizing is safe. */
export function autoLadder(emulator: boolean): AutoRung[] {
  return emulator ? AUTO_LADDER : AUTO_LADDER_CAPPED;
}

// Start at Sharp (1280): the sharpest config measured at the frame-rate ceiling
// on static content. The governor steps down to Smooth if swiping is not smooth,
// and up to native if Sharp holds comfortably.
export const AUTO_START_RUNG = 1;

/** Below this, a stream reads as a slideshow. Also the governor's floor. */
export const MIN_SMOOTH_FPS = 25;

/** Frames per second a mode asks for; the UI judges fps against this. */
export function targetFpsForMode(mode: string): number {
  return PRESETS[presetForMode(mode, AUTO_START_RUNG)].maxFps;
}

/** Saved user choice, else the proven-smooth preset. */
export function presetForMode(
  mode: string,
  autoRung: number,
  ladder: AutoRung[] = AUTO_LADDER
): ScrcpyPreset {
  if (mode === 'scrcpy-auto') {
    const rung = Math.max(0, Math.min(ladder.length - 1, Math.round(autoRung)));
    return ladder[rung].preset;
  }
  if (mode === 'scrcpy-detail') return 'detail';
  if (mode === 'scrcpy-native720') return 'native720';
  if (isCrispMode(mode)) return 'crisp';
  if (mode === 'scrcpy-display' || mode === 'scrcpy-1080p') return 'fhd';
  if (mode === 'scrcpy-hd') return 'hd';
  if (mode === 'scrcpy-fast') return 'fast';
  return 'turbo';
}

export function preferredStreamMode(): StreamPresetMode {
  try {
    const saved = localStorage.getItem(STREAM_QUALITY_KEY);
    if (saved && (PRESET_MODES as string[]).includes(saved)) return saved as StreamPresetMode;
  } catch {
    // Ignore storage errors
  }
  // Auto starts on exactly the preset that used to be the default (turbo), so
  // enabling it costs nothing up front; it only moves once it has measured that
  // a rung holds, or that one does not.
  return 'scrcpy-auto';
}

export function rememberStreamMode(mode: string): void {
  try {
    if ((PRESET_MODES as string[]).includes(mode)) {
      localStorage.setItem(STREAM_QUALITY_KEY, mode);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function startScrcpySession({
  signal,
  decoderAcceleration = 'prefer-hardware',
  adb,
  canvas,
  preset,
  audio = false,
  presentationMode = 'live',
  lowLatencyCodecOpts = true,
  onResize,
  onError,
  onStats,
}: StartScrcpyOptions): Promise<ScrcpySession> {
  if (!LiveVideoDecoder.isSupported) {
    throw new Error('Browser WebCodecs VideoDecoder is not supported.');
  }

  const startup = new AbortController();
  const startupTimer = setTimeout(() => startup.abort(
    new Error('Stream startup exceeded 45 seconds. Try reconnecting the bridge.')
  ), 45_000);
  const cancelStartup = () => startup.abort(signal?.reason);
  signal?.addEventListener('abort', cancelStartup, { once: true });
  if (signal?.aborted) cancelStartup();
  const wait = <T>(promise: Promise<T>, stage: string, ms = 15_000,
    onLateResolve?: (value: T) => void | PromiseLike<void>) =>
    withDeadline(promise, ms, `Stream startup timed out: ${stage}.`, startup.signal, onLateResolve);
  const closeClient = (value: AdbScrcpyClient<AdbScrcpyOptions3_3_3<true>>) =>
    withDeadline(value.close(), 2000, 'Stream cleanup timed out.').catch(() => undefined);

  const cfg = PRESETS[preset];
  const useOpus = audio && isWebCodecsOpusSupported();
  const options = new AdbScrcpyOptions3_3_3({
    // A stale attempt must never consume the next attempt's video socket.
    scid: ScrcpyInstanceId.random(),
    video: true,
    audio,
    audioCodec: useOpus ? 'opus' : 'raw',
    ...(useOpus ? { audioBitRate: 64_000 } : {}),
    control: true,
    clipboardAutosync: false,
    tunnelForward: true,
    videoCodec: 'h264',
    maxFps: cfg.maxFps,
    maxSize: cfg.maxSize,
    // scrcpy otherwise silently retries a smaller encoder surface on failure.
    downsizeOnError: presetAllowsDownsize(preset),
    videoBitRate: cfg.videoBitRate,
    ...(lowLatencyCodecOpts && cfg.codecOpts ? { videoCodecOptions: cfg.codecOpts } : {}),
    powerOn: true,
    stayAwake: true,
    cleanup: true,
  }, {
    spawner: new AdbNoneProtocolSpawner((command) =>
      adb.subprocess.noneProtocol.spawn(command, startup.signal)),
  });

  let client: AdbScrcpyClient<AdbScrcpyOptions3_3_3<true>> | undefined;
  let decoder: LiveVideoDecoder | undefined;
  let renderer: CanvasVideoRenderer | undefined;
  let removeResizeListener: (() => void) | undefined;
  let statsVersion = 0;
  let statsTimer: ReturnType<typeof setInterval> | undefined;
  let rxPackets = 0;
  let rxBytes = 0;
  let lagMs = 0;
  const clock = new StreamClock();
  const probe = new PipelineProbe();
  const playoutClock = new PlayoutClock(presentationMode);
  const stopSchedulingProbe = observeBrowserScheduling(probe);
  let serverLog = '';
  let disposed = false;
  let audioPlayer: ScrcpyAudioPlayer | null = null;
  const disposeAudio = () => audioPlayer?.dispose();
  let frameGate: ReturnType<typeof createFirstFrameGate> | undefined;

  try {
    if (startup.signal.aborted) throw startup.signal.reason;
    const serverBytes = await wait(loadScrcpyServerBinary(startup.signal), 'downloading streaming server');
    const sync = await wait(adb.sync(), 'opening ADB file transfer', 15_000,
      (lateSync) => lateSync.dispose());
    try {
      await wait(sync.write({ filename: DefaultServerPath, file: uint8ArrayToStream(serverBytes) }),
        'uploading streaming server');
    } finally {
      await withDeadline(sync.dispose(), 2000, 'ADB file transfer cleanup timed out.');
    }
    client = await wait(AdbScrcpyClient.start(adb, DefaultServerPath, options),
      'connecting to Android streaming server', 20_000, closeClient);
    // Startup can fail before the normal live exit watcher is installed.
    void client.exited.catch(() => undefined);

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

    const videoStream = await wait(client.videoStream, 'waiting for video metadata');
    // Metadata and SPS dimensions do not prove the decoder has displayed video.
    // Keep this attempt in startup until the first frame has actually been drawn.
    const gate = createFirstFrameGate(onError);
    frameGate = gate;
    const failStream = (reason: unknown) => gate.fail(new Error(
      `${reason instanceof Error ? reason.message : String(reason)} ${serverLog}`.trim()
    ));
    renderer = new CanvasVideoRenderer(canvas, {
      onPresented: ({ at, waitMs, drawMs }) => {
        probe.present(at, waitMs, drawMs);
        if (!disposed && !startup.signal.aborted) gate.drawn();
      },
      onError: failStream,
      onCoalesced: () => probe.coalesce(),
      clock: playoutClock,
    });
    const liveRenderer = renderer;
    decoder = new LiveVideoDecoder({
      codec: videoStream.metadata.codec,
      renderer: liveRenderer,
      hardwareAcceleration: decoderAcceleration,
      probe,
      onError: failStream,
    });

    removeResizeListener = decoder.sizeChanged(({ width, height }) => {
      if (width > 0 && height > 0) {
        onResize(width, height);
      }
    });

    // Count completed canvas presentations, not decoder callbacks. Stage
    // telemetry reports decode output separately; packet counts alone cannot
    // establish where a playback stall started.
    if (onStats) {
      let sampleVersion = statsVersion;
      let lastResyncs = playoutClock.resyncs;
      let lastFrames = liveRenderer.framesPresented;
      let lastCoalesced = liveRenderer.framesCoalesced;
      let suspended = document.hidden;
      let lastSkipped = decoder.framesSkipped;
      let lastRx = rxPackets;
      let lastBytes = rxBytes;
      let lastAt = performance.now();
      statsTimer = setInterval(() => {
        const now = performance.now();
        const elapsed = (now - lastAt) / 1000;
        if (elapsed < 0.2) return;
        const visibilityReset = document.hidden || suspended;
        if (visibilityReset || sampleVersion !== statsVersion) {
          sampleVersion = statsVersion;
          lastResyncs = playoutClock.resyncs;
          probe.clearWindow();
          suspended = document.hidden;
          lastFrames = liveRenderer.framesPresented;
          lastCoalesced = liveRenderer.framesCoalesced;
          lastSkipped = decoder?.framesSkipped ?? lastSkipped;
          lastRx = rxPackets;
          lastBytes = rxBytes;
          lastAt = now;
          if (visibilityReset) { clock.reset(); lagMs = 0; }
          return;
        }
        const frames = liveRenderer.framesPresented;
        const skippedTotal = decoder?.framesSkipped ?? lastSkipped;
        const fps = Math.max(0, Math.round((frames - lastFrames) / elapsed));
        const shots = Math.max(0, Math.round((rxPackets - lastRx) / elapsed));
        // Both counters include intentional coalescing, not proof of decode
        // failure. Keep units per second consistent even after a delayed timer.
        const coalesced = liveRenderer.framesCoalesced;
        const skipped = Math.max(0, Math.round(Math.max(skippedTotal - lastSkipped, coalesced - lastCoalesced) / elapsed));
        lastCoalesced = coalesced;
        const kbps = Math.max(0, Math.round(((rxBytes - lastBytes) * 8) / 1000 / elapsed));
        lastFrames = frames;
        lastSkipped = skippedTotal;
        lastRx = rxPackets;
        lastBytes = rxBytes;
        lastAt = now;
        const resyncsInSample = playoutClock.resyncs - lastResyncs;
        lastResyncs = playoutClock.resyncs;
        onStats({
          fps,
          rx: shots,
          skipped,
          width: decoder?.width ?? 0,
          height: decoder?.height ?? 0,
          kbps,
          lagMs,
          pipeline: { ...probe.sample(decoder?.queueSize ?? 0, decoderAcceleration),
            presentation: playoutClock.mode, bufferMs: playoutClock.isBuffered() ? playoutClock.bufferMs : 0,
            bufferedFrames: liveRenderer.bufferedFrames, resyncs: playoutClock.resyncs,
            resyncsInSample, playoutState: playoutClock.state() },
        });
      }, 1000);
    }

    if (audio && client.audioStream) {
      void client.audioStream
        .then((meta) => {
          if (disposed) return;
          audioPlayer = playScrcpyAudio(meta, playoutClock);
        })
        .catch(() => {
          // Audio is optional; video keeps working without it
        });
    }

    const liveClient = client;
    const liveDecoder = decoder;
    const liveRemoveResize = removeResizeListener;

    // Count packets on the way to the decoder so a low frame rate can be
    // attributed to the phone (few packets) or the browser (many, few rendered).
    const decoderWriter = liveDecoder.writable.getWriter();
    void videoStream.stream
      .pipeTo(
        new AdbWritableStream<ScrcpyMediaStreamPacket>({
          async write(chunk) {
            if (chunk.type === 'configuration') {
              clock.reset();
              lagMs = 0;
            } else if (chunk.type === 'data') {
              probe.input(performance.now(), chunk.pts);
              rxPackets += 1;
              rxBytes += chunk.data.byteLength;
              if (chunk.pts !== undefined) lagMs = clock.observe(chunk.pts, performance.now());
            }
            await decoderWriter.write(chunk);
          },
          close() {
            return decoderWriter.close();
          },
        })
      )
      .then(
        () => failStream(new Error('Android video stream ended.')),
        failStream,
      );

    void liveClient.exited.then(
      () => failStream(new Error('Android streaming server exited.')),
      failStream,
    );

    await wait(gate.ready, 'waiting for the first decoded video frame', 12_000);
    // The stream can end immediately after drawing; don't publish a dead session.
    gate.start();
    clearTimeout(startupTimer);
    return {
      client: liveClient,
      decoder: liveDecoder,
      get framesPresented() { return liveRenderer.framesPresented; },
      controller: liveClient.controller,
      resumeAudio: () => audioPlayer?.resume(),
      setPresentationMode: (mode) => {
        if (playoutClock.mode === mode) return;
        playoutClock.setMode(mode);
        statsVersion++;
        probe.clearWindow();
      },
      interact: (active) => playoutClock.interact(active),
      dispose: async () => {
        if (disposed) return;
        disposed = true;
        gate.dispose();
        signal?.removeEventListener('abort', cancelStartup);
        startup.abort();
        if (statsTimer) clearInterval(statsTimer);
        audioPlayer?.dispose();
        stopSchedulingProbe();
        playoutClock.dispose();
        liveRemoveResize();
        liveRenderer.dispose();
        try {
          liveDecoder.dispose();
        } catch {
          // Ignore decoder cleanup errors
        }
        try {
          await closeClient(liveClient);
        } catch {
          // Ignore client close errors
        }
      },
    };
  } catch (err) {
    disposed = true;
    frameGate?.dispose();
    disposeAudio();
    stopSchedulingProbe();
    playoutClock.dispose();
    clearTimeout(startupTimer);
    signal?.removeEventListener('abort', cancelStartup);
    startup.abort();
    if (statsTimer) clearInterval(statsTimer);
    try {
      removeResizeListener?.();
      renderer?.dispose();
      decoder?.dispose();
    } catch {
      // Ignore
    }
    try {
      if (client) await closeClient(client);
    } catch {
      // Ignore
    }
    const base = err instanceof Error ? err.message : String(err);
    const log = serverLog.trim();
    throw new Error(log ? `${base} | server: ${log.split('\n').slice(-3).join(' / ')}` : base);
  }
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Adb } from '@yume-chan/adb';
import { collectQuickStreamDiagnostics, type PresentedSample } from '../../utils/quickStreamDiagnostics';
import type { PresentationMode } from '../../utils/playoutClock';
import { streamWorkFor } from '../../utils/streamWorkQueue';
import { DETAIL_PANEL, NATIVE_720_PANEL, nativeDisplayFor } from '../../utils/nativeDisplayTest';
import { withDeadline } from '../../utils/asyncDeadline';
import { TouchQueue } from '../../utils/touchQueue';
import { collectGameGraphicsDiagnostics } from '../../utils/gameGraphicsDiagnostics';
import { collectPlaybackDiagnostics } from '../../utils/playbackDiagnostics';
import { DecodeHealth, StreamRecovery, displayPanel } from '../../utils/streamStability';
import {
  AndroidKeyCode,
  AndroidKeyEventAction,
  AndroidMotionEventAction,
  ScrcpyPointerId,
} from '@yume-chan/scrcpy';
import {
  Activity,
  Clapperboard,
  Camera,
  ChevronLeft,
  Circle,
  Cloud,
  Copy,
  Sparkles,
  FolderOpen,
  HardDriveUpload,
  Keyboard,
  LayoutGrid,
  Maximize,
  Maximize2,
  Minimize2,
  PackagePlus,
  Pause,
  Play,
  Power,
  RefreshCw,
  Send,
  ShoppingBag,
  Square,
  Usb,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AutoStopPolicy, CloudBackendMode } from '../../utils/codespaceLifecycle';
import {
  AUTO_LADDER,
  AUTO_LADDER_CAPPED,
  AUTO_START_RUNG,
  autoLadder,
  type AutoRung,
  CRISP_PANELS,
  MIN_SMOOTH_FPS,
  SHARP_PANEL,
  STREAM_ENGINE_VERSION,
  bridgeHost,
  isCrispMode,
  fetchHostStat,
  isScrcpyWebCodecsSupported,
  presetForMode,
  presetMaxSize,
  presetSettings,
  targetFpsForMode,
  preferredStreamMode,
  rememberStreamMode,
  type ScrcpyPreset,
  type ScrcpySession,
  startScrcpySession,
} from '../../utils/scrcpyStream';
import {
  QualityGovernor,
  loadAutoQuality,
  saveAutoQuality,
} from '../../utils/qualityGovernor';
import { runAdbShell } from '../../utils/webAdb';
import { SharpenOverlay } from './SharpenOverlay';
import { AppLauncher } from './AppLauncher';
import {
  type ConnectedDeviceInfo,
  DEFAULT_CLOUD_ADB_URL,
  drawFramebufferToCanvas,
  isWebUsbSupported,
  openGooglePlayStore,
  sendDeviceKey,
  sendDeviceSwipe,
  sendDeviceTap,
  sendDeviceText,
} from '../../utils/webAdb';

type StreamMode =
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
  | 'scrcpy-detail'
  | 'fb-5'
  | 'fb-12'
  | 'paused';

interface WebAdbScreenPanelProps {
  adb: Adb | null;
  deviceInfo: ConnectedDeviceInfo | null;
  connecting: boolean;
  connectStep: string;
  connectError: string | null;
  codespaceState?: string | null;
  cloudBackendMode: CloudBackendMode;
  onChangeCloudBackendMode: (mode: CloudBackendMode) => void;
  autoStopPolicy: AutoStopPolicy;
  onChangeAutoStopPolicy: (policy: AutoStopPolicy) => void;
  onStopCloud?: () => void;
  stoppingCloud?: boolean;
  wholeScreen: boolean;
  onToggleWholeScreen: () => void;
  onOpenDrawer?: () => void;
  onRequestApkInstall?: () => void;
  onConnectUsb: () => void;
  onConnectWs: (wsUrl: string) => void;
  onDisconnect: () => void;
  onFilesDropped: (files: FileList) => void;
}

export const WebAdbScreenPanel: React.FC<WebAdbScreenPanelProps> = ({
  adb,
  deviceInfo,
  connecting,
  connectStep,
  connectError,
  codespaceState,
  cloudBackendMode,
  onChangeCloudBackendMode,
  autoStopPolicy,
  onChangeAutoStopPolicy,
  onStopCloud,
  stoppingCloud,
  wholeScreen,
  onToggleWholeScreen,
  onOpenDrawer,
  onRequestApkInstall,
  onConnectUsb,
  onConnectWs,
  onDisconnect,
  onFilesDropped,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerDownRef = useRef<{
    x: number;
    y: number;
    time: number;
    cx: number;
    cy: number;
    dragging: boolean;
    pointerId: number;
  } | null>(null);
  const fbQueueRef = useRef<Array<() => Promise<void>>>([]);
  const fbBusyRef = useRef(false);
  const lastSentPointRef = useRef<{ x: number; y: number } | null>(null);
  const touchQueueRef = useRef<{ controller: NonNullable<ScrcpySession['controller']>; queue: TouchQueue } | null>(null);
  const controlQueueRef = useRef<Promise<void>>(Promise.resolve());
  const captureRequestRef = useRef<Promise<unknown> | null>(null);
  const scrcpySessionRef = useRef<ScrcpySession | null>(null);
  const wheelAccumRef = useRef<{
    dx: number;
    dy: number;
    anchorX: number;
    anchorY: number;
    timer: ReturnType<typeof setTimeout> | null;
    inFlight: boolean;
  }>({ dx: 0, dy: 0, anchorX: 360, anchorY: 760, timer: null, inFlight: false });

  const [connectMethod, setConnectMethod] = useState<'cloud' | 'usb'>('cloud');
  const [wsUrl, setWsUrl] = useState(() => {
    try {
      const saved = localStorage.getItem('droidpocket_ws_url');
      return saved && saved.trim() ? saved.trim() : DEFAULT_CLOUD_ADB_URL;
    } catch {
      return DEFAULT_CLOUD_ADB_URL;
    }
  });
  const [wakeKey, setWakeKey] = useState(() => {
    try {
      return localStorage.getItem('droidpocket_wake_key') || '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      const saved = localStorage.getItem('droidpocket_ws_url');
      if (saved && saved.trim() && !wsUrl.trim()) {
        setWsUrl(saved.trim());
      }
    } catch {
      // Ignore
    }
  }, [codespaceState, wsUrl]);

  const [streamMode, setStreamMode] = useState<StreamMode>(() =>
    isScrcpyWebCodecsSupported() ? preferredStreamMode() : 'fb-5'
  );
  const [lastActiveMode, setLastActiveMode] = useState<Exclude<StreamMode, 'paused'>>(() =>
    isScrcpyWebCodecsSupported() ? preferredStreamMode() : 'fb-5'
  );
  const [viewerHidden, setViewerHidden] = useState(() => document.hidden);
  const [presentationMode, setPresentationMode] = useState<PresentationMode>('live');
  const presentationModeRef = useRef(presentationMode);
  presentationModeRef.current = presentationMode;
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [mirrorError, setMirrorError] = useState<string | null>(null);
  const [streamNote, setStreamNote] = useState('');
  const [videoFailed, setVideoFailed] = useState(false);
  const presentedSamplesRef = useRef<PresentedSample[]>([]);
  const streamModeRef = useRef(streamMode);
  streamModeRef.current = streamMode;
  const [recoveryNonce, setRecoveryNonce] = useState(0);
  const recoveryRef = useRef(new StreamRecovery());
  const decoderFallbackRef = useRef(0);
  const lastStreamErrorRef = useRef('');
  const [emulatorProbe, setEmulatorProbe] = useState<{ device: Adb | null; known: boolean; emulator: boolean }>({ device: null, known: false, emulator: false });
  const deviceTypeKnown = emulatorProbe.device === adb && emulatorProbe.known;
  const isEmulator = deviceTypeKnown && emulatorProbe.emulator;
  const [displayTarget, setDisplayTarget] = useState(() => displayPanel(
    window.screen.width, window.screen.height, window.devicePixelRatio,
  ));
  const captureSampleRef = useRef({ frames: 0, at: performance.now() });
  type StreamStats = {
    kind: 'video' | 'capture';
    fps: number;
    rx: number;
    skipped: number;
    w: number;
    h: number;
    kbps: number;
    lagMs: number;
  };
  const [streamStats, setStreamStats] = useState<StreamStats | null>(null);
  // Rung on the Auto ladder. Changing it restarts the stream at the new preset.
  // 1:1 rungs resize the Android panel, which is safe on the emulator and
  // disruptive on a real phone, so the ladder is chosen once the device type is
  // known. Start conservative until then.
  const [ladder, setLadder] = useState<AutoRung[]>(AUTO_LADDER_CAPPED);
  const [autoRung, setAutoRung] = useState(() => {
    const saved = loadAutoQuality(bridgeHost(), AUTO_LADDER.length);
    return saved ? Math.min(saved.rung, saved.ceiling) : AUTO_START_RUNG;
  });
  const governorRef = useRef<QualityGovernor | null>(null);
  // Live copy of the latest stats: the motion test samples this faster than React
  // re-renders, and the doctor reads it at print time so its `stream:` line
  // describes the session as it is when the line is written, not as it was when
  // Doctor was pressed ~15 s earlier.
  const latestStatsRef = useRef<StreamStats | null>(null);
  // True while the doctor is driving the screen itself. Its injected swipes look
  // exactly like a user drag, and feeding them to the governor meant that
  // pressing "Doctor" could cost a rung of sharpness.
  const probingRef = useRef(false);
  // Finger moves since the last stats tick: lets the governor tell a busy screen
  // (judge fps) from an idle one (do not).
  const dragMovesRef = useRef(0);
  // Bumped after the Android panel is resized so the stream reconnects at the
  // new resolution instead of waiting for the next manual change.
  const [panelNonce, setPanelNonce] = useState(0);
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [doctorReport, setDoctorReport] = useState('');
  const [doctorBusy, setDoctorBusy] = useState(false);
  const [doctorCopied, setDoctorCopied] = useState(false);
  const [sharpenEnabled, setSharpenEnabled] = useState(() => {
    try {
      return localStorage.getItem('droidpocket_sharpen') === '1';
    } catch {
      return false;
    }
  });
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [ripple, setRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showTextBar, setShowTextBar] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [touchIndicator, setTouchIndicator] = useState<{ x: number; y: number } | null>(null);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({
    w: deviceInfo?.screenWidth || 720,
    h: deviceInfo?.screenHeight || 1520,
  });

  const webUsbOk = isWebUsbSupported();
  const isScrcpyMode = streamMode.startsWith('scrcpy-');

  // Stable identity so the sharpen overlay is not torn down and rebuilt on every
  // render. Lets it skip the full-resolution texture upload when nothing moved.
  const getDecodedFrameCount = useCallback(
    () => scrcpySessionRef.current?.framesPresented ?? 0,
    []
  );

  const enqueueControl = useCallback((fn: () => Promise<void>, propagateError = false) => {
    const result = controlQueueRef.current.then(fn);
    controlQueueRef.current = result.catch(() => {
      // Keep the control channel usable after one failed command.
    });
    return propagateError ? result : controlQueueRef.current;
  }, []);

  const getTouchQueue = useCallback(() => {
    const controller = scrcpySessionRef.current?.controller;
    if (!controller) return null;
    if (touchQueueRef.current?.controller !== controller) {
      touchQueueRef.current?.queue.dispose();
      const queue = new TouchQueue(async (sample) => {
        const canvas = canvasRef.current;
        await enqueueControl(() => {
          if (scrcpySessionRef.current?.controller !== controller) return Promise.resolve();
          return controller.injectTouch({
            action: sample.action === 'down' ? AndroidMotionEventAction.Down
              : sample.action === 'move' ? AndroidMotionEventAction.Move
              : sample.action === 'cancel' ? AndroidMotionEventAction.Cancel : AndroidMotionEventAction.Up,
            pointerId: ScrcpyPointerId.Finger,
            pointerX: sample.x, pointerY: sample.y,
            videoWidth: canvas?.width || 1, videoHeight: canvas?.height || 1,
            pressure: sample.action === 'up' || sample.action === 'cancel' ? 0 : 1,
            actionButton: 0, buttons: 0,
          });
        }, true);
      }, (error) => {
        setMirrorError(`Touch input failed: ${error instanceof Error ? error.message : String(error)}. Reconnect the stream.`);
      });
      touchQueueRef.current = { controller, queue };
    }
    return touchQueueRef.current.queue;
  }, [enqueueControl]);

  const captureFrame = useCallback(async () => {
    if (!adb || !canvasRef.current || captureRequestRef.current || fbBusyRef.current || isScrcpyMode) return;
    const canvas = canvasRef.current;
    const request = adb.framebuffer();
    captureRequestRef.current = request;
    const release = () => { if (captureRequestRef.current === request) captureRequestRef.current = null; };
    void request.then(release, release);
    try {
      const fb = await withDeadline(request, 8000, 'Screenshot request timed out; reconnect if Android remains unresponsive.');
      if (canvasRef.current !== canvas || streamModeRef.current.startsWith('scrcpy-') || streamModeRef.current === 'paused') return;
      const dims = drawFramebufferToCanvas(fb, canvas);
      const sample = captureSampleRef.current;
      sample.frames++;
      const now = performance.now();
      if (now - sample.at >= 1000) {
        const stats: StreamStats = { kind: 'capture', fps: Math.round(sample.frames * 1000 / (now - sample.at)),
          rx: 0, skipped: 0, kbps: 0, lagMs: 0, w: dims.width, h: dims.height };
        latestStatsRef.current = stats;
        setStreamStats(stats);
        captureSampleRef.current = { frames: 0, at: now };
      }
      setFrameSize((prev) => prev.w === dims.width && prev.h === dims.height ? prev : { w: dims.width, h: dims.height });
      setMirrorError(null);
    } catch (err) {
      if (canvasRef.current !== canvas) return;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('forbidden') || msg.toLowerCase().includes('secure')) {
        setMirrorError('Protected screen (FLAG_SECURE).');
      } else {
        setMirrorError(msg);
      }
    }
  }, [adb, isScrcpyMode]);

  // 1:1 rungs need Android to render at the streamed size, which is safe on an
  // emulator and disruptive on a real phone. Detect once per device.
  useEffect(() => {
    if (!adb) return;
    let cancelled = false;
    setEmulatorProbe({ device: adb, known: false, emulator: false });
    void withDeadline(runAdbShell(adb, 'getprop ro.kernel.qemu'), 5000, 'Device type probe timed out.')
      .then((value) => {
        if (!cancelled) {
          setEmulatorProbe({ device: adb, known: true, emulator: value.trim() === '1' });
          setLadder(autoLadder(value.trim() === '1'));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEmulatorProbe({ device: adb, known: true, emulator: false });
          setLadder(AUTO_LADDER_CAPPED);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [adb]);

  useEffect(() => {
    presentedSamplesRef.current = [];
    latestStatsRef.current = null;
    setStreamStats(null);
    scrcpySessionRef.current?.setPresentationMode?.(presentationMode);
  }, [presentationMode]);

  // This lease spans decoder retries/audio changes, but ends on leaving the
  // experiment, pausing, changing device or unmounting. All display mutations
  // share its queue so a late startup command cannot overwrite restoration.
  const nativeDisplayMode = streamMode === 'scrcpy-native720' || streamMode === 'scrcpy-detail' ? streamMode : null;
  useEffect(() => {
    if (!adb || !nativeDisplayMode) return;
    const display = nativeDisplayFor(adb, (command) => runAdbShell(adb, command));
    return () => {
      void withDeadline(display.release(), 15000, 'Display restore timed out; keep the bridge connected and retry.')
        .catch((error) => setMirrorError(`Native test: ${error instanceof Error ? error.message : String(error)}`));
    };
  }, [adb, nativeDisplayMode]);

  useEffect(() => { captureRequestRef.current = null; }, [adb]);
  useEffect(() => {
    recoveryRef.current = new StreamRecovery();
    decoderFallbackRef.current = 0;
  }, [adb, streamMode]);

  useEffect(() => {
    latestStatsRef.current = null;
    presentedSamplesRef.current = [];
    setStreamStats(null);
    captureSampleRef.current = { frames: 0, at: performance.now() };
    if (!adb || streamMode === 'paused') return;
    if (viewerHidden) {
      setStreamNote('Viewer hidden: streaming stopped to save runner CPU. Your selected quality resumes when this tab is visible.');
      return;
    }

    if (isScrcpyMode) {
      setVideoFailed(false);
      const canvas = canvasRef.current;
      if (!canvas) return;
      let cancelled = false;
      const startup = new AbortController();
      let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
      let recovering = false;
      const decodeHealth = new DecodeHealth(performance.now());
      const basePreset: ScrcpyPreset = presetForMode(streamMode, autoRung, ladder);
      const attempts: Array<{
        preset: ScrcpyPreset;
        audio: boolean;
        lowLatencyCodecOpts: boolean;
        label: string;
        decoder: HardwareAcceleration;
      }> = [
        {
          preset: basePreset,
          audio: audioEnabled,
          lowLatencyCodecOpts: true,
          label: 'low-latency',
          decoder: 'prefer-hardware',
        },
        {
          preset: basePreset,
          audio: false,
          lowLatencyCodecOpts: false,
          label: 'standard H.264',
          decoder: 'no-preference',
        },
        {
          preset: streamMode === 'scrcpy-auto' ? 'safe' : basePreset,
          audio: false,
          lowLatencyCodecOpts: false,
          label: streamMode === 'scrcpy-auto'
            ? 'compatibility · max 960px · software decoder'
            : 'software decoder · selected quality retained',
          decoder: 'prefer-software',
        },
      ];

      const shortError = (err: unknown) =>
        (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').slice(0, 260);

      const stopVideo = (reason: string) => {
        if (cancelled) return;
        lastStreamErrorRef.current = reason;
        setVideoFailed(true);
        setStreamNote(`Live video unavailable (${reason || 'unknown error'}). Retry video, or explicitly choose screenshots. Screenshot swipes only run after release.`);
      };

      const recoverVideo = (reason: string) => {
        if (cancelled || recovering) return;
        recovering = true;
        touchQueueRef.current?.queue.dispose();
        touchQueueRef.current = null;
        pointerDownRef.current = null;
        setTouchIndicator(null);
        lastStreamErrorRef.current = reason;
        const delay = recoveryRef.current.nextDelay();
        decoderFallbackRef.current = Math.min(2, decoderFallbackRef.current + 1);
        const active = scrcpySessionRef.current;
        scrcpySessionRef.current = null;
        if (active) void streamWorkFor(adb).enqueue(() => active.dispose()).catch(() => undefined);
        latestStatsRef.current = null;
        setStreamStats(null);
        if (delay === null) { stopVideo(reason); return; }
        setStreamNote(`Video interrupted (${reason}). Reconnecting in ${delay / 1000}s…`);
        recoveryTimer = setTimeout(() => {
          if (!cancelled) setRecoveryNonce((value) => value + 1);
        }, delay);
      };

      const onContextLost = (event: Event) => {
        event.preventDefault();
        recoverVideo('Browser display context was lost');
      };
      canvas.addEventListener('contextlost', onContextLost);

      const work = streamWorkFor(adb);
      const run = async () => {
        if (cancelled) return;
        // A 1:1 rung only looks 1:1 if Android renders at the streamed size, so
        // set the panel before the session starts. Two plain commands, because
        // this transport cannot be trusted with shell metacharacters.
        const wantedPanel = streamMode === 'scrcpy-detail' ? DETAIL_PANEL
          : streamMode === 'scrcpy-native720' ? NATIVE_720_PANEL
          : streamMode === 'scrcpy-auto' ? ladder[autoRung]?.panel
          : isEmulator && streamMode === 'scrcpy-1080p' ? displayPanel(0, 0, 1, true)
          : isEmulator && streamMode === 'scrcpy-display' ? displayTarget
          : isEmulator && isCrispMode(streamMode) ? CRISP_PANELS[streamMode]
          : isEmulator ? SHARP_PANEL
          : undefined;
        // Native test is strict: do not claim success if Android rejects the
        // panel, and never touch physical phones. Other modes keep best effort.
        const native = streamMode === 'scrcpy-native720' || streamMode === 'scrcpy-detail';
        if (native && !deviceTypeKnown) {
          setStreamNote('Checking emulator device type…');
          return;
        }
        if (native && !isEmulator) {
          stopVideo('Native detail modes require a confirmed emulator.');
          return;
        }
        const display = nativeDisplayFor(adb, (command) => runAdbShell(adb, command));
        try {
          await withDeadline(display.configure(native, wantedPanel, () => cancelled), 15000,
            'Display configuration timed out; queued restoration waits for pending shell commands.', startup.signal);
        } catch (error) {
          if (cancelled) return;
          if (native || display.needsRestore) {
            stopVideo(shortError(error));
            void display.release()
              .catch((restoreError) => setMirrorError(`Display restore failed: ${shortError(restoreError)}`));
            return;
          }
          // Best effort for existing modes; display queue still serializes late
          // commands and will not let them race a future native-test snapshot.
        }
        // Every decoder attempt gets a newly mounted canvas. A failed renderer
        // must never leave a context or late draw attached to the next attempt.
        const i = decoderFallbackRef.current;
        if (cancelled) return;
        const attempt = attempts[i];
        setStreamNote(i === 0 ? 'Starting stream…'
          : `Retrying stream (${attempt.label})… Previous attempt: ${lastStreamErrorRef.current}`);
        try {
          const session = await startScrcpySession({
            signal: startup.signal,
            decoderAcceleration: attempt.decoder,
            adb,
            canvas,
            preset: attempt.preset,
            audio: attempt.audio,
            presentationMode: presentationModeRef.current,
            lowLatencyCodecOpts: attempt.lowLatencyCodecOpts,
            onResize: (w, h) => {
              if (!cancelled) setFrameSize((prev) => prev.w === w && prev.h === h ? prev : { w, h });
            },
            onError: (err) => recoverVideo(shortError(err)),
            onStats: (stats) => {
              if (!cancelled) {
                if (recovering) return;
                if (stats.pipeline?.presentation && stats.pipeline.presentation !== presentationModeRef.current) return;
                const now = performance.now();
                recoveryRef.current.frame(now, !document.hidden && stats.fps > 0);
                if (scrcpySessionRef.current && decodeHealth.sample(now, stats.fps, stats.rx, !document.hidden)) {
                  recoverVideo('Video packets arrived but the browser stopped drawing frames');
                  return;
                }
                const next: StreamStats = {
                  kind: 'video',
                  fps: stats.fps,
                  rx: stats.rx,
                  skipped: stats.skipped,
                  w: stats.width,
                  h: stats.height,
                  kbps: stats.kbps,
                  lagMs: stats.lagMs,
                };
                presentedSamplesRef.current = [...presentedSamplesRef.current.slice(-14), { ...next, at: now, pipeline: stats.pipeline }];
                latestStatsRef.current = next;
                setStreamStats(next);
              }
            },
          });
          if (cancelled || recovering) {
            await session.dispose();
            return;
          }
          session.setPresentationMode?.(presentationModeRef.current);
          scrcpySessionRef.current = session;
          lastStreamErrorRef.current = '';
          // Warm-up starts at the first drawn frame, not before a potentially
          // long server upload/codec startup. Recovery gets a new warm-up too.
          governorRef.current?.restart(autoRung, performance.now());
          decoderFallbackRef.current = i;
          setMirrorError(null);
          setStreamNote(basePreset === 'detail'
            ? `Detail · native 536×1168 · 20 FPS requested · 6 Mbps · no downscale. Pause before closing/reloading to restore previous display. Use one viewer; live performance depends on runner load.${i > 0 ? ` Decoder: ${attempt.label}.` : ''}`
            : basePreset === 'native720'
            ? `Native 720×1560 test · 300 dpi · 25 FPS requested · no stream downscale. Pause before closing the tab to restore the previous panel. See FPS badge for dimensions/lag.${i > 0 ? ` Decoder: ${attempt.label}.` : ''}`
            : i === 0
              ? (basePreset === 'fhd' ? 'Display/FHD mode: up to 1920px. Software-rendered cloud frame rate is not guaranteed.' : '')
              : `Running in ${attempt.label} mode.`);
          return;
        } catch (err) {
          if (cancelled || recovering) return;
          const error = shortError(err);
          lastStreamErrorRef.current = error;
          if (i < attempts.length - 1) {
            decoderFallbackRef.current = i + 1;
            setStreamNote(`Retrying video with ${attempts[i + 1].label} (${error})…`);
            recoveryTimer = setTimeout(() => {
              if (!cancelled) setRecoveryNonce((value) => value + 1);
            }, 250);
          } else stopVideo(error);
        }
      };
      void work.enqueue(run).catch((error) => stopVideo(shortError(error)));

      return () => {
        cancelled = true;
        canvas.removeEventListener('contextlost', onContextLost);
        if (recoveryTimer) clearTimeout(recoveryTimer);
        startup.abort();
        touchQueueRef.current?.queue.dispose();
        touchQueueRef.current = null;
        pointerDownRef.current = null;
        setTouchIndicator(null);
        latestStatsRef.current = null;
        setStreamStats(null);
        const active = scrcpySessionRef.current;
        scrcpySessionRef.current = null;
        if (active) void streamWorkFor(adb).enqueue(() => active.dispose()).catch(() => undefined);
      };
    }

    const fbFps = streamMode === 'fb-12' ? 12 : 5;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const loop = async () => {
      if (cancelled) return;
      const startedAt = performance.now();
      await captureFrame();
      if (cancelled) return;
      const targetInterval = Math.round(1000 / fbFps);
      const elapsed = performance.now() - startedAt;
      const waitMs = Math.max(45, targetInterval - elapsed);
      timer = setTimeout(() => {
        void loop();
      }, waitMs);
    };

    void loop();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };

  }, [adb, audioEnabled, streamMode, captureFrame, panelNonce, autoRung, ladder, recoveryNonce, isEmulator, deviceTypeKnown, displayTarget, viewerHidden]);

  useEffect(() => {
    const onVisibility = () => {
      setViewerHidden(document.hidden);
      // A 2D canvas may be reused, but a fresh mount also isolates any late
      // renderer callback from the suspended session.
      if (!document.hidden) {
        setRecoveryNonce((value) => value + 1);
        governorRef.current?.restart(autoRung, performance.now());
        dragMovesRef.current = 0;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [autoRung]);

  // Only Auto may change quality. Manual modes remain pinned, including during
  // congestion; silently switching them to Auto breaks the user's selection.
  useEffect(() => {
    if (streamMode !== 'scrcpy-auto') {
      governorRef.current = null;
      return;
    }
    const top = ladder.length - 1;
    const saved = loadAutoQuality(bridgeHost(), ladder.length);
    const gov = new QualityGovernor({
      rungs: ladder.length,
      targetFps: MIN_SMOOTH_FPS,
      ceiling: Math.max(autoRung, Math.min(saved?.ceiling ?? top, top)),
    }, autoRung, performance.now());
    governorRef.current = gov;
    dragMovesRef.current = 0;
    return () => { governorRef.current = null; };
  }, [streamMode, autoRung, panelNonce, ladder, recoveryNonce]);

  useEffect(() => {
    const gov = governorRef.current;
    if (!gov || !streamStats || streamStats.kind !== 'video' || streamMode !== 'scrcpy-auto' || !scrcpySessionRef.current || document.hidden) return;
    const moves = dragMovesRef.current;
    dragMovesRef.current = 0;
    // A probe is not evidence about the user's experience (see probingRef).
    if (probingRef.current) return;
    const decision = gov.sample({
      fps: streamStats.fps,
      rx: streamStats.rx,
      skipped: streamStats.skipped,
      lagMs: streamStats.lagMs,
      // Only a drag: it forces the app to redraw, so the rate we see is the
      // pipeline's. Video is excluded — a 25 fps stream reports 25 fps whether
      // the pipeline can do 25 or 60, and treating that as evidence is what used
      // to walk quality down to Eco during a perfectly healthy video.
      dragging: moves >= 6,
      nowMs: performance.now(),
    });
    if (decision.action === 'hold') return;
    const label = ladder[gov.rung].label;
    setStreamNote(
      decision.action === 'down'
        ? `Auto lowered quality to ${label}: ${decision.reason}.`
        : `Auto raised quality to ${label}: ${decision.reason}.`
    );
    saveAutoQuality(bridgeHost(), { rung: gov.rung, ceiling: gov.ceiling });
    setAutoRung(gov.rung);
  }, [streamStats, isScrcpyMode, streamMode, ladder]);

  /**
   * Frames per second the Android compositor actually presents.
   *
   * `dumpsys SurfaceFlinger --latency` reports the last ~128 present timestamps
   * for one layer; the interesting column is the middle one (actual present).
   * Compares against decoded fps to say which half of the pipeline is the
   * bottleneck. Returns a sentence, never throws — this is a probe.
   */
  const measureCompositorFps = useCallback(async (): Promise<string> => {
    if (!adb) return 'unavailable (no device)';
    const sh = async (cmd: string, timeoutMs = 8000) => {
      try {
        return await Promise.race([
          runAdbShell(adb, cmd),
          new Promise<string>((resolve) => setTimeout(() => resolve(''), timeoutMs)),
        ]);
      } catch {
        return '';
      }
    };

    const parse = (raw: string): number => {
      // First line is the refresh period; the rest are triples of nanosecond
      // timestamps, padded with zeros when unused.
      const rows = raw
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.trim().split(/\s+/).map(Number))
        .filter((cols) => cols.length >= 3 && cols[1] > 0);
      if (rows.length < 5) return 0;
      const present = rows.map((cols) => cols[1]).sort((a, b) => a - b);
      const uniq: number[] = [];
      for (const t of present) if (!uniq.length || t > uniq[uniq.length - 1]) uniq.push(t);
      if (uniq.length < 5) return 0;
      const spanSec = (uniq[uniq.length - 1] - uniq[0]) / 1e9;
      if (spanSec <= 0) return 0;
      return Math.round((uniq.length - 1) / spanSec);
    };

    let fps = parse(await sh('dumpsys SurfaceFlinger --latency'));
    if (!fps) {
      // Newer builds need an explicit layer. Prefer the app layer the user is
      // actually looking at; the display layer over-reports (it just re-blits).
      const list = await sh('dumpsys SurfaceFlinger --list');
      const candidates = list
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.includes("'") && !l.includes('"'))
        .filter((l) => /SurfaceView|Application|Scrcpy|com\.android\.(?!systemui)/i.test(l));
      for (const layer of candidates.slice(0, 3)) {
        // Double quotes, never single: this transport wraps the whole command in
        // single quotes, so an embedded ' ends the wrapper and the device shell
        // receives a truncated command. That is why every quoting attempt so far
        // came back empty, and why commands without quotes always worked.
        fps = parse(await sh(`dumpsys SurfaceFlinger --latency "${layer}"`));
        if (fps) break;
      }
    }
    if (!fps) {
      return 'unavailable on this build (SurfaceFlinger --latency reports no frame timestamps); see motion: below';
    }

    const decoded = streamStats?.fps ?? 0;
    const verdict =
      decoded > 0 && fps >= decoded + 5
        ? ' -> the compositor is producing more frames than we deliver: the in-guest encoder is the bottleneck'
        : decoded > 0 && decoded >= fps - 2
          ? ' -> the compositor is the ceiling; a faster encoder would not help'
          : '';
    return `${fps} fps${verdict}`;
  }, [adb, streamStats?.fps]);

  /**
   * Guest CPU attribution, sampled over a few seconds.
   *
   * This is the number that decides "move the encoder to the host". If
   * media.swcodec (Codec2's software H.264) is burning multiple vCPUs while the
   * picture is 7 fps, the encoder is the wall and x264 on the runner host would
   * genuinely help. If it is surfaceflinger (SwiftShader rasterisation instead),
   * a faster encoder changes nothing and the fix is a smaller panel.
   *
   * /proc/stat and /proc/<pid>/stat are used directly because `dumpsys
   * media.codec` does not exist on Android 16 and `top -o` is not portable.
   */
  const measureGuestCpu = useCallback(async (): Promise<string> => {
    if (!adb) return 'unavailable (no device)';
    const sh = async (cmd: string, timeoutMs = 6000) => {
      try {
        return await Promise.race([
          runAdbShell(adb, cmd),
          new Promise<string>((resolve) => setTimeout(() => resolve(''), timeoutMs)),
        ]);
      } catch {
        return '';
      }
    };

    // Plain commands only — no pipes, no $(...), no quotes. `runAdbShell` may go
    // through the no-shell subprocess protocol, where a command string is split
    // on whitespace and never sees a shell, so anything clever silently returns
    // the literal text. All arithmetic happens here instead.
    const jiffies = (stat: string): number => {
      const close = stat.lastIndexOf(')');
      if (close < 0) return 0;
      const f = stat.slice(close + 1).trim().split(/\s+/).map(Number);
      // After "pid (comm)" the next field is state, so utime/stime are 11/12.
      return (f[11] || 0) + (f[12] || 0);
    };

    const snapshot = async () => {
      const stat = await sh('cat /proc/stat');
      const cpuLine = stat.split(/\r?\n/).find((l) => l.startsWith('cpu ')) || '';
      const fields = cpuLine.trim().split(/\s+/).slice(1).map(Number);
      const total = fields.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
      const idle = (fields[3] || 0) + (fields[4] || 0);
      const procs: Record<string, number> = {};
      for (const name of ['media.swcodec', 'surfaceflinger', 'system_server']) {
        const pid = (await sh(`pidof ${name}`)).trim().split(/\s+/)[0];
        if (!/^\d+$/.test(pid)) continue;
        procs[name] = jiffies(await sh(`cat /proc/${pid}/stat`));
      }
      return { total, idle, procs, raw: cpuLine.slice(0, 80) };
    };

    const a = await snapshot();
    if (!a.total) return `unavailable (no /proc/stat: ${a.raw || 'empty'})`;
    const startedAt = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const b = await snapshot();
    const secs = (performance.now() - startedAt) / 1000;
    const dTotal = b.total - a.total;
    if (dTotal <= 0 || secs <= 0) return 'unavailable (no CPU jiffies elapsed)';

    // USER_HZ is 100 on Android, and /proc/stat's total already sums every CPU.
    const cpus = Math.max(1, Math.round(dTotal / secs / 100));
    const busyPct = Math.round((100 * (dTotal - (b.idle - a.idle))) / dTotal);
    const parts: string[] = [];
    for (const name of ['media.swcodec', 'surfaceflinger', 'system_server']) {
      const d = (b.procs[name] ?? 0) - (a.procs[name] ?? 0);
      if (d > 0) parts.push(`${name} ${(d / secs / 100).toFixed(1)} vCPU`);
    }
    const head = `busy ${busyPct}% of ${cpus} vCPU`;
    if (!parts.length) {
      return `${head} · neither codec nor compositor sampled (guest may be idle)`;
    }
    return `${head} · ${parts.join(' · ')} · process CPU samples do not establish the graphics/encoder bottleneck`;
  }, [adb]);

  /**
   * The pipeline's real ceiling, measured instead of inferred.
   *
   * The fps chip counts decoded frames, which for video is the *video's* frame
   * rate — a 25 fps sports feed reports 25 fps whether the pipeline could do 25
   * or 60. Swiping forces the app to redraw every frame, so the rate during a
   * drag is the pipeline's own limit. This drives the screen for a few seconds
   * and reports the peak, which is the number that decides whether a preset is
   * "too slow" or the content simply is not moving faster.
   */
  const measureMotionFps = useCallback(async (): Promise<string> => {
    if (!adb) return 'unavailable (no device)';
    if (!isScrcpyMode) return 'unavailable (not a video stream)';
    const w = frameSize?.w || 360;
    const h = frameSize?.h || 800;
    const x = Math.round(Math.min(w, h) / 2);
    const short = Math.max(w, h);
    const samples: number[] = [];
    const startedAt = performance.now();
    let upward = true;
    probingRef.current = true;
    try {
      while (performance.now() - startedAt < 4500) {
        const y1 = upward ? Math.round(short * 0.75) : Math.round(short * 0.25);
        const y2 = upward ? Math.round(short * 0.25) : Math.round(short * 0.75);
        await sendDeviceSwipe(adb, x, y1, x, y2, 140);
        upward = !upward;
        const fps = latestStatsRef.current?.fps ?? 0;
        if (fps > 0) samples.push(fps);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    } catch {
      // Swipes are best effort; whatever we sampled still counts.
    } finally {
      probingRef.current = false;
      // The probe generated drags the governor was told to ignore; hand it a
      // clean slate so those moves cannot leak into the next real sample.
      dragMovesRef.current = 0;
      governorRef.current?.restart(governorRef.current.rung, performance.now());
    }
    if (!samples.length) return 'unavailable (no fps samples during the motion test)';
    const peak = Math.max(...samples);
    const sorted = [...samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const limit =
      peak >= 40
        ? ' -> the pipeline can reach this; slower readings are the content, not the machine'
        : ' -> observed during this probe; not a proven performance ceiling';
    return `peak ${peak} fps / median ${median} fps while swiping${limit}`;
  }, [adb, isScrcpyMode, frameSize?.h, frameSize?.w]);

  /**
   * Facts, not guesses. The 7 fps vs 27 fps cliff between 0.29 MP and 0.65 MP
   * frames is either an unaccelerated guest (CPU emulated in software) or a
   * healthy guest hitting the software encoder's ceiling. A guest CPU
   * throughput number separates the two in one reading.
   */
  const runGameGraphicsDoctor = useCallback(async () => {
    if (!adb || doctorBusy) return;
    setDoctorBusy(true);
    setDoctorCopied(false);
    setDoctorReport('Collecting eFootball graphics diagnostics. Keep the game error dialog open…');
    try {
      setDoctorReport(await collectGameGraphicsDiagnostics((command) => runAdbShell(adb, command)));
    } catch (error) {
      setDoctorReport(`Game diagnostics failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setDoctorBusy(false);
    }
  }, [adb, doctorBusy]);

  const runPlaybackDoctor = useCallback(async () => {
    if (!adb || doctorBusy) return;
    setDoctorBusy(true);
    setDoctorReport('Reading playback/network settings and scoped errors. No app restart or data reset…');
    try {
      setDoctorReport(await collectPlaybackDiagnostics((command) => runAdbShell(adb, command)));
    } catch (error) {
      setDoctorReport(`Playback diagnostics failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally { setDoctorBusy(false); }
  }, [adb, doctorBusy]);

  const runQuickDoctor = useCallback(async () => {
    if (!adb || doctorBusy) return;
    setDoctorBusy(true);
    setDoctorReport('Reading stream samples and display configuration (no motion/CPU test)…');
    const mode = streamModeRef.current;
    const preset = presetForMode(mode, autoRung, ladder);
    const cfg = presetSettings(preset);
    try {
      setDoctorReport(await collectQuickStreamDiagnostics(
        (command) => runAdbShell(adb, command),
        [
          `stream-engine: ${STREAM_ENGINE_VERSION} · sharpening ${sharpenEnabled ? 'on' : 'off'} · audio ${audioEnabled ? 'on' : 'off'}`,
          `stream: ${mode} · presentation ${presentationModeRef.current} · ${viewerHidden ? 'viewer hidden / suspended' : 'viewer visible'} · ${scrcpySessionRef.current ? 'session active' : 'no active video session'}`,
          ...(mode.startsWith('scrcpy-') ? [`requested: ${cfg.maxFps} fps · ${cfg.videoBitRate / 1000000} Mbps · maxSize=${cfg.maxSize} · encoder-error downsizing ${cfg.downsizeOnError ? 'allowed' : 'disabled'}`] : []),
          ...(lastStreamErrorRef.current ? [`last-video-error: ${lastStreamErrorRef.current}`] : []),
          'scope: this viewer only; other browsers/origins may still have their own encoder',
        ], [...presentedSamplesRef.current], performance.now(),
      ));
    } catch (error) {
      setDoctorReport(`Stream report failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally { setDoctorBusy(false); }
  }, [adb, doctorBusy, autoRung, ladder, sharpenEnabled, audioEnabled, viewerHidden]);

  const runDoctor = useCallback(async () => {
    if (!adb || doctorBusy) return;
    setDoctorBusy(true);
    setDoctorReport('Collecting...');
    const probe = async (label: string, command: string, timeoutMs = 8000) => {
      try {
        const out = await Promise.race([
          runAdbShell(adb, command),
          new Promise<string>((resolve) => setTimeout(() => resolve('<timed out>'), timeoutMs)),
        ]);
        return `${label}: ${out.trim().replace(/\s*\n\s*/g, ' | ') || '(empty)'}`;
      } catch (err) {
        return `${label}: <${err instanceof Error ? err.message : String(err)}>`;
      }
    };
    const lines: string[] = [`stream-engine: ${STREAM_ENGINE_VERSION} · direct VideoFrame canvas · sharpening ${sharpenEnabled ? 'on' : 'off'}`];
    lines.push(await probe('android', 'getprop ro.build.version.release; getprop ro.product.cpu.abi; getprop ro.kernel.qemu'));
    // Device identity for compatibility troubleshooting. These properties alone
    // cannot identify why Play Store excludes a particular app; graphics support,
    // native translation, certification, and publisher rules can also matter.
    lines.push(
      await probe(
        'device',
        'getprop ro.product.model; getprop ro.product.device; getprop ro.product.cpu.abilist; getprop ro.build.fingerprint; getprop ro.build.version.sdk'
      )
    );
    lines.push(await probe('egl', 'getprop ro.hardware.egl; getprop ro.kernel.qemu.gles'));
    // Android's advertised maximum is useful for game filtering, but is not
    // proof that a real ES 3.1 EGL context or all game-required features work.
    lines.push(await probe('gles-advertised', 'getprop ro.opengles.version'));
    lines.push(await probe('gles-context', 'dumpsys SurfaceFlinger | sed -n "/GLES: /p"'));

    // `sed -n '1,20p'` rather than `grep -m`: grep exits early on a `-m` match,
    // which makes dumpsys report "Failed to write ... Broken pipe" onto stderr
    // and pollute the report.
    lines.push(
      await probe(
        'compositor',
        "dumpsys SurfaceFlinger | sed -n '/GLES/,+2p' | sed -n '1,12p'"
      )
    );
    // The decisive number for "should we encode on the host instead?". Two
    // different things bound the picture, and they need opposite fixes:
    //   - the compositor stops producing frames  -> SwiftShader rasterisation is
    //     the ceiling; a faster encoder would change nothing,
    //   - the compositor keeps up but we decode fewer -> the in-guest software
    //     encoder is the ceiling; moving H.264 to the runner host would help.
    const produced = await measureCompositorFps();
    lines.push(`produced: ${produced}`);
    lines.push(`motion: ${await measureMotionFps()}`);
    const asked = presetMaxSize(presetForMode(streamMode, autoRung, ladder));
    if (asked > 0 && (streamStats?.w ?? 0) > 0) {
      const delivered = Math.max(streamStats?.w ?? 0, streamStats?.h ?? 0);
      if (delivered > asked + 8) {
        lines.push(
          `note: asked the encoder for max ${asked}px but it is delivering ${delivered}px — max_size is not being honoured after a rotation`
        );
      }
    }
    lines.push(`cpu: ${await measureGuestCpu()}`);
    const hostStat = await fetchHostStat();
    lines.push(
      hostStat
        ? `host: busy ${hostStat.busyPct}% of ${hostStat.cpus} vCPU · ${
            hostStat.procs.map((p) => `${p.name} ${p.vcpu} vCPU`).join(' · ') ||
            'no emulator sample'
          } · load ${hostStat.load.join(' ')}`
        : 'host: unavailable (bridge did not answer /hoststat — it predates the endpoint; restart the runner)'
    );
    if (streamMode === 'scrcpy-crisp-l') {
      lines.push(
        'note: Crisp L (540x1200, 0.65 MP) was once measured at 7-8 fps, but that cliff did not reproduce — 0.74 MP later held 26 fps. Treat a slow reading here as suspect and re-run the doctor.'
      );
    }
    lines.push(await probe('webview', 'dumpsys package com.google.android.webview | grep -m 1 versionName'));
    lines.push(await probe('chrome', 'dumpsys package com.android.chrome | grep -m 1 versionName'));
    lines.push(await probe('android-id', 'settings get secure android_id'));
    // Guest CPU throughput: ~1 GB/s+ means the guest really is virtualised,
    // low hundreds of MB/s means it is being emulated in software.
    lines.push(
      await probe(
        'guest-cpu',
        'dd if=/dev/zero of=/dev/null bs=1M count=400 2>&1 | tail -n 1',
        20000
      )
    );
    // `dumpsys media.codec` does not exist on Android 16; the codec process does.
    lines.push(await probe('codec-process', 'pidof media.swcodec'));
    lines.push(
      await probe('display', 'dumpsys display | grep refreshRate | sed -n 1,3p')
    );
    const host = bridgeHost();
    lines.push(
      `bridge: ${host || '(unknown)'} · ${/^(127\.0\.0\.1|localhost)/.test(host) ? 'LOCAL PC (has a GPU)' : 'REMOTE runner (software GPU)'}`
    );
    lines.push(
      `browser: ${navigator.userAgent.slice(0, 120)}`
    );
    // Panel is probed here, immediately before the stream stats are read, not
    // at the top of the report: the report takes ~15 s of probing, and a panel
    // probed at the start could be the previous mode's panel (the session that
    // applies the new one starts after the probe). Sampling them back-to-back
    // keeps the two lines describing the same session.
    lines.push(await probe('panel', 'wm size; wm density'));
    // Read the live stats, not the `streamStats` closure: that state was captured
    // when Doctor was pressed, and the report takes ~15 s to build. Printing the
    // press-time snapshot next to a motion test measured 15 s later produced
    // contradictions (a stale 14 fps beside a live 25 fps) that looked like a
    // pipeline fault when the stream had simply recovered in the meantime.
    const liveMode = streamModeRef.current;
    const expectedKind = liveMode.startsWith('scrcpy-') ? 'video' : 'capture';
    const liveStats = latestStatsRef.current?.kind === expectedKind ? latestStatsRef.current : null;
    if (lastStreamErrorRef.current) lines.push(`last-video-error: ${lastStreamErrorRef.current}`);
    if (liveMode === 'scrcpy-detail') {
      lines.push('display-target: 536x1168 @ 240 dpi · native Detail · maxSize=0 · 20 fps / 6 Mbps requested');
    }
    if (liveMode === 'scrcpy-native720') {
      lines.push('display-target: 720x1560 @ 300 dpi · native test · maxSize=0 · 25 fps requested · verify decoded dimensions below (rotation/alignment may differ)');
    }
    if (liveMode === 'scrcpy-display' || liveMode === 'scrcpy-1080p') {
      lines.push(`display-target: ${liveMode === 'scrcpy-1080p' ? '1080x1920' : displayTarget.size} · local browser decoding/display; remote Android rendering`);
    }
    lines.push(
      `stream: ${liveMode}${liveMode === 'scrcpy-auto' ? ` (rung ${autoRung}: ${ladder[autoRung].label})` : ''} · ${
        liveStats
          ? liveStats.kind === 'capture'
            ? `${liveStats.fps} captured fps / ${liveStats.w}x${liveStats.h} · screenshot fallback (not live video)`
            : `${liveStats.fps} fps / ${liveStats.rx} pkt / ${liveStats.kbps} kbps / ${liveStats.w}x${liveStats.h} / ${liveStats.rx > 0 ? 'arrival drift' : 'last arrival drift (no new packets; may be stale)'} ${Math.round(liveStats.lagMs)} ms / skipped ${liveStats.skipped}`
          : 'no session'
      }`
    );
    setDoctorReport(lines.join('\n'));
    setDoctorBusy(false);
  }, [adb, doctorBusy, streamMode, streamStats, autoRung, ladder, measureCompositorFps, measureGuestCpu, measureMotionFps, displayTarget, sharpenEnabled]);

  const getVideoDimensions = useCallback(() => {
    const canvas = canvasRef.current;
    const w = Math.max(1, (canvas && canvas.width > 0 ? canvas.width : frameSize.w) || 720);
    const h = Math.max(1, (canvas && canvas.height > 0 ? canvas.height : frameSize.h) || 1520);
    return { w, h };
  }, [frameSize.h, frameSize.w]);

  const toDeviceCoords = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };

      const { w, h } = getVideoDimensions();
      const canvasAspect = w / h;
      const rectAspect = rect.width / rect.height;
      let drawW = rect.width;
      let drawH = rect.height;
      let offsetX = 0;
      let offsetY = 0;

      if (rectAspect > canvasAspect) {
        drawH = rect.height;
        drawW = drawH * canvasAspect;
        offsetX = (rect.width - drawW) / 2;
      } else {
        drawW = rect.width;
        drawH = drawW / canvasAspect;
        offsetY = (rect.height - drawH) / 2;
      }

      const rx = (clientX - rect.left - offsetX) / Math.max(1, drawW);
      const ry = (clientY - rect.top - offsetY) / Math.max(1, drawH);
      return {
        x: Math.max(0, Math.min(w - 1, rx * w)),
        y: Math.max(0, Math.min(h - 1, ry * h)),
      };
    },
    [getVideoDimensions]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!adb || !canvas) return;

    const flushWheel = async () => {
      const state = wheelAccumRef.current;
      if (state.inFlight || (Math.abs(state.dx) < 2 && Math.abs(state.dy) < 2)) return;

      const rawDx = state.dx;
      const rawDy = state.dy;
      state.dx = 0;
      state.dy = 0;
      state.inFlight = true;

      try {
        const { w, h } = getVideoDimensions();
        const scale = 2.6;
        const maxY = Math.max(220, h * 0.45);
        const maxX = Math.max(160, w * 0.45);
        const shiftY = Math.max(-maxY, Math.min(maxY, -rawDy * scale));
        const shiftX = Math.max(-maxX, Math.min(maxX, -rawDx * scale));

        const safeMarginX = Math.min(80, w * 0.12);
        const safeMarginY = Math.min(140, h * 0.15);
        const startX = Math.max(safeMarginX, Math.min(w - safeMarginX, state.anchorX));
        const startY = Math.max(safeMarginY, Math.min(h - safeMarginY, state.anchorY));
        const endX = Math.max(20, Math.min(w - 20, startX + shiftX));
        const endY = Math.max(60, Math.min(h - 60, startY + shiftY));

        await sendDeviceSwipe(adb, startX, startY, endX, endY, 170);
        setTimeout(() => void captureFrame(), 90);
      } finally {
        state.inFlight = false;
        if (Math.abs(state.dx) >= 2 || Math.abs(state.dy) >= 2) {
          void flushWheel();
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      scrcpySessionRef.current?.interact?.(false);
      const pt = toDeviceCoords(e.clientX, e.clientY);
      const mult = e.deltaMode === 1 ? 36 : e.deltaMode === 2 ? 320 : 1;
      const normDx = e.deltaX * mult;
      const normDy = e.deltaY * mult;

      const controller = scrcpySessionRef.current?.controller;
      if (controller) {
        const { w, h } = getVideoDimensions();
        const scrollX = Math.max(-16, Math.min(16, -normDx / 45));
        const scrollY = Math.max(-16, Math.min(16, -normDy / 45));
        void enqueueControl(() =>
          controller.injectScroll({
            pointerX: Math.round(pt.x),
            pointerY: Math.round(pt.y),
            videoWidth: w,
            videoHeight: h,
            scrollX,
            scrollY,
            buttons: 0,
          })
        );
        return;
      }

      const state = wheelAccumRef.current;
      state.dx += normDx;
      state.dy += normDy;
      state.anchorX = pt.x;
      state.anchorY = pt.y;

      if (state.timer) clearTimeout(state.timer);
      state.timer = setTimeout(() => {
        state.timer = null;
        void flushWheel();
      }, 75);
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleWheel);
      if (wheelAccumRef.current.timer) {
        clearTimeout(wheelAccumRef.current.timer);
        wheelAccumRef.current.timer = null;
      }
    };
  }, [adb, captureFrame, enqueueControl, getVideoDimensions, toDeviceCoords, isScrcpyMode]);

  const updateTouchIndicator = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    setTouchIndicator({
      x: clientX - rect.left,
      y: clientY - rect.top,
    });
  };

  // Movement under this many CSS pixels is still a "tap" (same idea as Android's touch slop).
  const TAP_SLOP_PX = 12;
  const LONG_PRESS_MS = 500;

  const showRipple = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const key = Date.now();
    setRipple({ x: clientX - rect.left, y: clientY - rect.top, key });
    setTimeout(() => setRipple((r) => (r && r.key === key ? null : r)), 450);
  };

  // Screenshot mode has no touch channel, so taps go through `input`, which is slow on the phone.
  // Run them one at a time (and never pile up more than 3) so the phone is not flooded.
  const runFbAction = useCallback((fn: () => Promise<void>) => {
    const queue = fbQueueRef.current;
    queue.push(fn);
    if (queue.length > 3) queue.shift();
    if (fbBusyRef.current) return;
    fbBusyRef.current = true;
    void (async () => {
      try {
        while (fbQueueRef.current.length > 0) {
          const next = fbQueueRef.current.shift();
          if (!next) break;
          try {
            await next();
          } catch {
            // Ignore single input failures
          }
        }
      } finally {
        fbBusyRef.current = false;
        setTimeout(() => void captureFrame(), 120);
      }
    })();
  }, [captureFrame]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!adb) return;
    if (!e.isPrimary || pointerDownRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    canvasRef.current?.focus();
    scrcpySessionRef.current?.interact?.(true);
    scrcpySessionRef.current?.resumeAudio();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    updateTouchIndicator(e.clientX, e.clientY);
    const pt = toDeviceCoords(e.clientX, e.clientY);
    const rounded = { x: Math.round(pt.x), y: Math.round(pt.y) };
    pointerDownRef.current = {
      x: pt.x,
      y: pt.y,
      time: Date.now(),
      cx: e.clientX,
      cy: e.clientY,
      dragging: false,
      pointerId: e.pointerId,
    };
    lastSentPointRef.current = rounded;
    getTouchQueue()?.push({ action: 'down', ...rounded });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const down = pointerDownRef.current;
    if (!adb || !down || down.pointerId !== e.pointerId) return;
    dragMovesRef.current += 1;
    updateTouchIndicator(e.clientX, e.clientY);
    // Touch slop is only for classifying screenshot taps. Android must receive
    // even small live movements so joysticks and slow drags respond immediately.
    if (Math.hypot(e.clientX - down.cx, e.clientY - down.cy) > TAP_SLOP_PX) down.dragging = true;
    const events = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
    const last = events.length ? events[events.length - 1] : e.nativeEvent;
    const pt = toDeviceCoords(last.clientX, last.clientY);
    const rounded = { x: Math.round(pt.x), y: Math.round(pt.y) };
    const prev = lastSentPointRef.current;
    if (prev?.x === rounded.x && prev.y === rounded.y) return;
    lastSentPointRef.current = rounded;
    getTouchQueue()?.push({ action: 'move', ...rounded });
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!adb || !pointerDownRef.current || pointerDownRef.current.pointerId !== e.pointerId) return;
    const start = pointerDownRef.current;
    scrcpySessionRef.current?.interact?.(false);
    pointerDownRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch { /* Browser may already have released capture. */ }
    setTouchIndicator(null);
    lastSentPointRef.current = null;

    const wasTap = !start.dragging;
    if (wasTap) showRipple(start.cx, start.cy);
    // A tap always lifts exactly where it landed, so the phone sees a clean single touch.
    const end = wasTap ? { x: start.x, y: start.y } : toDeviceCoords(e.clientX, e.clientY);
    const queue = getTouchQueue();
    if (queue) {
      // Do not snap a small live drag back to its starting point on release.
      const liveEnd = toDeviceCoords(e.clientX, e.clientY);
      const point = { x: Math.round(liveEnd.x), y: Math.round(liveEnd.y) };
      queue.push({ action: 'move', ...point });
      queue.push({ action: 'up', ...point });
      return;
    }

    // Never replay a live gesture as a shell swipe if the stream disconnected.
    if (isScrcpyMode) return;
    const heldMs = Date.now() - start.time;
    if (wasTap && heldMs < LONG_PRESS_MS) {
      runFbAction(() => sendDeviceTap(adb, end.x, end.y));
    } else if (wasTap) {
      runFbAction(() => sendDeviceSwipe(adb, end.x, end.y, end.x, end.y, Math.min(1500, heldMs)));
    } else {
      const durationMs = Math.max(110, Math.min(420, heldMs));
      runFbAction(() => sendDeviceSwipe(adb, start.x, start.y, end.x, end.y, durationMs));
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const down = pointerDownRef.current;
    if (!down || down.pointerId !== e.pointerId) return;
    scrcpySessionRef.current?.interact?.(false);
    const last = lastSentPointRef.current ?? { x: Math.round(down.x), y: Math.round(down.y) };
    getTouchQueue()?.push({ action: 'cancel', ...last });
    pointerDownRef.current = null;
    lastSentPointRef.current = null;
    setTouchIndicator(null);
  };

  const handleKey = async (keyCode: number) => {
    if (!adb) return;
    scrcpySessionRef.current?.interact?.(false);
    const controller = scrcpySessionRef.current?.controller;
    if (controller) {
      const code = keyCode as AndroidKeyCode;
      await controller.injectKeyCode({
        action: AndroidKeyEventAction.Down,
        keyCode: code,
        repeat: 0,
        metaState: 0,
      });
      await controller.injectKeyCode({
        action: AndroidKeyEventAction.Up,
        keyCode: code,
        repeat: 0,
        metaState: 0,
      });
      return;
    }
    await sendDeviceKey(adb, keyCode);
    setTimeout(() => void captureFrame(), 140);
  };

  const handleCanvasKeyDown = async (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!adb) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const keyMap: Record<string, number> = {
      Enter: AndroidKeyCode.Enter,
      Backspace: AndroidKeyCode.Backspace,
      Escape: AndroidKeyCode.AndroidBack,
      ArrowUp: AndroidKeyCode.ArrowUp,
      ArrowDown: AndroidKeyCode.ArrowDown,
      ArrowLeft: AndroidKeyCode.ArrowLeft,
      ArrowRight: AndroidKeyCode.ArrowRight,
      PageUp: AndroidKeyCode.PageUp,
      PageDown: AndroidKeyCode.PageDown,
      Tab: AndroidKeyCode.Tab,
    };

    if (keyMap[e.key]) {
      e.preventDefault();
      await handleKey(keyMap[e.key]);
      return;
    }

    if (e.key.length === 1) {
      e.preventDefault();
      scrcpySessionRef.current?.interact?.(false);
      const controller = scrcpySessionRef.current?.controller;
      if (controller) {
        await controller.injectText(e.key);
      } else {
        await sendDeviceText(adb, e.key);
        setTimeout(() => void captureFrame(), 140);
      }
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adb || !textInput.trim()) return;
    const val = textInput;
    scrcpySessionRef.current?.interact?.(false);
    setTextInput('');
    const controller = scrcpySessionRef.current?.controller;
    if (controller) {
      await controller.injectText(val);
    } else {
      await sendDeviceText(adb, val);
      setTimeout(() => void captureFrame(), 160);
    }
  };

  const handleScreenshotDownload = async () => {
    let blob: Blob | null | undefined = null;
    if (scrcpySessionRef.current?.decoder) {
      blob = await scrcpySessionRef.current.decoder.snapshot();
    } else if (canvasRef.current) {
      blob = await new Promise<Blob | null>((resolve) => canvasRef.current?.toBlob(resolve));
    }
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `android_${deviceInfo?.model || 'screen'}_${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        if (!wholeScreen) onToggleWholeScreen();
        await (containerRef.current || document.documentElement).requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      onToggleWholeScreen();
    }
  };

  const aspectRatio = `${Math.max(1, frameSize.w)} / ${Math.max(1, frameSize.h)}`;

  return (
    <div
      ref={containerRef}
      className={
        wholeScreen
          ? 'fixed inset-0 z-50 bg-black flex flex-col select-none'
          : 'flex flex-col items-center w-full'
      }
    >
      {/* Compact Control Strip */}
      <div
        className={
          wholeScreen
            ? 'min-h-11 py-1 px-3 bg-slate-950/90 border-b border-slate-800/80 flex flex-wrap gap-1 items-center justify-between gap-3 shrink-0'
            : 'w-full flex flex-wrap items-center justify-between gap-2 mb-3 px-1'
        }
      >
        <div
          className={`text-xs truncate ${
            wholeScreen ? 'text-slate-200' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          {adb && deviceInfo ? (
            <span className="font-medium">
              {deviceInfo.model} · Android {deviceInfo.androidVersion}
            </span>
          ) : (
            <span className="font-medium">Cloud Android</span>
          )}
        </div>

        {adb && (
          <div className="flex flex-wrap justify-end items-center gap-1.5 min-w-0 max-w-full">
            {isScrcpyMode && streamStats && (
              <span
                title={`Presented ${streamStats.fps} fps${streamStats.w ? ` at ${streamStats.w}x${streamStats.h}` : ''} · ${streamStats.rx} packets/s received · ${streamStats.skipped} frames not presented (includes intentional coalescing) · ${streamStats.kbps} kbit/s · ${streamStats.rx > 0 ? `${Math.round(streamStats.lagMs)} ms arrival drift` : 'no new packets · drift may be stale'}${streamMode === 'scrcpy-auto' ? ` · Auto rung: ${ladder[autoRung].label}` : ''}`}
                className={`px-1.5 py-1 rounded-lg text-[11px] font-mono tabular-nums border ${
                  streamStats.fps >= targetFpsForMode(streamMode) * 0.85
                    ? 'border-emerald-600/60 text-emerald-500'
                    : streamStats.fps >= targetFpsForMode(streamMode) * 0.6
                      ? 'border-amber-600/60 text-amber-500'
                      : 'border-red-600/60 text-red-500'
                }`}
              >
                {streamStats.fps} fps
              </span>
            )}
            {bridgeHost() && (
              <span
                title={`Bridge: ${bridgeHost()}`}
                className={`px-1.5 py-1 rounded-lg text-[11px] font-mono border ${
                  /^(127\.0\.0\.1|localhost)/.test(bridgeHost())
                    ? 'border-slate-600/60 text-slate-400'
                    : 'border-sky-600/50 text-sky-400'
                }`}
              >
                {/^(127\.0\.0\.1|localhost)/.test(bridgeHost()) ? 'local' : 'cloud'}
              </span>
            )}
            {isScrcpyMode && (
              <button
                type="button"
                onClick={() => {
                  setSharpenEnabled((on) => {
                    const next = !on;
                    try {
                      localStorage.setItem('droidpocket_sharpen', next ? '1' : '0');
                    } catch {
                      // Ignore storage errors
                    }
                    return next;
                  });
                }}
                title={
                  sharpenEnabled
                    ? 'Browser sharpening is ON (upscale with unsharp mask). Click to compare.'
                    : 'Browser sharpening is OFF (plain bilinear upscale). Click to sharpen.'
                }
                aria-label="Toggle browser sharpening"
                className={`p-1.5 rounded-lg border ${
                  sharpenEnabled
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setDoctorOpen(true);
                void runQuickDoctor();
              }}
              title="Quick stream report: no motion or CPU stress test"
              aria-label="Device diagnostics"
              className={`p-1.5 rounded-lg border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
            </button>
            {adb && (
              <button type="button" disabled={doctorBusy}
                onClick={() => { setDoctorOpen(true); void runPlaybackDoctor(); }}
                title="Read-only YouTube/playback network diagnostics. No swipe test or app restart."
                aria-label="Playback diagnostics"
                className="p-1.5 rounded-lg border border-slate-600 text-slate-400 hover:text-emerald-400 disabled:opacity-50">
                <Clapperboard className="w-3.5 h-3.5" />
              </button>
            )}
            <select
              aria-label="Stream quality"
              title="Only Auto changes quality automatically. Manual modes keep your selected resolution."
              value={streamMode}
              onChange={(e) => {
                const next = e.target.value as StreamMode;
                if (next === 'scrcpy-display') setDisplayTarget(displayPanel(
                  window.screen.width, window.screen.height, window.devicePixelRatio,
                ));
                recoveryRef.current = new StreamRecovery();
                setStreamNote('');
                rememberStreamMode(next);
                setStreamMode(next);
                if (next !== 'paused') setLastActiveMode(next);
                setPanelNonce((n) => n + 1);
              }}
              className={`px-2 py-1 rounded-lg text-xs font-mono border outline-none ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              {isScrcpyWebCodecsSupported() && (
                <>
                  <option value="scrcpy-crisp">Crisp · 360x800 (1:1)</option>
                  <option value="scrcpy-crisp-m">Crisp M · 432x960 (1:1)</option>
                  <option value="scrcpy-crisp-l">Crisp L · 540x1200 (1:1)</option>
                  <option value="scrcpy-auto">Auto · adapts to your connection</option>
                  <option value="scrcpy-turbo">60 FPS · Turbo (720)</option>
                  <option value="scrcpy-fast">25 FPS · Sharp (1.3k)</option>
                  <option value="scrcpy-hd">25 FPS · HD (native)</option>
                  {isEmulator && <option value="scrcpy-detail">Detail · 536×1168 · up to 20 FPS (lower load)</option>}
                  {isEmulator && <option value="scrcpy-native720">Test · native 720×1560 · 25 FPS</option>}
                  {isEmulator && <option value="scrcpy-display">Display fit · up to 1080p</option>}
                  {isEmulator && <option value="scrcpy-1080p">1080p · 1920×1080 landscape · up to 25 FPS</option>}
                </>
              )}
              <option value="fb-12">Capture · 12 FPS</option>
              <option value="fb-5">Capture · 5 FPS</option>
              <option value="paused">Paused</option>
            </select>

            {isScrcpyMode && (
              <select aria-label="Presentation mode" value={presentationMode}
                title="Playback buffers about 120 ms to pace video/audio. Touch or unstable delivery temporarily switches to low latency. Does not change quality or FPS."
                onChange={e => setPresentationMode(e.target.value as PresentationMode)}
                className="px-2 py-1 rounded-lg text-xs font-mono border bg-slate-900 border-slate-700 text-slate-200">
                <option value="live">Live · low latency</option>
                <option value="playback">Playback · paced +120 ms</option>
              </select>
            )}

            {isScrcpyMode && (
              <button
                type="button"
                onClick={() => setAudioEnabled((a) => !a)}
                title={audioEnabled ? 'Mute phone audio (saves bandwidth)' : 'Unmute phone audio (Opus)'}
                aria-label={audioEnabled ? 'Mute phone audio' : 'Unmute phone audio'}
                className={`p-1.5 rounded-lg border ${
                  audioEnabled
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : wholeScreen
                      ? 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
            )}

            {wholeScreen && (
              <button
                type="button"
                onClick={() => {
                  if (!adb) return;
                  void openGooglePlayStore(adb).catch((err) => {
                    setStreamNote(err instanceof Error ? err.message : String(err));
                  });
                }}
                title="Open Google Play Store"
                aria-label="Open Google Play Store"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                Play
              </button>
            )}

            {wholeScreen && onRequestApkInstall && (
              <button
                type="button"
                onClick={onRequestApkInstall}
                title="Install APK"
                aria-label="Install APK"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                APK
              </button>
            )}

            {wholeScreen && onOpenDrawer && (
              <button
                type="button"
                onClick={onOpenDrawer}
                title="Files & Apps"
                aria-label="Files & Apps"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Files
              </button>
            )}

            {!isScrcpyMode && (
              <button
                type="button"
                onClick={() => void captureFrame()}
                title="Refresh screen"
                aria-label="Refresh screen"
                className={`p-1.5 rounded-lg border ${
                  wholeScreen
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleScreenshotDownload()}
              title="Save PNG screenshot"
              aria-label="Save PNG screenshot"
              className={`p-1.5 rounded-lg border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() =>
                setStreamMode((m) => (m === 'paused' ? lastActiveMode : 'paused'))
              }
              title={streamMode === 'paused' ? 'Resume stream' : 'Pause stream'}
              aria-label={streamMode === 'paused' ? 'Resume stream' : 'Pause stream'}
              className={`p-1.5 rounded-lg border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {streamMode === 'paused' ? (
                <Play className="w-3.5 h-3.5" />
              ) : (
                <Pause className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleWholeScreen}
              title={wholeScreen ? 'Exit whole screen' : 'Use whole screen'}
              aria-label={wholeScreen ? 'Exit whole screen' : 'Use whole screen'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {wholeScreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  Exit
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  Full Screen
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleBrowserFullscreen()}
              title="Browser native fullscreen"
              aria-label="Browser native fullscreen"
              className={`p-1.5 rounded-lg border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Maximize className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={async () => {
                if (adb) {
                  setStreamMode('paused');
                  try {
                    await withDeadline(nativeDisplayFor(adb, (command) => runAdbShell(adb, command)).release(),
                      15000, 'Display restoration timed out. Keep the bridge connected and retry Disconnect.');
                  } catch (error) {
                    setMirrorError(error instanceof Error ? error.message : String(error));
                    return;
                  }
                }
                onDisconnect();
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium text-red-500 border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 hover:bg-red-950/50'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-red-50 dark:hover:bg-red-950/30'
              }`}
            >
              Disconnect
            </button>

            {deviceInfo?.transportKind === 'cloud' && onStopCloud && (
              <button
                type="button"
                disabled={stoppingCloud}
                onClick={onStopCloud}
                title="Disconnect and stop Codespace now"
                className={`px-2.5 py-1 rounded-lg text-xs font-medium text-amber-500 border disabled:opacity-50 ${
                  wholeScreen
                    ? 'bg-slate-900 border-slate-700 hover:bg-amber-950/50'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                }`}
              >
                {stoppingCloud ? 'Stopping…' : 'Stop Cloud'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Screen Container */}
      <div
        onDragOver={(e) => {
          if (!adb) return;
          e.preventDefault();
          e.stopPropagation();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
        }}
        onDrop={(e) => {
          if (!adb) return;
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            onFilesDropped(e.dataTransfer.files);
          }
        }}
        style={
          wholeScreen
            ? undefined
            : {
                aspectRatio: adb ? aspectRatio : '9 / 19',
                height: 'min(90dvh, 1100px)',
                maxWidth: '100%',
              }
        }
        className={
          wholeScreen
            ? 'relative flex-1 min-h-0 flex flex-col bg-black overflow-hidden'
            : 'relative rounded-[28px] p-2 bg-slate-900 shadow-xl ring-1 ring-slate-800 select-none shrink-0 flex flex-col'
        }
      >
        <div
          className={
            wholeScreen
              ? 'relative flex-1 min-h-0 flex flex-col bg-black overflow-hidden'
              : 'relative w-full h-full rounded-[20px] overflow-hidden flex flex-col bg-slate-950'
          }
        >
          {!adb ? (
            /* Minimal Connection Panel */
            <div className="flex-1 p-5 flex flex-col justify-between bg-slate-950 text-slate-100">
              <div className="space-y-4 pt-2">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setConnectMethod('cloud')}
                    className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      connectMethod === 'cloud'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    Cloud
                  </button>
                  <button
                    type="button"
                    onClick={() => setConnectMethod('usb')}
                    className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      connectMethod === 'usb'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Usb className="w-3.5 h-3.5" />
                    USB
                  </button>
                </div>

                {connectMethod === 'cloud' ? (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="cloud-backend-mode"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Cloud Engine
                      </label>
                      {codespaceState && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-900 border border-slate-800 text-emerald-400">
                          {codespaceState}
                        </span>
                      )}
                    </div>
                    <select
                      id="cloud-backend-mode"
                      value={cloudBackendMode}
                      onChange={(e) => onChangeCloudBackendMode(e.target.value as CloudBackendMode)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900 border border-slate-800 text-slate-100 outline-none focus:border-emerald-500"
                    >
                      <option value="auto">Auto (GitHub Actions preferred)</option>
                      <option value="actions">GitHub Actions (Free 4-Core KVM · ~2 min)</option>
                      <option value="codespaces">GitHub Codespaces (slow · 15-25 min)</option>
                    </select>
                    {cloudBackendMode === 'codespaces' && (
                      <p className="text-[11px] leading-relaxed text-amber-400/90 bg-amber-500/5 border border-amber-500/20 rounded-lg px-2.5 py-2">
                        Codespaces builds the Android SDK from scratch — the first start can take
                        15&ndash;25 minutes and it may look frozen. GitHub Actions restores a
                        pre-booted Android 16 snapshot in about 2 minutes. Switch to{' '}
                        <span className="font-mono">GitHub Actions</span> unless you specifically
                        need a Codespace.
                      </p>
                    )}

                    <label
                      htmlFor="cloud-wake-key"
                      className="block text-xs font-medium text-slate-300 pt-0.5"
                    >
                      Wake / Auto-Stop Key (starts on open &amp; stops on close)
                    </label>
                    <input
                      id="cloud-wake-key"
                      type="password"
                      value={wakeKey}
                      onChange={(e) => {
                        setWakeKey(e.target.value);
                        try {
                          localStorage.setItem('droidpocket_wake_key', e.target.value.trim());
                        } catch {
                          // Ignore
                        }
                      }}
                      placeholder="WAKE_SECRET from Vercel"
                      autoComplete="off"
                      className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-slate-900 border border-slate-800 text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-500"
                    />

                    <label
                      htmlFor="cloud-ws-url"
                      className="block text-xs font-medium text-slate-300 pt-0.5"
                    >
                      Bridge URL (auto-filled for Actions/Codespaces, or paste Oracle/PC URL)
                    </label>
                    <input
                      id="cloud-ws-url"
                      type="text"
                      value={wsUrl}
                      onChange={(e) => {
                        setWsUrl(e.target.value);
                        try {
                          localStorage.setItem('droidpocket_ws_url', e.target.value);
                        } catch {
                          // Ignore
                        }
                      }}
                      placeholder="Auto-filled on start, or paste https://.../?token=..."
                      className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-slate-900 border border-slate-800 text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-500"
                    />

                    <label
                      htmlFor="cloud-autostop-policy"
                      className="block text-xs font-medium text-slate-300 pt-0.5"
                    >
                      When Vercel Website Closes
                    </label>
                    <select
                      id="cloud-autostop-policy"
                      value={autoStopPolicy}
                      onChange={(e) => onChangeAutoStopPolicy(e.target.value as AutoStopPolicy)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900 border border-slate-800 text-slate-100 outline-none focus:border-emerald-500"
                    >
                      <option value="warm">Warm Standby (30m hot · &lt;1s reconnect)</option>
                      <option value="smart">Auto-Stop Fast (45s grace · saves quota)</option>
                      <option value="instant">Auto-Stop Immediately on Close</option>
                      <option value="manual">Keep Running (Up to 5.5h Session)</option>
                    </select>
                  </div>
                ) : (
                  <div className="pt-2 text-xs text-slate-400">
                    Connect an Android device with USB debugging enabled.
                  </div>
                )}

                {connectError && (
                  <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-[11px] text-red-200 leading-relaxed">
                    {connectError}
                  </div>
                )}

                {connecting && connectStep && (
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-emerald-300 font-mono">
                    {connectStep}
                  </div>
                )}
              </div>

              <div className="pt-3 pb-1 flex items-center gap-2">
                {connectMethod === 'cloud' ? (
                  <>
                    <button
                      type="button"
                      disabled={connecting || (!wsUrl.trim() && !wakeKey.trim())}
                      onClick={() => onConnectWs(wsUrl)}
                      className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                    >
                      <Cloud className="w-4 h-4" />
                      {connecting ? 'Waking / Connecting...' : 'Start & Connect'}
                    </button>
                    {onStopCloud && wakeKey.trim() && (
                      <button
                        type="button"
                        disabled={stoppingCloud}
                        onClick={onStopCloud}
                        title="Stop Codespace now"
                        className="py-2.5 px-3 rounded-xl text-xs font-medium border border-slate-800 bg-slate-900 text-amber-400 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {stoppingCloud ? 'Stopping…' : 'Stop'}
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={connecting || !webUsbOk}
                    onClick={onConnectUsb}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                  >
                    <Usb className="w-4 h-4" />
                    {connecting ? 'Connecting...' : 'Connect USB'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Live Interactive Device Canvas */}
              <div className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden">
                <canvas
                  key={isScrcpyMode ? `scrcpy-canvas-${recoveryNonce}-${panelNonce}` : 'fb-canvas'}
                  ref={canvasRef}
                  tabIndex={0}
                  onKeyDown={(e) => void handleCanvasKeyDown(e)}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={(e) => void handlePointerUp(e)}
                  onPointerCancel={handlePointerCancel}
                  onLostPointerCapture={handlePointerCancel}
                  className="w-full h-full object-contain cursor-grab active:cursor-grabbing touch-none outline-none"
                />
                <SharpenOverlay
                  source={canvasRef}
                  enabled={sharpenEnabled && isScrcpyMode}
                  getFrameCount={getDecodedFrameCount}
                />
                {doctorOpen && (
                  <div
                    className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
                    onClick={() => setDoctorOpen(false)}
                  >
                    <div
                      className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-3xl max-h-[80vh] flex flex-col shadow-2xl"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-700">
                        <span className="text-xs font-semibold text-slate-200">
                          Device diagnostics
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void runQuickDoctor()}
                            disabled={doctorBusy}
                            className="px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                          >
                            {doctorBusy ? 'Running...' : 'Quick report'}
                          </button>
                          <button type="button" onClick={() => void runDoctor()} disabled={doctorBusy}
                            title="Runs swipes and a CPU benchmark. This adds load and moves the screen."
                            className="px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-50">
                            Motion / CPU test
                          </button>
                          <button type="button" onClick={() => void runPlaybackDoctor()} disabled={doctorBusy}
                            title="Read clock, network settings and scoped YouTube/Chrome errors. No account or app-data changes."
                            className="px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-50">
                            Playback / network
                          </button>
                          <button
                            type="button"
                            onClick={() => void runGameGraphicsDoctor()}
                            disabled={doctorBusy}
                            title="Read eFootball build, CPU translation and graphics logs. Keep the game error dialog open. Does not restart the game."
                            className="px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                          >
                            Game graphics
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard
                                ?.writeText(doctorReport)
                                .then(() => {
                                  setDoctorCopied(true);
                                  setTimeout(() => setDoctorCopied(false), 1500);
                                })
                                .catch(() => {});
                            }}
                            className="px-2 py-1 rounded-lg text-[11px] font-medium bg-emerald-600 text-white hover:bg-emerald-500"
                          >
                            {doctorCopied ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDoctorOpen(false)}
                            className="px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700"
                          >
                            Close
                          </button>
                        </div>
                      </div>
                      <pre className="flex-1 overflow-auto p-3 text-[11px] leading-relaxed font-mono text-emerald-300 whitespace-pre-wrap break-words">
                        {doctorReport || 'Collecting...'}
                      </pre>
                    </div>
                  </div>
                )}
                {touchIndicator && (
                  <div
                    className="absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full border-2 border-emerald-400/80 bg-emerald-400/20 pointer-events-none"
                    style={{ left: touchIndicator.x, top: touchIndicator.y }}
                  />
                )}
                {ripple && (
                  <div
                    key={ripple.key}
                    className="absolute w-10 h-10 -ml-5 -mt-5 rounded-full bg-white/40 pointer-events-none animate-ping"
                    style={{ left: ripple.x, top: ripple.y }}
                  />
                )}
                {streamNote && (
                  <div className="absolute inset-x-2 bottom-2 z-30 p-2 rounded-lg bg-slate-900/95 border border-slate-700 text-[11px] text-amber-200 leading-snug flex items-start gap-2">
                    <span className="flex-1 break-words">{streamNote}</span>
                    {(!isScrcpyMode || videoFailed || decoderFallbackRef.current > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setStreamNote('');
                          recoveryRef.current = new StreamRecovery();
                          decoderFallbackRef.current = 0;
                          setVideoFailed(false);
                          setRecoveryNonce((value) => value + 1);
                          const preferred = preferredStreamMode();
                          setStreamMode(preferred);
                          setLastActiveMode(preferred);
                        }}
                        className="shrink-0 px-2 py-1 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700"
                      >
                        Retry video
                      </button>
                    )}
                    {videoFailed && isScrcpyMode && (
                      <button type="button" onClick={() => {
                        setVideoFailed(false);
                        setStreamMode('fb-5');
                        setLastActiveMode('fb-5');
                        setStreamNote('Screenshot mode: swipes run after release; live dragging is unavailable.');
                      }} className="shrink-0 px-2 py-1 rounded-md bg-slate-700 text-white">
                        Use screenshots
                      </button>
                    )}
                  </div>
                )}
                {launcherOpen && adb && (
                  <div className="absolute inset-0 z-40">
                    <AppLauncher
                      adb={adb}
                      fill
                      onClose={() => setLauncherOpen(false)}
                      onLaunched={() => {
                        setLauncherOpen(false);
                        setTimeout(() => void captureFrame(), 400);
                      }}
                    />
                  </div>
                )}
                {mirrorError && (
                  <div className="absolute inset-x-3 top-3 p-2 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] text-amber-300 text-center">
                    {mirrorError}
                  </div>
                )}
                {dragOver && (
                  <div className="absolute inset-0 z-40 bg-emerald-950/85 backdrop-blur-sm border-2 border-dashed border-emerald-400 flex flex-col items-center justify-center p-6 text-center text-white">
                    <HardDriveUpload className="w-10 h-10 text-emerald-300 mb-2" />
                    <div className="text-sm font-semibold">Drop APK or File</div>
                  </div>
                )}
              </div>

              {showTextBar && (
                <form
                  onSubmit={(e) => void handleSendText(e)}
                  className="px-3 py-1.5 bg-slate-900 border-t border-slate-800 flex items-center gap-1.5 shrink-0"
                >
                  <input
                    type="text"
                    value={textInput}
                    onChange={(e) => setTextInput(e.target.value)}
                    placeholder="Type text..."
                    autoFocus
                    className="flex-1 px-2.5 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-600"
                  />
                  <button
                    type="submit"
                    aria-label="Send text to phone"
                    className="p-1.5 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}

              {/* Slim Hardware Navigation Bar */}
              <div className="h-9 px-4 bg-slate-950 text-slate-300 border-t border-slate-900 flex items-center justify-center gap-5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleKey(4)}
                  title="Back"
                  aria-label="Back"
                  className="p-1.5 rounded-lg hover:bg-slate-800"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleKey(3)}
                  title="Home"
                  aria-label="Home"
                  className="p-1.5 rounded-lg hover:bg-slate-800"
                >
                  <Circle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!adb) return;
                    void openGooglePlayStore(adb).catch((err) => {
                      setStreamNote(err instanceof Error ? err.message : String(err));
                    });
                  }}
                  title="Open Google Play Store"
                  aria-label="Open Google Play Store"
                  className="p-1.5 rounded-lg text-emerald-400 hover:bg-slate-800"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLauncherOpen((o) => !o)}
                  title="All apps (tap to open)"
                  aria-label="All apps"
                  className={`p-1.5 rounded-lg hover:bg-slate-800 ${launcherOpen ? 'text-emerald-400' : ''}`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleKey(187)}
                  title="Recents"
                  aria-label="Recents"
                  className="p-1.5 rounded-lg hover:bg-slate-800"
                >
                  <Square className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleKey(24)}
                  title="Volume Up"
                  aria-label="Volume Up"
                  className="p-1.5 rounded-lg hover:bg-slate-800"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowTextBar((s) => !s)}
                  title="Toggle text input"
                  aria-label="Toggle text input"
                  className={`p-1.5 rounded-lg hover:bg-slate-800 ${
                    showTextBar ? 'text-emerald-400' : ''
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleKey(26)}
                  title="Power"
                  aria-label="Power"
                  className="p-1.5 rounded-lg hover:bg-slate-800"
                >
                  <Power className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

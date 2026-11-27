import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Adb } from '@yume-chan/adb';
import {
  Camera,
  ChevronLeft,
  Circle,
  Cloud,
  FolderOpen,
  HardDriveUpload,
  Keyboard,
  Maximize,
  Maximize2,
  Minimize2,
  PackagePlus,
  Pause,
  Play,
  Power,
  RefreshCw,
  Send,
  Square,
  Usb,
  Volume2,
} from 'lucide-react';
import {
  type ConnectedDeviceInfo,
  DEFAULT_CLOUD_ADB_URL,
  drawFramebufferToCanvas,
  isWebUsbSupported,
  sendDeviceKey,
  sendDeviceSwipe,
  sendDeviceTap,
  sendDeviceText,
} from '../../utils/webAdb';

interface WebAdbScreenPanelProps {
  adb: Adb | null;
  deviceInfo: ConnectedDeviceInfo | null;
  connecting: boolean;
  connectStep: string;
  connectError: string | null;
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
  const pointerDownRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const pollingBusyRef = useRef(false);

  const [connectMethod, setConnectMethod] = useState<'cloud' | 'usb'>('cloud');
  const [wsUrl, setWsUrl] = useState(() => {
    try {
      const saved = localStorage.getItem('droidpocket_ws_url');
      return saved && saved.trim() ? saved.trim() : DEFAULT_CLOUD_ADB_URL;
    } catch {
      return DEFAULT_CLOUD_ADB_URL;
    }
  });
  const [fps, setFps] = useState<0 | 2 | 5 | 8 | 12>(8);
  const [mirrorError, setMirrorError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showTextBar, setShowTextBar] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({
    w: deviceInfo?.screenWidth || 720,
    h: deviceInfo?.screenHeight || 1520,
  });

  const webUsbOk = isWebUsbSupported();

  const captureFrame = useCallback(async () => {
    if (!adb || !canvasRef.current || pollingBusyRef.current) return;
    pollingBusyRef.current = true;
    try {
      const fb = await adb.framebuffer();
      const dims = drawFramebufferToCanvas(fb, canvasRef.current);
      setFrameSize({ w: dims.width, h: dims.height });
      setMirrorError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('forbidden') || msg.toLowerCase().includes('secure')) {
        setMirrorError('Protected screen (FLAG_SECURE).');
      } else {
        setMirrorError(msg);
      }
    } finally {
      pollingBusyRef.current = false;
    }
  }, [adb]);

  useEffect(() => {
    if (!adb) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const loop = async () => {
      if (cancelled) return;
      const startedAt = performance.now();
      await captureFrame();
      if (cancelled || fps === 0) return;
      const targetInterval = Math.round(1000 / fps);
      const elapsed = performance.now() - startedAt;
      const waitMs = Math.max(16, targetInterval - elapsed);
      timer = setTimeout(() => {
        void loop();
      }, waitMs);
    };

    void loop();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [adb, fps, captureFrame]);

  const toDeviceCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };

    // Because object-contain may letterbox inside canvas element in whole-screen mode,
    // calculate the actual rendered bitmap box inside rect.
    const canvasAspect = frameSize.w / Math.max(1, frameSize.h);
    const rectAspect = rect.width / Math.max(1, rect.height);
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
      x: Math.max(0, Math.min(frameSize.w, rx * frameSize.w)),
      y: Math.max(0, Math.min(frameSize.h, ry * frameSize.h)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!adb) return;
    canvasRef.current?.focus();
    const pt = toDeviceCoords(e.clientX, e.clientY);
    pointerDownRef.current = { x: pt.x, y: pt.y, time: Date.now() };
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!adb || !pointerDownRef.current) return;
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    const end = toDeviceCoords(e.clientX, e.clientY);
    const dist = Math.hypot(end.x - start.x, end.y - start.y);

    if (dist < 18) {
      await sendDeviceTap(adb, end.x, end.y);
    } else {
      await sendDeviceSwipe(adb, start.x, start.y, end.x, end.y, 220);
    }
    setTimeout(() => void captureFrame(), 120);
  };

  const handleKey = async (keyCode: number) => {
    if (!adb) return;
    await sendDeviceKey(adb, keyCode);
    setTimeout(() => void captureFrame(), 140);
  };

  const handleCanvasKeyDown = async (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!adb) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const keyMap: Record<string, number> = {
      Enter: 66,
      Backspace: 67,
      Escape: 4,
      ArrowUp: 19,
      ArrowDown: 20,
      ArrowLeft: 21,
      ArrowRight: 22,
      Tab: 61,
    };

    if (keyMap[e.key]) {
      e.preventDefault();
      await handleKey(keyMap[e.key]);
      return;
    }

    if (e.key.length === 1) {
      e.preventDefault();
      await sendDeviceText(adb, e.key);
      setTimeout(() => void captureFrame(), 140);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adb || !textInput.trim()) return;
    const val = textInput;
    setTextInput('');
    await sendDeviceText(adb, val);
    setTimeout(() => void captureFrame(), 160);
  };

  const handleScreenshotDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `android_${deviceInfo?.model || 'screen'}_${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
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
            ? 'h-11 px-4 bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0'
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
          <div className="flex items-center gap-1.5 shrink-0">
            <select
              aria-label="Screen refresh rate"
              value={fps}
              onChange={(e) => setFps(Number(e.target.value) as 0 | 2 | 5 | 8 | 12)}
              className={`px-2 py-1 rounded-lg text-xs font-mono border outline-none ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              <option value={12}>12 FPS</option>
              <option value={8}>8 FPS</option>
              <option value={5}>5 FPS</option>
              <option value={2}>2 FPS</option>
              <option value={0}>Paused</option>
            </select>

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

            <button
              type="button"
              onClick={handleScreenshotDownload}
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
              onClick={() => setFps((f) => (f === 0 ? 8 : 0))}
              title={fps === 0 ? 'Resume stream' : 'Pause stream'}
              aria-label={fps === 0 ? 'Resume stream' : 'Pause stream'}
              className={`p-1.5 rounded-lg border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {fps === 0 ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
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
              onClick={onDisconnect}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium text-red-500 border ${
                wholeScreen
                  ? 'bg-slate-900 border-slate-700 hover:bg-red-950/50'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-red-50 dark:hover:bg-red-950/30'
              }`}
            >
              Disconnect
            </button>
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
                height: 'min(80vh, 780px)',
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
                  <div className="space-y-2 pt-2">
                    <label
                      htmlFor="cloud-ws-url"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Bridge URL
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
                      placeholder="https://...-7860.app.github.dev"
                      className="w-full px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-900 border border-slate-800 text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-500"
                    />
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

              <div className="pt-3 pb-1">
                {connectMethod === 'cloud' ? (
                  <button
                    type="button"
                    disabled={connecting || !wsUrl.trim()}
                    onClick={() => onConnectWs(wsUrl)}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                  >
                    <Cloud className="w-4 h-4" />
                    {connecting ? 'Connecting...' : 'Connect'}
                  </button>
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
                  ref={canvasRef}
                  tabIndex={0}
                  onKeyDown={(e) => void handleCanvasKeyDown(e)}
                  onPointerDown={handlePointerDown}
                  onPointerUp={(e) => void handlePointerUp(e)}
                  className="w-full h-full object-contain cursor-pointer touch-none outline-none"
                />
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
              <div className="h-9 px-4 bg-slate-950 text-slate-300 border-t border-slate-900 flex items-center justify-center gap-6 shrink-0">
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

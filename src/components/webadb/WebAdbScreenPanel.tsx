import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Adb } from '@yume-chan/adb';
import {
  Camera,
  ChevronLeft,
  Circle,
  Cloud,
  HardDriveUpload,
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
  onConnectUsb: () => void;
  onConnectWs: (wsUrl: string) => void;
  onDisconnect: () => void;
  onFilesDropped: (files: FileList) => void;
  onOpenCloudGuide: () => void;
}

export const WebAdbScreenPanel: React.FC<WebAdbScreenPanelProps> = ({
  adb,
  deviceInfo,
  connecting,
  connectStep,
  connectError,
  onConnectUsb,
  onConnectWs,
  onDisconnect,
  onFilesDropped,
  onOpenCloudGuide,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const pollingBusyRef = useRef(false);

  const [connectMethod, setConnectMethod] = useState<'cloud' | 'usb'>('cloud');
  const [wsUrl, setWsUrl] = useState(() => {
    try {
      return localStorage.getItem('droidpocket_ws_url') || '';
    } catch {
      return '';
    }
  });
  const [fps, setFps] = useState<0 | 2 | 5 | 8>(2);
  const [mirrorError, setMirrorError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({
    w: deviceInfo?.screenWidth || 1080,
    h: deviceInfo?.screenHeight || 2400,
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
        setMirrorError('Current Android screen is protected (FLAG_SECURE).');
      } else {
        setMirrorError(msg);
      }
    } finally {
      pollingBusyRef.current = false;
    }
  }, [adb]);

  useEffect(() => {
    if (!adb) return;
    void captureFrame();
    if (fps === 0) return;
    const intervalMs = Math.round(1000 / fps);
    const id = setInterval(() => {
      void captureFrame();
    }, intervalMs);
    return () => clearInterval(id);
  }, [adb, fps, captureFrame]);

  const toDeviceCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const rx = (clientX - rect.left) / rect.width;
    const ry = (clientY - rect.top) / rect.height;
    return {
      x: Math.max(0, Math.min(frameSize.w, rx * frameSize.w)),
      y: Math.max(0, Math.min(frameSize.h, ry * frameSize.h)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!adb) return;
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
      await sendDeviceSwipe(adb, start.x, start.y, end.x, end.y, 240);
    }
    setTimeout(() => void captureFrame(), 180);
  };

  const handleKey = async (keyCode: number) => {
    if (!adb) return;
    await sendDeviceKey(adb, keyCode);
    setTimeout(() => void captureFrame(), 200);
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adb || !textInput.trim()) return;
    const val = textInput;
    setTextInput('');
    await sendDeviceText(adb, val);
    setTimeout(() => void captureFrame(), 220);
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

  return (
    <div className="flex flex-col items-center w-full">
      {/* Top Mirror Controls */}
      <div className="w-full flex flex-wrap items-center justify-between gap-2 mb-4 px-1">
        <div className="text-xs text-slate-600 dark:text-slate-300">
          {adb && deviceInfo ? (
            <span className="font-medium">
              {deviceInfo.manufacturer ? `${deviceInfo.manufacturer} ` : ''}
              {deviceInfo.model} · Android {deviceInfo.androidVersion} (
              {deviceInfo.transportKind === 'cloud' ? 'Cloud WS' : 'USB'})
            </span>
          ) : (
            <span>Remote &amp; USB Android Bridge</span>
          )}
        </div>

        {adb && (
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Screen refresh rate"
              value={fps}
              onChange={(e) => setFps(Number(e.target.value) as 0 | 2 | 5 | 8)}
              className="px-2 py-1 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 outline-none"
            >
              <option value={2}>Eco 2 FPS</option>
              <option value={5}>Balanced 5 FPS</option>
              <option value={8}>Smooth 8 FPS</option>
              <option value={0}>Paused (0 FPS)</option>
            </select>
            <button
              type="button"
              onClick={() => void captureFrame()}
              title="Refresh screen"
              aria-label="Refresh screen"
              className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleScreenshotDownload}
              title="Save PNG screenshot"
              aria-label="Save PNG screenshot"
              className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFps((f) => (f === 0 ? 2 : 0))}
              title={fps === 0 ? 'Resume stream' : 'Pause stream'}
              aria-label={fps === 0 ? 'Resume stream' : 'Pause stream'}
              className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {fps === 0 ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              className="px-2.5 py-1 rounded-lg text-xs font-medium text-red-600 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              Disconnect
            </button>
          </div>
        )}
      </div>

      {/* Hardware Frame */}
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
        style={{ width: 356, height: 710, maxWidth: '100%' }}
        className="relative rounded-[32px] p-2.5 bg-slate-900 shadow-xl ring-1 ring-slate-800 select-none shrink-0"
      >
        <div className="relative w-full h-full rounded-[22px] overflow-hidden flex flex-col bg-slate-950">
          {!adb ? (
            /* Cloud / USB Connection Onboarding Inside Device Viewport */
            <div className="flex-1 p-5 flex flex-col justify-between bg-slate-950 text-slate-100 overflow-y-auto thin-scrollbar">
              <div className="space-y-3 pt-2">
                {/* Segmented Switch: Cloud vs USB */}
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
                    Cloud (No Phone)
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
                    USB Cable
                  </button>
                </div>

                {connectMethod === 'cloud' ? (
                  <div className="space-y-3 pt-1">
                    <h2 className="text-base font-display font-semibold">
                      Connect Cloud Android (No Phone Needed)
                    </h2>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Boot a free Android container in <strong>GitHub Codespaces</strong> (60 hrs/mo
                      free, no card) or an Oracle ARM VM and paste its WebSocket bridge URL below.
                    </p>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="cloud-ws-url"
                        className="block text-[11px] font-medium text-slate-300"
                      >
                        Bridge URL (<span className="font-mono">wss://</span>)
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
                        placeholder="wss://your-space-7860.app.github.dev"
                        className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-900 border border-slate-800 text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5 text-[11px] text-slate-300">
                      <div className="font-semibold text-slate-100">Quick Cloud Start:</div>
                      <div>
                        1. Open this repo in <strong>GitHub Codespaces</strong>.
                      </div>
                      <div>
                        2. Run <code className="text-emerald-400">bash cloud-android/start.sh</code>
                      </div>
                      <div>
                        3. Set port <code className="text-emerald-400">7860</code> to{' '}
                        <strong>Public</strong> and paste the URL above.
                      </div>
                      <button
                        type="button"
                        onClick={onOpenCloudGuide}
                        className="text-emerald-400 hover:underline font-medium pt-0.5"
                      >
                        View full free setup &amp; Hugging Face notes →
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    <h2 className="text-base font-display font-semibold">
                      Connect Physical Android via USB
                    </h2>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Mirror and control your Android phone directly over USB from Chrome or Edge,
                      install <span className="font-mono">.apk</span> packages, and drag-and-drop
                      files.
                    </p>

                    <ol className="space-y-2 pt-1 text-xs text-slate-300">
                      <li className="flex gap-2">
                        <span className="font-mono text-emerald-400">1.</span>
                        <span>
                          Enable <strong>Developer Options → USB Debugging</strong> on your phone.
                        </span>
                      </li>
                      <li className="flex gap-2">
                        <span className="font-mono text-emerald-400">2.</span>
                        <span>Plug your phone into this PC via a data USB cable.</span>
                      </li>
                      <li className="flex gap-2">
                        <span className="font-mono text-emerald-400">3.</span>
                        <span>
                          If local <span className="font-mono">adb</span> is running, execute{' '}
                          <span className="font-mono">adb kill-server</span> first.
                        </span>
                      </li>
                    </ol>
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

              <div className="space-y-2 pt-3 pb-1">
                {connectMethod === 'usb' && !webUsbOk && (
                  <div className="p-2.5 rounded-lg bg-amber-950/50 border border-amber-800 text-[11px] text-amber-200">
                    WebUSB is unavailable in this browser. Use desktop Chrome/Edge or switch to
                    Cloud mode.
                  </div>
                )}
                {connectMethod === 'cloud' ? (
                  <button
                    type="button"
                    disabled={connecting || !wsUrl.trim()}
                    onClick={() => onConnectWs(wsUrl)}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                  >
                    <Cloud className="w-4 h-4" />
                    {connecting ? 'Connecting...' : 'Connect to Cloud Android'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={connecting || !webUsbOk}
                    onClick={onConnectUsb}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                  >
                    <Usb className="w-4 h-4" />
                    {connecting ? 'Connecting...' : 'Connect Android via USB'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Live Interactive Device Canvas */}
              <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerUp={(e) => void handlePointerUp(e)}
                  className="max-w-full max-h-full object-contain cursor-pointer touch-none"
                />
                {mirrorError && (
                  <div className="absolute inset-x-3 top-3 p-2.5 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] text-amber-300 text-center">
                    {mirrorError}
                  </div>
                )}
                {dragOver && (
                  <div className="absolute inset-0 z-40 bg-emerald-950/85 backdrop-blur-sm border-2 border-dashed border-emerald-400 flex flex-col items-center justify-center p-6 text-center text-white">
                    <HardDriveUpload className="w-10 h-10 text-emerald-300 mb-2" />
                    <div className="text-sm font-semibold">Drop to Push to Phone</div>
                    <p className="text-xs text-emerald-200 mt-1">
                      .apk files install via PackageManager · files push to /sdcard/Download
                    </p>
                  </div>
                )}
              </div>

              {/* Remote Text Injection Bar */}
              <form
                onSubmit={(e) => void handleSendText(e)}
                className="px-2.5 py-1.5 bg-slate-900 border-t border-slate-800 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Type text to phone..."
                  className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-600"
                />
                <button
                  type="submit"
                  aria-label="Send text to phone"
                  className="p-1.5 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  <Send className="w-3 h-3" />
                </button>
              </form>

              {/* Hardware Navigation & Keybar */}
              <div className="h-10 px-4 bg-slate-950 text-slate-300 border-t border-slate-900 flex items-center justify-between shrink-0">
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

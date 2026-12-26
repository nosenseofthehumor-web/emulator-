import React, { useEffect, useState } from 'react';
import {
  Battery,
  Calculator,
  Camera,
  ChevronLeft,
  Circle,
  FileText,
  FolderOpen,
  HardDriveUpload,
  Image as ImageIcon,
  Lock,
  Moon,
  Music,
  Play,
  Power,
  RotateCw,
  Settings,
  Shield,
  Square,
  Sun,
  Terminal,
  Volume2,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type {
  BuiltInAppId,
  DeviceProfile,
  InstalledApp,
  MemorySettings,
  VirtualFileMeta,
} from '../../types/emulator';
import { ApkRuntimeView } from './apps/ApkRuntimeView';
import { BraveApp } from './apps/brave/BraveApp';
import { CalculatorApp } from './apps/CalculatorApp';
import { FilesApp } from './apps/FilesApp';
import { GalleryApp } from './apps/GalleryApp';
import { MediaPlayerApp } from './apps/MediaPlayerApp';
import { NotesApp } from './apps/NotesApp';
import { PlayStoreApp } from './apps/PlayStoreApp';
import { SettingsApp } from './apps/SettingsApp';
import { TerminalApp } from './apps/TerminalApp';

const WALLPAPER_PATH = '/src/assets/images/android_pixel_wallpaper_1795517621266.jpg';

interface AndroidDeviceFrameProps {
  profile: DeviceProfile;
  profiles: DeviceProfile[];
  onSelectProfile: (id: DeviceProfile['id']) => void;
  landscape: boolean;
  onToggleLandscape: () => void;
  apps: InstalledApp[];
  activeAppId: string | null;
  recentsOpen: boolean;
  onOpenApp: (appId: string, fileContextId?: string | null) => void;
  onGoHome: () => void;
  onToggleRecents: () => void;
  onCloseAppProcess: (appId: string) => void;
  onCloseAllProcesses: () => void;
  files: VirtualFileMeta[];
  pendingFileId: string | null;
  memorySettings: MemorySettings;
  onUpdateMemorySettings: (next: Partial<MemorySettings>) => void;
  onFilesDropped: (fileList: FileList) => void;
  onInstallApkFromVfs: (file: VirtualFileMeta) => void;
  onDownloadToPc: (file: VirtualFileMeta) => void;
  onDeleteFile: (file: VirtualFileMeta) => void;
  onSaveTextFile: (id: string | null, name: string, content: string) => Promise<void>;
  onUninstallApp: (appId: string) => void;
  onClearStorage: () => void;
  onRequestUpload: () => void;
  onInstallSandboxApp?: (app: InstalledApp) => void;
  onVirtualFileSaved?: () => void;
  storageBytes: number;
}

export const AndroidDeviceFrame: React.FC<AndroidDeviceFrameProps> = ({
  profile,
  profiles,
  onSelectProfile,
  landscape,
  onToggleLandscape,
  apps,
  activeAppId,
  recentsOpen,
  onOpenApp,
  onGoHome,
  onToggleRecents,
  onCloseAppProcess,
  onCloseAllProcesses,
  files,
  pendingFileId,
  memorySettings,
  onUpdateMemorySettings,
  onFilesDropped,
  onInstallApkFromVfs,
  onDownloadToPc,
  onDeleteFile,
  onSaveTextFile,
  onUninstallApp,
  onClearStorage,
  onRequestUpload,
  onInstallSandboxApp,
  onVirtualFileSaved,
  storageBytes,
}) => {
  const [screenAsleep, setScreenAsleep] = useState(false);
  const [shadeOpen, setShadeOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(70);
  const [showVolumeHud, setShowVolumeHud] = useState(false);
  const [screenshotToast, setScreenshotToast] = useState(false);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const [wallpaperFailed, setWallpaperFailed] = useState(false);
  const [homeQuery, setHomeQuery] = useState('');
  const [braveVpnActive, setBraveVpnActive] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const activeApp = apps.find((a) => a.id === activeAppId) || null;
  const recentApps = apps.filter((a) => a.state === 'active' || a.state === 'hibernated');

  const frameWidth = landscape
    ? Math.max(profile.width, profile.height)
    : Math.min(profile.width, profile.height);
  const frameHeight = landscape
    ? Math.min(profile.width, profile.height)
    : Math.max(profile.width, profile.height);

  const handleVolumeChange = (delta: number) => {
    setVolumeLevel((v) => Math.max(0, Math.min(100, v + delta)));
    setShowVolumeHud(true);
    setTimeout(() => setShowVolumeHud(false), 1200);
  };

  const handleScreenshot = () => {
    // Capture lightweight summary canvas snapshot to PNG without heavy html2canvas DOM cloning
    const canvas = document.createElement('canvas');
    canvas.width = frameWidth * 2;
    canvas.height = frameHeight * 2;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = memorySettings.androidDarkMode ? '#020617' : '#f8fafc';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = memorySettings.androidDarkMode ? '#e2e8f0' : '#0f172a';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(activeApp ? activeApp.name : 'DroidPocket Home', 40, 80);
      ctx.font = '20px monospace';
      ctx.fillStyle = '#64748b';
      ctx.fillText(`${profile.name} · ${profile.resolutionLabel}`, 40, 120);
      ctx.fillText(`Captured ${new Date().toLocaleString()}`, 40, 155);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `droidpocket_screenshot_${Date.now()}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    }
    setScreenshotToast(true);
    setTimeout(() => setScreenshotToast(false), 1500);
  };

  const renderBuiltInIcon = (builtInId?: BuiltInAppId) => {
    const cls = 'w-5 h-5 text-white';
    switch (builtInId) {
      case 'playstore':
        return <Play className={`${cls} fill-white`} />;
      case 'files':
        return <FolderOpen className={cls} />;
      case 'gallery':
        return <ImageIcon className={cls} />;
      case 'media':
        return <Music className={cls} />;
      case 'notes':
        return <FileText className={cls} />;
      case 'browser':
        return <Shield className={cls} />;
      case 'calculator':
        return <Calculator className={cls} />;
      case 'terminal':
        return <Terminal className={cls} />;
      case 'settings':
        return <Settings className={cls} />;
      default:
        return <Zap className={cls} />;
    }
  };

  const openBuiltInFromFiles = (file: VirtualFileMeta, targetApp: BuiltInAppId) => {
    const target = apps.find((a) => a.builtInId === targetApp);
    if (target) {
      onOpenApp(target.id, file.id);
    }
  };

  const renderActiveAppBody = () => {
    if (!activeApp) return null;
    if (activeApp.kind === 'apk') {
      return <ApkRuntimeView app={activeApp} dark={memorySettings.androidDarkMode} />;
    }
    switch (activeApp.builtInId) {
      case 'playstore':
        return (
          <PlayStoreApp
            dark={memorySettings.androidDarkMode}
            apps={apps}
            onInstallApp={(app) => {
              onInstallSandboxApp?.(app);
            }}
            onOpenApp={(id) => onOpenApp(id)}
            onRequestApkUpload={onRequestUpload}
          />
        );
      case 'files':
        return (
          <FilesApp
            files={files}
            dark={memorySettings.androidDarkMode}
            onOpenFileInApp={openBuiltInFromFiles}
            onInstallApkFromVfs={onInstallApkFromVfs}
            onDownloadToPc={onDownloadToPc}
            onDeleteFile={onDeleteFile}
            onRequestUpload={onRequestUpload}
          />
        );
      case 'gallery':
        return (
          <GalleryApp
            files={files}
            dark={memorySettings.androidDarkMode}
            initialFileId={pendingFileId}
            onDownloadToPc={onDownloadToPc}
          />
        );
      case 'media':
        return (
          <MediaPlayerApp
            files={files}
            dark={memorySettings.androidDarkMode}
            initialFileId={pendingFileId}
          />
        );
      case 'notes':
        return (
          <NotesApp
            files={files}
            dark={memorySettings.androidDarkMode}
            initialFileId={pendingFileId}
            onSaveTextFile={onSaveTextFile}
          />
        );
      case 'calculator':
        return <CalculatorApp dark={memorySettings.androidDarkMode} />;
      case 'terminal':
        return (
          <TerminalApp
            files={files}
            apps={apps}
            memorySettings={memorySettings}
            deviceName={profile.name}
            androidVersion={profile.androidVersion}
          />
        );
      case 'browser':
        return (
          <BraveApp
            dark={memorySettings.androidDarkMode}
            onVirtualFileSaved={onVirtualFileSaved}
          />
        );
      case 'settings':
        return (
          <SettingsApp
            memorySettings={memorySettings}
            onUpdateMemorySettings={onUpdateMemorySettings}
            apps={apps}
            storageBytes={storageBytes}
            onUninstallApp={onUninstallApp}
            onClearStorage={onClearStorage}
          />
        );
      default:
        return null;
    }
  };

  const filteredHomeApps = apps.filter(
    (a) =>
      !homeQuery.trim() ||
      a.name.toLowerCase().includes(homeQuery.toLowerCase()) ||
      a.packageName.toLowerCase().includes(homeQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col items-center">
      {/* Hardware Control Strip */}
      <div className="w-full flex flex-wrap items-center justify-between gap-3 mb-4 px-1">
        <div className="flex items-center gap-2">
          <label htmlFor="device-profile-select" className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Device
          </label>
          <select
            id="device-profile-select"
            value={profile.id}
            onChange={(e) => onSelectProfile(e.target.value as DeviceProfile['id'])}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.resolutionLabel})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleLandscape}
            title="Rotate device"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5" />
            {landscape ? 'Portrait' : 'Landscape'}
          </button>
          <button
            type="button"
            onClick={() => handleVolumeChange(-10)}
            title="Volume down"
            aria-label="Volume down"
            className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Volume2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleScreenshot}
            title="Capture screenshot"
            aria-label="Capture screenshot"
            className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setScreenAsleep((s) => !s)}
            title={screenAsleep ? 'Wake device' : 'Sleep device'}
            aria-label={screenAsleep ? 'Wake device' : 'Sleep device'}
            className={`p-1.5 rounded-lg border transition-colors ${
              screenAsleep
                ? 'bg-amber-600 border-amber-600 text-white'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Virtual Device Hardware Bezel */}
      <div
        onDragOver={(e) => {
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
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            onFilesDropped(e.dataTransfer.files);
          }
        }}
        style={{
          width: frameWidth,
          height: frameHeight,
          maxWidth: '100%',
        }}
        className="relative rounded-[32px] p-2.5 bg-slate-900 shadow-xl ring-1 ring-slate-800 transition-[width,height] duration-200 select-none shrink-0"
      >
        {/* Inner Display */}
        <div className="relative w-full h-full rounded-[22px] overflow-hidden flex flex-col bg-slate-950">
          {/* Sleep / Wake Overlay */}
          {screenAsleep ? (
            <button
              type="button"
              onClick={() => setScreenAsleep(false)}
              className="w-full h-full bg-black flex flex-col items-center justify-center text-slate-400 gap-2 cursor-pointer"
            >
              <div className="text-3xl font-display font-semibold tabular-nums text-slate-200">
                {clockText}
              </div>
              <div className="text-xs text-slate-500">Screen suspended · Tap to wake</div>
            </button>
          ) : (
            <>
              {/* Android Status Bar */}
              <div
                onClick={() => setShadeOpen((s) => !s)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && setShadeOpen((s) => !s)}
                className={`h-7 px-4 flex items-center justify-between text-[11px] font-medium cursor-pointer shrink-0 z-20 ${
                  activeApp
                    ? memorySettings.androidDarkMode
                      ? 'bg-slate-950 text-slate-200 border-b border-slate-900'
                      : 'bg-white text-slate-800 border-b border-slate-100'
                    : 'bg-slate-900/60 text-white backdrop-blur-sm'
                }`}
              >
                <span className="tabular-nums font-semibold">{clockText}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono opacity-80">
                    {memorySettings.ecoRenderMode ? 'ECO' : 'STD'}
                  </span>
                  {braveVpnActive && (
                    <span className="flex items-center gap-0.5 text-[9px] font-semibold" title="Brave VPN connected">
                      <Lock className="w-2.5 h-2.5" />
                      VPN
                    </span>
                  )}
                  <Wifi className="w-3 h-3" />
                  <div className="flex items-center gap-0.5 tabular-nums">
                    <Battery className="w-3.5 h-3.5" />
                    <span className="text-[10px]">94%</span>
                  </div>
                </div>
              </div>

              {/* Quick Settings Shade */}
              {shadeOpen && (
                <div className="absolute top-7 inset-x-0 z-30 bg-slate-900/95 text-slate-100 p-3.5 border-b border-slate-800 backdrop-blur-md">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-semibold">Quick Settings</span>
                    <button
                      type="button"
                      onClick={() => setShadeOpen(false)}
                      className="text-slate-400 hover:text-white"
                      aria-label="Close quick settings"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMemorySettings({
                          androidDarkMode: !memorySettings.androidDarkMode,
                        })
                      }
                      className={`p-2 rounded-lg border flex items-center gap-2 ${
                        memorySettings.androidDarkMode
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-200'
                      }`}
                    >
                      {memorySettings.androidDarkMode ? (
                        <Moon className="w-3.5 h-3.5" />
                      ) : (
                        <Sun className="w-3.5 h-3.5" />
                      )}
                      <span>Dark Theme</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMemorySettings({
                          autoHibernate: !memorySettings.autoHibernate,
                        })
                      }
                      className={`p-2 rounded-lg border flex items-center gap-2 ${
                        memorySettings.autoHibernate
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-200'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>RAM Saver</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Screen Main Viewport */}
              <div className="relative flex-1 overflow-hidden">
                {recentsOpen ? (
                  /* Android Recents / Hibernation Manager */
                  <div className="h-full bg-slate-900/95 text-slate-100 flex flex-col p-3.5">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h3 className="text-xs font-semibold">Recent Apps</h3>
                        <p className="text-[11px] text-slate-400">
                          Hibernated apps keep 0 MB DOM overhead
                        </p>
                      </div>
                      {recentApps.length > 0 && (
                        <button
                          type="button"
                          onClick={onCloseAllProcesses}
                          className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200"
                        >
                          Clear all
                        </button>
                      )}
                    </div>

                    {recentApps.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-400">
                        <p className="text-xs font-medium">No background snapshots</p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          Launch an app from Home to manage its process state here.
                        </p>
                      </div>
                    ) : (
                      <div className="flex-1 overflow-y-auto thin-scrollbar space-y-2">
                        {recentApps.map((app) => (
                          <div
                            key={app.id}
                            className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenApp(app.id)}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                            >
                              {app.iconDataUrl ? (
                                <img
                                  src={app.iconDataUrl}
                                  alt={app.name}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-lg object-cover shrink-0"
                                />
                              ) : (
                                <div
                                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                                  style={{ backgroundColor: app.iconBg }}
                                >
                                  {renderBuiltInIcon(app.builtInId)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-xs font-medium truncate">{app.name}</div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {app.state === 'active'
                                    ? `Active · ${app.estimatedRamMb} MB`
                                    : 'Hibernated · 0 MB DOM'}
                                </div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => onCloseAppProcess(app.id)}
                              aria-label={`Close ${app.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-700 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : activeApp ? (
                  /* Single Mounted Active App */
                  <div className="h-full w-full">{renderActiveAppBody()}</div>
                ) : (
                  /* Android Home Launcher */
                  <div className="relative h-full w-full flex flex-col justify-between p-4 overflow-hidden">
                    {/* Wallpaper Layer with CSS Fallback */}
                    <div
                      className="absolute inset-0 bg-gradient-to-br from-slate-200 via-emerald-50 to-slate-300"
                      aria-hidden="true"
                    />
                    {!wallpaperFailed && (
                      <img
                        src={WALLPAPER_PATH}
                        alt="Android Wallpaper"
                        referrerPolicy="no-referrer"
                        onError={() => setWallpaperFailed(true)}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    )}
                    <div
                      className={`absolute inset-0 ${
                        memorySettings.androidDarkMode ? 'bg-slate-950/45' : 'bg-slate-900/15'
                      }`}
                    />

                    {/* Home Screen Content */}
                    <div className="relative z-10 flex flex-col h-full justify-between">
                      <div>
                        {/* At-a-glance widget */}
                        <div className="mt-1 mb-3 px-1 text-white drop-shadow-sm">
                          <div className="text-2xl font-display font-semibold tabular-nums leading-tight">
                            {clockText}
                          </div>
                          <div className="text-[11px] text-white/90">
                            {new Date().toLocaleDateString([], {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                            })}{' '}
                            · {profile.androidVersion}
                          </div>
                        </div>

                        {/* Quick App Filter */}
                        <input
                          type="text"
                          value={homeQuery}
                          onChange={(e) => setHomeQuery(e.target.value)}
                          placeholder="Search apps or drop APK..."
                          className="w-full px-3 py-1.5 rounded-xl text-xs bg-white/90 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 outline-none shadow-sm border border-white/40"
                        />
                      </div>

                      {/* App Icon Grid */}
                      <div className="my-auto py-3 overflow-y-auto thin-scrollbar max-h-[70%]">
                        <div
                          className={`grid gap-y-3.5 gap-x-2 ${
                            landscape ? 'grid-cols-6' : 'grid-cols-4'
                          }`}
                        >
                          {filteredHomeApps.map((app) => (
                            <button
                              key={app.id}
                              type="button"
                              onClick={() => onOpenApp(app.id)}
                              className="flex flex-col items-center gap-1 group focus-visible:outline-none"
                            >
                              <div className="relative">
                                {app.iconDataUrl ? (
                                  <img
                                    src={app.iconDataUrl}
                                    alt={app.name}
                                    referrerPolicy="no-referrer"
                                    className="w-11 h-11 rounded-2xl object-cover shadow-md group-hover:scale-105 transition-transform"
                                  />
                                ) : (
                                  <div
                                    className="w-11 h-11 rounded-2xl flex items-center justify-center shadow-md group-hover:scale-105 transition-transform"
                                    style={{ backgroundColor: app.iconBg }}
                                  >
                                    {app.kind === 'apk' ? (
                                      <span className="text-xs font-bold text-white">
                                        {app.name.slice(0, 2).toUpperCase()}
                                      </span>
                                    ) : (
                                      renderBuiltInIcon(app.builtInId)
                                    )}
                                  </div>
                                )}
                              </div>
                              <span className="text-[11px] font-medium text-white drop-shadow text-center leading-tight max-w-[68px] truncate">
                                {app.name}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Bottom Drop Hint */}
                      <div className="text-center text-[10px] text-white/90 bg-slate-950/35 backdrop-blur-sm rounded-lg py-1 px-2">
                        Drag &amp; drop PC files or .apk packages anywhere onto screen
                      </div>
                    </div>
                  </div>
                )}

                {/* Volume HUD Toast */}
                {showVolumeHud && (
                  <div className="absolute top-4 right-3 z-30 bg-slate-900/90 text-white px-2.5 py-1.5 rounded-lg text-[11px] font-mono border border-slate-700">
                    Vol {volumeLevel}%
                  </div>
                )}

                {/* Screenshot Toast */}
                {screenshotToast && (
                  <div className="absolute bottom-3 inset-x-4 z-30 bg-slate-900/95 text-white px-3 py-1.5 rounded-lg text-xs text-center border border-slate-700">
                    Screenshot saved to PC
                  </div>
                )}

                {/* Drag-and-Drop Overlay */}
                {dragOver && (
                  <div className="absolute inset-0 z-40 bg-emerald-950/85 backdrop-blur-sm border-2 border-dashed border-emerald-400 flex flex-col items-center justify-center p-6 text-center text-white">
                    <HardDriveUpload className="w-10 h-10 text-emerald-300 mb-2" />
                    <div className="text-sm font-semibold">Drop to Transfer to Android</div>
                    <p className="text-xs text-emerald-200 mt-1">
                      .apk files install automatically · media &amp; docs save to /sdcard
                    </p>
                  </div>
                )}
              </div>

              {/* Android Navigation Bar */}
              <div
                className={`h-9 px-8 flex items-center justify-between shrink-0 border-t ${
                  memorySettings.androidDarkMode || !activeApp
                    ? 'bg-slate-950 text-slate-300 border-slate-900'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (shadeOpen) setShadeOpen(false);
                    else if (recentsOpen) onToggleRecents();
                    else onGoHome();
                  }}
                  aria-label="Back"
                  className="p-2 rounded-lg hover:bg-slate-500/15 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShadeOpen(false);
                    onGoHome();
                  }}
                  aria-label="Home"
                  className="p-2 rounded-lg hover:bg-slate-500/15 transition-colors"
                >
                  <Circle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShadeOpen(false);
                    onToggleRecents();
                  }}
                  aria-label="Recents"
                  className="p-2 rounded-lg hover:bg-slate-500/15 transition-colors"
                >
                  <Square className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

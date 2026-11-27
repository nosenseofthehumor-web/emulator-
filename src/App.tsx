import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Adb } from '@yume-chan/adb';
import { Moon, PackagePlus, Sun, Usb } from 'lucide-react';
import { AndroidDeviceFrame } from './components/android/AndroidDeviceFrame';
import { WebAdbScreenPanel } from './components/webadb/WebAdbScreenPanel';
import { WebAdbWorkbench } from './components/webadb/WebAdbWorkbench';
import { AppLibraryView } from './components/workbench/AppLibraryView';
import { MemoryInspector } from './components/workbench/MemoryInspector';
import { TransferWorkbench } from './components/workbench/TransferWorkbench';
import { VercelDeployView } from './components/workbench/VercelDeployView';
import {
  DEVICE_PROFILES,
  type DeviceProfileId,
  type InstalledApp,
  type MemorySettings,
  type TopNavSection,
  type TransferNotice,
  type VirtualFileMeta,
  type WorkbenchTab,
} from './types/emulator';
import { parseApkFile } from './utils/apkParser';
import { SYSTEM_APPS } from './utils/systemApps';
import {
  clearAllVirtualFiles,
  deleteVirtualFile,
  downloadVirtualFileToPc,
  formatBytes,
  getVirtualFileBlob,
  listVirtualFilesMeta,
  saveFileToVirtualFs,
  seedInitialVirtualFilesIfEmpty,
  updateVirtualFileText,
} from './utils/virtualFs';
import {
  type ConnectedDeviceInfo,
  connectRemoteWsAdb,
  connectWebAdbDevice,
  installApkOnDevice,
  launchPackageOnDevice,
  pushFileToDevice,
} from './utils/webAdb';

const STORAGE_SETTINGS_KEY = 'droidpocket_settings_v1';
const STORAGE_APKS_KEY = 'droidpocket_user_apks_v1';

const DEFAULT_MEMORY_SETTINGS: MemorySettings = {
  ramLimitMb: 1024,
  autoHibernate: true,
  ecoRenderMode: false,
  androidDarkMode: false,
};

function loadInitialMemorySettings(): MemorySettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_MEMORY_SETTINGS;
    return { ...DEFAULT_MEMORY_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_MEMORY_SETTINGS;
  }
}

function loadSavedUserApks(): InstalledApp[] {
  try {
    const raw = localStorage.getItem(STORAGE_APKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as InstalledApp[];
    return parsed.map((a) => ({ ...a, state: 'stopped' }));
  } catch {
    return [];
  }
}

export default function App() {
  const [navSection, setNavSection] = useState<TopNavSection>('emulator');
  const [runtimeMode, setRuntimeMode] = useState<'webadb' | 'sandbox'>('webadb');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('transfers');
  const [studioDark, setStudioDark] = useState(false);

  // Real WebUSB ADB Connection State
  const [adb, setAdb] = useState<Adb | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<ConnectedDeviceInfo | null>(null);
  const [adbConnecting, setAdbConnecting] = useState(false);
  const [adbStep, setAdbStep] = useState('');
  const [adbError, setAdbError] = useState<string | null>(null);
  const [adbRefreshTick, setAdbRefreshTick] = useState(0);

  // Offline Sandbox State
  const [profileId, setProfileId] = useState<DeviceProfileId>('pixel-go');
  const [landscape, setLandscape] = useState(false);
  const [memorySettings, setMemorySettings] = useState<MemorySettings>(loadInitialMemorySettings);
  const [apps, setApps] = useState<InstalledApp[]>(() => [...SYSTEM_APPS, ...loadSavedUserApks()]);
  const [activeAppId, setActiveAppId] = useState<string | null>(null);
  const [recentsOpen, setRecentsOpen] = useState(false);
  const [pendingFileId, setPendingFileId] = useState<string | null>(null);
  const [inspectedApkId, setInspectedApkId] = useState<string | null>(null);

  const [files, setFiles] = useState<VirtualFileMeta[]>([]);
  const [notice, setNotice] = useState<TransferNotice | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const apkInputRef = useRef<HTMLInputElement | null>(null);

  const currentProfile = useMemo(
    () => DEVICE_PROFILES.find((p) => p.id === profileId) || DEVICE_PROFILES[0],
    [profileId]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (studioDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [studioDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(memorySettings));
    } catch {
      // Ignore quota errors
    }
  }, [memorySettings]);

  useEffect(() => {
    try {
      const userApks = apps.filter((a) => a.kind === 'apk');
      localStorage.setItem(STORAGE_APKS_KEY, JSON.stringify(userApks));
    } catch {
      // Ignore quota errors
    }
  }, [apps]);

  const refreshFiles = useCallback(async () => {
    const list = await listVirtualFilesMeta();
    setFiles(list);
  }, []);

  useEffect(() => {
    seedInitialVirtualFilesIfEmpty().then(refreshFiles);
  }, [refreshFiles]);

  const showNotice = useCallback(
    (title: string, detail: string, kind: TransferNotice['kind'] = 'success') => {
      setNotice({
        id: String(Date.now()),
        title,
        detail,
        kind,
        timestamp: Date.now(),
      });
    },
    []
  );

  const handleConnectUsb = useCallback(async () => {
    setAdbConnecting(true);
    setAdbError(null);
    setAdbStep('Requesting USB device permission...');
    try {
      const result = await connectWebAdbDevice((step) => setAdbStep(step));
      setAdb(result.adb);
      setDeviceInfo(result.info);
      setRuntimeMode('webadb');
      setNavSection('emulator');
      showNotice(
        `Connected ${result.info.model}`,
        `Android ${result.info.androidVersion} · ${result.info.serial}`,
        'success'
      );
      void result.adb.disconnected.then(() => {
        setAdb(null);
        setDeviceInfo(null);
        showNotice('USB Disconnected', 'Android device was unplugged.', 'info');
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect via WebUSB.';
      setAdbError(msg);
      showNotice('USB Connection Failed', msg, 'error');
    } finally {
      setAdbConnecting(false);
      setAdbStep('');
    }
  }, [showNotice]);

  const handleConnectWs = useCallback(
    async (wsUrl: string) => {
      setAdbConnecting(true);
      setAdbError(null);
      setAdbStep('Connecting to Cloud Android bridge...');
      try {
        const result = await connectRemoteWsAdb(wsUrl, (step) => setAdbStep(step));
        setAdb(result.adb);
        setDeviceInfo(result.info);
        setRuntimeMode('webadb');
        setNavSection('emulator');
        showNotice(
          `Connected ${result.info.model}`,
          `Cloud ADB · Android ${result.info.androidVersion}`,
          'success'
        );
        void result.adb.disconnected.then(() => {
          setAdb(null);
          setDeviceInfo(null);
          showNotice('Cloud Disconnected', 'Remote ADB session closed.', 'info');
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to connect to WebSocket bridge.';
        setAdbError(msg);
        showNotice('Cloud Connection Failed', msg, 'error');
      } finally {
        setAdbConnecting(false);
        setAdbStep('');
      }
    },
    [showNotice]
  );

  const handleDisconnectUsb = useCallback(async () => {
    if (adb) {
      try {
        await adb.close();
      } catch {
        // Ignore close error
      }
    }
    setAdb(null);
    setDeviceInfo(null);
    showNotice('Disconnected', 'Closed ADB session.', 'info');
  }, [adb, showNotice]);

  const storageBytes = useMemo(() => files.reduce((sum, f) => sum + f.size, 0), [files]);

  const handleOpenApp = useCallback(
    (appId: string, fileContextId: string | null = null) => {
      setRecentsOpen(false);
      setPendingFileId(fileContextId);
      setActiveAppId(appId);
      setApps((prev) =>
        prev.map((app) => {
          if (app.id === appId) {
            return { ...app, state: 'active', lastUsedAt: Date.now() };
          }
          if (app.state === 'active') {
            return { ...app, state: 'hibernated' };
          }
          return app;
        })
      );
      const target = apps.find((a) => a.id === appId);
      if (target?.kind === 'apk') {
        setInspectedApkId(target.id);
      }
      if (navSection === 'library' || navSection === 'deploy') {
        setNavSection('emulator');
      }
    },
    [apps, navSection]
  );

  const handleGoHome = useCallback(() => {
    setRecentsOpen(false);
    setPendingFileId(null);
    setActiveAppId(null);
    setApps((prev) =>
      prev.map((app) => (app.state === 'active' ? { ...app, state: 'hibernated' } : app))
    );
  }, []);

  const handleHibernateApp = useCallback((appId: string) => {
    setActiveAppId((cur) => (cur === appId ? null : cur));
    setApps((prev) =>
      prev.map((a) => (a.id === appId ? { ...a, state: 'hibernated' } : a))
    );
  }, []);

  const handleStopApp = useCallback((appId: string) => {
    setActiveAppId((cur) => (cur === appId ? null : cur));
    setApps((prev) =>
      prev.map((a) => (a.id === appId ? { ...a, state: 'stopped' } : a))
    );
  }, []);

  const handleCloseAllProcesses = useCallback(() => {
    setActiveAppId(null);
    setRecentsOpen(false);
    setApps((prev) => prev.map((a) => ({ ...a, state: 'stopped' })));
  }, []);

  const handleHibernateAllBackground = useCallback(() => {
    setApps((prev) =>
      prev.map((a) =>
        a.id !== activeAppId && a.state !== 'stopped' ? { ...a, state: 'hibernated' } : a
      )
    );
    showNotice('Memory Freed', 'Background snapshots dehydrated to 0 MB DOM.', 'info');
  }, [activeAppId, showNotice]);

  const installApkFromBlob = useCallback(
    async (blob: File | Blob, fileName: string) => {
      try {
        const { app } = await parseApkFile(blob, fileName);
        setApps((prev) => {
          const withoutDup = prev.filter((a) => a.packageName !== app.packageName);
          return [...withoutDup, app];
        });
        setInspectedApkId(app.id);
        setWorkbenchTab('inspector');
        showNotice(
          `Loaded ${app.name}`,
          `${app.packageName} (${app.apkMetadata?.dexCount ?? 0} DEX, ${app.apkMetadata?.permissions.length ?? 0} permissions)`,
          'success'
        );
        return app;
      } catch (err) {
        showNotice(
          'APK Parse Error',
          err instanceof Error ? err.message : 'Unable to read APK archive.',
          'error'
        );
        return null;
      }
    },
    [showNotice]
  );

  // Unified drag-and-drop handler: pushes/installs to real USB Android when connected, or IndexedDB in sandbox mode
  const handlePushToUsbDevice = useCallback(
    async (fileList: FileList, targetDir = '/sdcard/Download') => {
      if (!adb) return;
      const incoming = Array.from(fileList);
      for (const file of incoming) {
        if (file.name.toLowerCase().endsWith('.apk')) {
          showNotice('Installing APK via USB...', `${file.name} (${formatBytes(file.size)})`, 'info');
          try {
            await installApkOnDevice(adb, file);
            const parsed = await parseApkFile(file, file.name).catch(() => null);
            if (parsed?.app.packageName) {
              await launchPackageOnDevice(adb, parsed.app.packageName).catch(() => '');
              showNotice(
                `Installed & Launched ${parsed.app.name}`,
                `${parsed.app.packageName} on ${deviceInfo?.model || 'Android'}`,
                'success'
              );
            } else {
              showNotice('APK Installed', `${file.name} installed on connected phone.`, 'success');
            }
          } catch (err) {
            showNotice(
              'APK Install Failed',
              err instanceof Error ? err.message : 'PackageManager rejected APK.',
              'error'
            );
          }
        } else {
          const dest = `${targetDir.replace(/\/+$/, '')}/${file.name}`;
          showNotice('Transferring via USB...', dest, 'info');
          try {
            await pushFileToDevice(adb, file, dest);
            showNotice('File Pushed to Phone', `${dest} (${formatBytes(file.size)})`, 'success');
          } catch (err) {
            showNotice(
              'Transfer Failed',
              err instanceof Error ? err.message : 'Unable to write to device storage.',
              'error'
            );
          }
        }
      }
      setAdbRefreshTick((t) => t + 1);
    },
    [adb, deviceInfo?.model, showNotice]
  );

  const handleFilesDropped = useCallback(
    async (fileList: FileList) => {
      if (runtimeMode === 'webadb' && adb) {
        await handlePushToUsbDevice(fileList, '/sdcard/Download');
        return;
      }

      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;

      let apkCount = 0;
      let fileCount = 0;
      let lastApp: InstalledApp | null = null;

      for (const file of incoming) {
        await saveFileToVirtualFs(file, file.name);
        fileCount++;
        if (file.name.toLowerCase().endsWith('.apk')) {
          const installed = await installApkFromBlob(file, file.name);
          if (installed) {
            apkCount++;
            lastApp = installed;
          }
        }
      }

      await refreshFiles();

      if (apkCount > 0 && lastApp) {
        handleOpenApp(lastApp.id);
      } else {
        showNotice(
          `Transferred ${fileCount} ${fileCount === 1 ? 'file' : 'files'}`,
          `Saved to /sdcard (${formatBytes(incoming.reduce((s, f) => s + f.size, 0))})`,
          'success'
        );
      }
    },
    [adb, handleOpenApp, handlePushToUsbDevice, installApkFromBlob, refreshFiles, runtimeMode, showNotice]
  );

  const handleInstallApkFromVfs = useCallback(
    async (fileMeta: VirtualFileMeta) => {
      const rec = await getVirtualFileBlob(fileMeta.id);
      if (!rec) return;
      const app = await installApkFromBlob(rec.blob, rec.name);
      if (app) handleOpenApp(app.id);
    },
    [handleOpenApp, installApkFromBlob]
  );

  const handleDeleteFile = useCallback(
    async (fileMeta: VirtualFileMeta) => {
      await deleteVirtualFile(fileMeta.id);
      await refreshFiles();
      showNotice('Removed File', `${fileMeta.name} deleted from ${fileMeta.folder}`, 'info');
    },
    [refreshFiles, showNotice]
  );

  const handleSaveTextFile = useCallback(
    async (id: string | null, name: string, textContent: string) => {
      if (id) {
        await updateVirtualFileText(id, textContent);
      } else {
        const blob = new Blob([textContent], { type: 'text/plain' });
        await saveFileToVirtualFs(blob, name, '/sdcard/Documents');
      }
      await refreshFiles();
    },
    [refreshFiles]
  );

  const handleUninstallApp = useCallback(
    (appId: string) => {
      setActiveAppId((cur) => (cur === appId ? null : cur));
      setApps((prev) => prev.filter((a) => a.id !== appId || a.kind === 'system'));
      if (inspectedApkId === appId) setInspectedApkId(null);
      showNotice('App Uninstalled', 'Package removed from sandbox.', 'info');
    },
    [inspectedApkId, showNotice]
  );

  const handleClearStorage = useCallback(async () => {
    await clearAllVirtualFiles();
    await refreshFiles();
    showNotice('Virtual Disk Cleared', 'All /sdcard files removed.', 'info');
  }, [refreshFiles, showNotice]);

  const inspectedApk = useMemo(
    () =>
      apps.find((a) => a.id === inspectedApkId) ||
      apps.find((a) => a.kind === 'apk') ||
      null,
    [apps, inspectedApkId]
  );

  const activeRamMb = useMemo(() => {
    const active = apps
      .filter((a) => a.state === 'active')
      .reduce((sum, a) => sum + a.estimatedRamMb, 0);
    return 64 + active;
  }, [apps]);

  const primaryCtaIsConnect = runtimeMode === 'webadb' && !adb;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleFilesDropped(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={apkInputRef}
        type="file"
        accept=".apk"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleFilesDropped(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Top Bar Contract: Zone 1 (Wordmark) — Zone 2 (4 Nav Links) — Zone 3 (1 Primary CTA) */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-950/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#emulator"
            onClick={(e) => {
              e.preventDefault();
              setNavSection('emulator');
            }}
            className="text-lg font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            DroidPocket
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                ['emulator', 'Device Controller'],
                ['files', 'File Bridge'],
                ['library', 'App Library'],
                ['deploy', 'Cloud & Vercel'],
              ] as const
            ).map(([id, label]) => {
              const active = navSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setNavSection(id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'text-slate-900 dark:text-white border-emerald-600'
                      : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {primaryCtaIsConnect ? (
              <button
                type="button"
                onClick={() => void handleConnectUsb()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Usb className="w-3.5 h-3.5" />
                Connect USB
              </button>
            ) : (
              <button
                type="button"
                onClick={() => apkInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                Install APK
              </button>
            )}
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 px-4 py-2 flex items-center gap-4 overflow-x-auto thin-scrollbar text-xs font-medium">
          {(
            [
              ['emulator', 'Device Controller'],
              ['files', 'File Bridge'],
              ['library', 'App Library'],
              ['deploy', 'Cloud & Vercel'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setNavSection(id)}
              className={`whitespace-nowrap shrink-0 py-0.5 ${
                navSection === id
                  ? 'text-emerald-600 font-semibold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {/* Workspace Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-xl font-display font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {navSection === 'emulator' &&
                (runtimeMode === 'webadb'
                  ? 'Cloud & USB Android Controller'
                  : 'Local WebView Sandbox')}
              {navSection === 'files' && 'Drag-and-Drop PC File Bridge'}
              {navSection === 'library' && 'Android App Library'}
              {navSection === 'deploy' && 'Free Cloud Android & Vercel Guide'}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {runtimeMode === 'webadb' ? (
                <>
                  <span>
                    {adb && deviceInfo
                      ? `${deviceInfo.model} · Android ${deviceInfo.androidVersion}`
                      : 'Cloud / USB Android (Real APKs)'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {adb
                      ? deviceInfo?.transportKind === 'cloud'
                        ? 'Cloud WS Connected'
                        : 'WebUSB Connected'
                      : 'Waiting for Cloud or USB'}
                  </span>
                </>
              ) : (
                <>
                  <span>{currentProfile.name}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {activeRamMb} / {memorySettings.ramLimitMb} MB RAM
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatBytes(storageBytes)} /sdcard</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switcher: Real WebUSB Android vs Local Sandbox */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setRuntimeMode('webadb')}
                className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  runtimeMode === 'webadb'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Cloud / USB (Real APKs)
              </button>
              <button
                type="button"
                onClick={() => setRuntimeMode('sandbox')}
                className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  runtimeMode === 'sandbox'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Local Web Sandbox
              </button>
            </div>

            <button
              type="button"
              onClick={() => setStudioDark((d) => !d)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {studioDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {studioDark ? 'Light Studio' : 'Dark Studio'}
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`mb-6 px-4 py-2.5 rounded-xl border flex items-center justify-between gap-4 text-xs ${
              notice.kind === 'error'
                ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{notice.title}</span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="text-slate-600 dark:text-slate-400 font-mono">{notice.detail}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {navSection === 'deploy' ? (
          <VercelDeployView />
        ) : navSection === 'library' ? (
          <AppLibraryView
            apps={apps}
            onInstallParsedApp={(app) => {
              setApps((prev) => {
                const withoutDup = prev.filter((a) => a.packageName !== app.packageName);
                return [...withoutDup, app];
              });
              setInspectedApkId(app.id);
              setRuntimeMode('sandbox');
              handleOpenApp(app.id);
            }}
            onOpenApp={(id) => {
              setRuntimeMode('sandbox');
              handleOpenApp(id);
            }}
            onUninstallApp={handleUninstallApp}
            onRequestApkUpload={() => apkInputRef.current?.click()}
          />
        ) : runtimeMode === 'webadb' ? (
          /* Real WebUSB ADB Android Controller */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6 flex justify-center">
              <WebAdbScreenPanel
                adb={adb}
                deviceInfo={deviceInfo}
                connecting={adbConnecting}
                connectStep={adbStep}
                connectError={adbError}
                onConnectUsb={() => void handleConnectUsb()}
                onConnectWs={(url) => void handleConnectWs(url)}
                onDisconnect={() => void handleDisconnectUsb()}
                onFilesDropped={(fl) => void handlePushToUsbDevice(fl, '/sdcard/Download')}
                onOpenCloudGuide={() => setNavSection('deploy')}
              />
            </div>

            <div className="lg:col-span-6">
              {adb && deviceInfo ? (
                <WebAdbWorkbench
                  adb={adb}
                  deviceInfo={deviceInfo}
                  onPushFiles={handlePushToUsbDevice}
                  onRequestFileUpload={() => fileInputRef.current?.click()}
                  onRequestApkInstall={() => apkInputRef.current?.click()}
                  refreshTick={adbRefreshTick}
                />
              ) : (
                <div className="space-y-4">
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Run Real Android Apps Without Plugging In a Phone
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      Connect DroidPocket to a free <strong>GitHub Codespaces</strong> Redroid
                      container over <span className="font-mono">wss://</span> (60 hrs/mo free, no
                      phone or credit card needed), or plug in a phone via USB—keeping PC memory
                      under ~50 MB while running real Play Store APKs.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Cloud Android (Codespaces)
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          Run <span className="font-mono">bash cloud-android/start.sh</span> in a
                          free Codespace and paste the <span className="font-mono">wss://</span>{' '}
                          URL on the left.
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Streaming Drag &amp; Drop
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          Drop <span className="font-mono">.apk</span> packages or media files onto
                          the screen to install or sync to <span className="font-mono">/sdcard</span>
                          .
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Still let users inspect local APK manifests or use offline files before plugging in */}
                  <TransferWorkbench
                    files={files}
                    onFilesDropped={handleFilesDropped}
                    onRequestUpload={() => fileInputRef.current?.click()}
                    onOpenFileInPhone={(file, targetApp) => {
                      const app = apps.find((a) => a.builtInId === targetApp);
                      if (app) {
                        setRuntimeMode('sandbox');
                        handleOpenApp(app.id, file.id);
                      }
                    }}
                    onInstallApkFromVfs={handleInstallApkFromVfs}
                    onDownloadToPc={(file) => void downloadVirtualFileToPc(file.id)}
                    onDeleteFile={(file) => void handleDeleteFile(file)}
                  />
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Offline Local WebView Sandbox Mode */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 flex justify-center">
              <AndroidDeviceFrame
                profile={currentProfile}
                profiles={DEVICE_PROFILES}
                onSelectProfile={(id) => {
                  setProfileId(id);
                  const chosen = DEVICE_PROFILES.find((p) => p.id === id);
                  if (chosen) {
                    setMemorySettings((m) => ({
                      ...m,
                      ramLimitMb: chosen.ramCapDefaultMb as 512 | 1024 | 2048,
                    }));
                  }
                }}
                landscape={landscape}
                onToggleLandscape={() => setLandscape((l) => !l)}
                apps={apps}
                activeAppId={activeAppId}
                recentsOpen={recentsOpen}
                onOpenApp={handleOpenApp}
                onGoHome={handleGoHome}
                onToggleRecents={() => setRecentsOpen((r) => !r)}
                onCloseAppProcess={handleStopApp}
                onCloseAllProcesses={handleCloseAllProcesses}
                files={files}
                pendingFileId={pendingFileId}
                memorySettings={memorySettings}
                onUpdateMemorySettings={(next) =>
                  setMemorySettings((prev) => ({ ...prev, ...next }))
                }
                onFilesDropped={handleFilesDropped}
                onInstallApkFromVfs={handleInstallApkFromVfs}
                onDownloadToPc={(file) => void downloadVirtualFileToPc(file.id)}
                onDeleteFile={(file) => void handleDeleteFile(file)}
                onSaveTextFile={handleSaveTextFile}
                onUninstallApp={handleUninstallApp}
                onClearStorage={handleClearStorage}
                onRequestUpload={() => fileInputRef.current?.click()}
                storageBytes={storageBytes}
              />
            </div>

            <div className="lg:col-span-5">
              {navSection === 'files' ? (
                <TransferWorkbench
                  files={files}
                  onFilesDropped={handleFilesDropped}
                  onRequestUpload={() => fileInputRef.current?.click()}
                  onOpenFileInPhone={(file, targetApp) => {
                    const app = apps.find((a) => a.builtInId === targetApp);
                    if (app) handleOpenApp(app.id, file.id);
                  }}
                  onInstallApkFromVfs={handleInstallApkFromVfs}
                  onDownloadToPc={(file) => void downloadVirtualFileToPc(file.id)}
                  onDeleteFile={(file) => void handleDeleteFile(file)}
                  expanded
                />
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    {(
                      [
                        ['transfers', 'File Transfers'],
                        ['memory', 'Memory Saver'],
                        ['inspector', 'APK Inspector'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setWorkbenchTab(id)}
                        className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                          workbenchTab === id
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {workbenchTab === 'transfers' && (
                    <TransferWorkbench
                      files={files}
                      onFilesDropped={handleFilesDropped}
                      onRequestUpload={() => fileInputRef.current?.click()}
                      onOpenFileInPhone={(file, targetApp) => {
                        const app = apps.find((a) => a.builtInId === targetApp);
                        if (app) handleOpenApp(app.id, file.id);
                      }}
                      onInstallApkFromVfs={handleInstallApkFromVfs}
                      onDownloadToPc={(file) => void downloadVirtualFileToPc(file.id)}
                      onDeleteFile={(file) => void handleDeleteFile(file)}
                    />
                  )}

                  {workbenchTab === 'memory' && (
                    <MemoryInspector
                      apps={apps}
                      memorySettings={memorySettings}
                      storageBytes={storageBytes}
                      onUpdateMemorySettings={(next) =>
                        setMemorySettings((prev) => ({ ...prev, ...next }))
                      }
                      onOpenApp={(id) => handleOpenApp(id)}
                      onHibernateApp={handleHibernateApp}
                      onStopApp={handleStopApp}
                      onHibernateAllBackground={handleHibernateAllBackground}
                    />
                  )}

                  {workbenchTab === 'inspector' && (
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                      {!inspectedApk ? (
                        <div className="py-6 text-center space-y-2">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            No APK Inspected Yet
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                            Drop an <span className="font-mono">.apk</span> file onto the phone or
                            visit App Library to inspect its manifest, permissions, and DEX count.
                          </p>
                          <div className="pt-2 flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => apkInputRef.current?.click()}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              Select .apk File
                            </button>
                            <button
                              type="button"
                              onClick={() => setNavSection('library')}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Sample APKs
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {inspectedApk.iconDataUrl ? (
                                <img
                                  src={inspectedApk.iconDataUrl}
                                  alt={inspectedApk.name}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-xl object-cover shrink-0"
                                />
                              ) : (
                                <div
                                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0"
                                  style={{ backgroundColor: inspectedApk.iconBg }}
                                >
                                  {inspectedApk.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">
                                  {inspectedApk.name}
                                </div>
                                <div className="text-xs font-mono text-slate-500 truncate">
                                  {inspectedApk.packageName}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleOpenApp(inspectedApk.id)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 shrink-0"
                            >
                              Launch
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                            <div>
                              <div className="text-[11px] text-slate-500">Version</div>
                              <div className="font-mono font-medium">{inspectedApk.version}</div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-500">Archive Size</div>
                              <div className="font-mono font-medium">
                                {formatBytes(inspectedApk.apkMetadata?.totalSize || 0)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-500">DEX Files</div>
                              <div className="font-mono font-medium">
                                {inspectedApk.apkMetadata?.dexCount ?? 0}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-500">Sandbox Heap</div>
                              <div className="font-mono font-medium">
                                ~{inspectedApk.estimatedRamMb} MB
                              </div>
                            </div>
                          </div>

                          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                            <div className="text-xs font-semibold mb-1.5">
                              Parsed Permissions ({inspectedApk.apkMetadata?.permissions.length ?? 0})
                            </div>
                            {inspectedApk.apkMetadata?.permissions.length ? (
                              <ul className="space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 max-h-36 overflow-y-auto thin-scrollbar">
                                {inspectedApk.apkMetadata.permissions.map((perm) => (
                                  <li key={perm} className="truncate">
                                    {perm}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-slate-500">
                                No elevated permissions declared in AndroidManifest.xml.
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-4 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>DroidPocket · WebUSB Android Controller &amp; File Bridge</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setNavSection('files')}
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              File Bridge
            </button>
            <button
              type="button"
              onClick={() => setNavSection('library')}
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              Sample APKs
            </button>
            <button
              type="button"
              onClick={() => setNavSection('deploy')}
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              Vercel Config
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

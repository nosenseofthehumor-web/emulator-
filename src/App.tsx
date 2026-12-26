import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Adb } from '@yume-chan/adb';
import { Globe, Moon, PackagePlus, Sun, Usb, X } from 'lucide-react';
import { AndroidDeviceFrame } from './components/android/AndroidDeviceFrame';
import { WebAdbScreenPanel } from './components/webadb/WebAdbScreenPanel';
import { SessionCodeGate } from './components/SessionCodeGate';
import { getLocalBridgeUrl } from './utils/localBridge';
import { getActiveCode, setActiveCode } from './utils/sessionCode';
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
  type AutoStopPolicy,
  buildStopWebhookUrl,
  callCodespaceApi,
  type CloudBackendMode,
  loadAutoStopPolicy,
  loadCloudBackendMode,
  mountTabLifecycleTracker,
  saveAutoStopPolicy,
  saveCloudBackendMode,
  sendCodespaceStopBeacon,
  syncBridgeLifecycle,
} from './utils/codespaceLifecycle';
import {
  type ConnectedDeviceInfo,
  connectRemoteWsAdb,
  connectWebAdbDevice,
  DEFAULT_CLOUD_ADB_URL,
  installApkOnDevice,
  isInstallablePackageName,
  isPackageInstalled,
  type LaunchableApp,
  launchApp,
  listDeviceThirdPartyPackages,
  listLaunchableApps,
  probeBridge,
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

  // Real WebUSB / Cloud ADB Connection State
  const [adb, setAdb] = useState<Adb | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<ConnectedDeviceInfo | null>(null);
  const [adbConnecting, setAdbConnecting] = useState(false);
  const [adbStep, setAdbStep] = useState('');
  const [adbError, setAdbError] = useState<string | null>(null);
  const [codespaceState, setCodespaceState] = useState<string | null>(null);
  const [stoppingCloud, setStoppingCloud] = useState(false);
  const [autoStopPolicy, setAutoStopPolicy] = useState<AutoStopPolicy>(loadAutoStopPolicy);
  const [cloudBackendMode, setCloudBackendMode] = useState<CloudBackendMode>(loadCloudBackendMode);
  const [adbRefreshTick, setAdbRefreshTick] = useState(0);
  const [unlocked, setUnlocked] = useState(() => Boolean(getLocalBridgeUrl() || getActiveCode()));
  const [wholeScreen, setWholeScreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const adbRef = useRef<Adb | null>(null);
  const autoStopPolicyRef = useRef<AutoStopPolicy>(autoStopPolicy);
  const cloudBackendModeRef = useRef<CloudBackendMode>(cloudBackendMode);
  const cloudSessionActiveRef = useRef(false);
  const connectAbortRef = useRef(false);

  useEffect(() => {
    adbRef.current = adb;
  }, [adb]);

  useEffect(() => {
    cloudBackendModeRef.current = cloudBackendMode;
    saveCloudBackendMode(cloudBackendMode);
  }, [cloudBackendMode]);

  useEffect(() => {
    autoStopPolicyRef.current = autoStopPolicy;
    saveAutoStopPolicy(autoStopPolicy);
    let savedWs = '';
    let savedKey = '';
    try {
      savedWs = localStorage.getItem('droidpocket_ws_url') || '';
      savedKey = localStorage.getItem('droidpocket_wake_key') || '';
    } catch {
      // Ignore
    }
    if (adb && savedWs && !getLocalBridgeUrl()) {
      void syncBridgeLifecycle(savedWs, savedKey, autoStopPolicy);
    }
  }, [adb, autoStopPolicy]);

  // Use the full screen automatically when a device connects (desktop/laptop only)
  useEffect(() => {
    if (adb) {
      if (window.matchMedia('(min-width: 1024px)').matches) setWholeScreen(true);
    } else {
      setWholeScreen(false);
      setDrawerOpen(false);
    }
  }, [adb]);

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
  const autoConnectRanRef = useRef(false);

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

  useEffect(() => {
    if (!notice || notice.kind === 'error') return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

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
        setWholeScreen(false);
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
      connectAbortRef.current = false;
      let targetUrl = wsUrl.trim();
      if (targetUrl && !getLocalBridgeUrl()) {
        try {
          localStorage.setItem('droidpocket_ws_url', targetUrl);
        } catch {
          // Ignore
        }
      }

      let wakeKey = '';
      try {
        wakeKey = (localStorage.getItem('droidpocket_wake_key') || '').trim();
      } catch {
        // Ignore
      }

      setAdbConnecting(true);
      setAdbError(null);
      setAdbStep('Checking cloud emulator status...');

      const backend = cloudBackendModeRef.current;
      const getStopHook = () =>
        autoStopPolicyRef.current !== 'manual'
          ? buildStopWebhookUrl(wakeKey, backend)
          : '';

      const onConnected = (
        result: Awaited<ReturnType<typeof connectRemoteWsAdb>>,
        connectedUrl: string
      ) => {
        cloudSessionActiveRef.current = !getLocalBridgeUrl();
        setCodespaceState('Available');
        setAdb(result.adb);
        setDeviceInfo(result.info);
        setRuntimeMode('webadb');
        setNavSection('emulator');
        setWholeScreen(true);
        if (!getLocalBridgeUrl()) void syncBridgeLifecycle(connectedUrl, wakeKey, autoStopPolicyRef.current, {
          action: 'cancel-stop',
          backend,
        });
        showNotice(
          `Connected ${result.info.model}`,
          `Android ${result.info.androidVersion}`,
          'success'
        );
        void result.adb.disconnected.then(() => {
          setAdb(null);
          setDeviceInfo(null);
          setWholeScreen(false);
          showNotice('Disconnected', 'Cloud ADB session closed.', 'info');
        });
      };

      try {
        // A local launcher never calls cloud lifecycle APIs or sends its bridge
        // token as a wake key. Failure stays local; no fallback runner is started.
        const localUrl = getLocalBridgeUrl();
        if (localUrl) {
          setAdbStep('Connecting to Android on this PC...');
          try {
            const result = await connectRemoteWsAdb(localUrl, setAdbStep, '');
            onConnected(result, localUrl);
            setCodespaceState('Local PC · Connected');
          } catch {
            setAdbError('Could not connect to Android on this PC. Keep the DroidPocket PowerShell window open and allow local network access if your browser asks.');
          }
          return;
        }
        // 1) Query Vercel Cloud lifecycle status first (~200ms) so stopped Codespaces or GitHub Actions
        //    runners start immediately without waiting 10s on a closed WebSocket!
        let lifecycleConfigured = false;
        let currentCsState = '';
        let resolvedBackend: 'actions' | 'codespaces' | undefined;
        const statusRes = await callCodespaceApi('status', wakeKey, backend).catch(() => null);
        if (statusRes && statusRes.data.ok) {
          lifecycleConfigured = true;
          cloudSessionActiveRef.current = true;
          currentCsState = statusRes.data.state || '';
          resolvedBackend = statusRes.data.backend;
          if (
            statusRes.data.backendOverride &&
            statusRes.data.backendOverride !== cloudBackendModeRef.current
          ) {
            cloudBackendModeRef.current = statusRes.data.backendOverride;
            setCloudBackendMode(statusRes.data.backendOverride);
          }
          setCodespaceState(
            resolvedBackend === 'actions'
              ? `Actions · ${statusRes.data.progress?.label || currentCsState || 'Idle'}`
              : currentCsState || null
          );
          if (
            statusRes.data.defaultBridgeUrl &&
            (!targetUrl || resolvedBackend === 'actions')
          ) {
            targetUrl = statusRes.data.defaultBridgeUrl;
            try {
              localStorage.setItem('droidpocket_ws_url', targetUrl);
            } catch {
              // Ignore
            }
          }
        } else if (statusRes?.httpStatus === 401 && wakeKey) {
          setAdbError('Wake key was rejected. Check that it matches WAKE_SECRET in Vercel.');
          return;
        }

        // 2) If already Available (or external direct bridge like Oracle 24/7 / Local PC), connect immediately
        let initialConnectErr = '';
        if (targetUrl && (!lifecycleConfigured || currentCsState === 'Available')) {
          try {
            const res = await connectRemoteWsAdb(
              targetUrl,
              (step) => setAdbStep(step),
              getStopHook()
            );
            onConnected(res, targetUrl);
            return;
          } catch (err) {
            initialConnectErr = err instanceof Error ? err.message : String(err);
            if (!lifecycleConfigured && !wakeKey) {
              setAdbError(initialConnectErr);
              return;
            }
          }
        }

        if (!lifecycleConfigured && !wakeKey) {
          setAdbError(
            initialConnectErr ||
              'Enter your Wake Key (for auto-starting GitHub Actions / Codespaces) or paste a Bridge URL.'
          );
          return;
        }

        // 3) Auto-start GitHub Actions Android 16 runner or GitHub Codespace
        cloudSessionActiveRef.current = true;
        setAdbStep('Auto-starting your free cloud Android 16 VM...');
        const startedAt = Date.now();
        const deadline = startedAt + 12 * 60_000;
        let needsStartCall = currentCsState !== 'Available';

        while (Date.now() < deadline && !connectAbortRef.current) {
          const pollAction = needsStartCall ? 'start' : 'status';
          const wakeRes = await callCodespaceApi(pollAction, wakeKey, backend).catch(() => null);
          if (wakeRes) {
            if (!wakeRes.data.ok) {
              setAdbError(
                wakeRes.httpStatus === 401
                  ? 'Wake key was rejected. Check that it matches WAKE_SECRET in Vercel.'
                  : wakeRes.data.message || `Could not start cloud VM (${wakeRes.httpStatus}).`
              );
              return;
            }
            currentCsState = wakeRes.data.state || 'Starting';
            resolvedBackend = wakeRes.data.backend || resolvedBackend;
            setCodespaceState(
              resolvedBackend === 'actions'
                ? `Actions · ${currentCsState}`
                : currentCsState
            );
            if (
              wakeRes.data.defaultBridgeUrl &&
              (!targetUrl || resolvedBackend === 'actions')
            ) {
              targetUrl = wakeRes.data.defaultBridgeUrl;
              try {
                localStorage.setItem('droidpocket_ws_url', targetUrl);
              } catch {
                // Ignore
              }
            }
            needsStartCall = currentCsState === 'ShuttingDown' || currentCsState === 'Shutdown';
          }

          const readyToProbeWs =
            Boolean(targetUrl) &&
            currentCsState !== 'ShuttingDown' &&
            (resolvedBackend !== 'actions' || currentCsState === 'Available');

          if (readyToProbeWs) {
            try {
              const res = await connectRemoteWsAdb(targetUrl, () => {}, getStopHook());
              onConnected(res, targetUrl);
              return;
            } catch (retryErr) {
              initialConnectErr =
                retryErr instanceof Error ? retryErr.message : String(retryErr);
            }
          }

          const secs = Math.round((Date.now() - startedAt) / 1000);
          const mm = Math.floor(secs / 60);
          const ss = String(secs % 60).padStart(2, '0');
          const label =
            resolvedBackend === 'actions' ? 'GitHub Actions 4-Core KVM' : 'Codespace';
          setAdbStep(`Booting Android 16 on ${label} (${currentCsState || 'Starting'})... ${mm}:${ss}`);
          await new Promise((r) => setTimeout(r, 2_500));
        }

        if (!connectAbortRef.current) {
          setAdbError(
            `Cloud emulator did not come online in time. Last error: ${initialConnectErr || 'timeout'}.`
          );
        }
      } finally {
        setAdbConnecting(false);
        setAdbStep('');
      }
    },
    [showNotice]
  );

  // Auto-start when opening the Vercel website
  useEffect(() => {
    // Cloud sessions need their code. Token-authenticated local links connect directly.
    if (!unlocked) return;
    if (autoConnectRanRef.current) return;
    autoConnectRanRef.current = true;
    if (runtimeMode !== 'webadb' || navSection !== 'emulator') return;
    const localUrl = getLocalBridgeUrl();
    if (localUrl) {
      void handleConnectWs(localUrl);
      return;
    }
    let savedUrl = DEFAULT_CLOUD_ADB_URL;
    let savedWake = '';
    try {
      const s = localStorage.getItem('droidpocket_ws_url');
      if (s && s.trim()) savedUrl = s.trim();
      savedWake = (localStorage.getItem('droidpocket_wake_key') || '').trim();
    } catch {
      // Ignore
    }
    // 'connected' = a live tunnel was found and dialled; 'idle' = the API is
    // configured but this session has no runner yet (so one must be started);
    // 'failed' = the API could not be reached at all.
    const discover = async (): Promise<'connected' | 'idle' | 'failed'> => {
      try {
        const res = await callCodespaceApi('status', savedWake, cloudBackendModeRef.current);
        if (res.data.ok && res.data.defaultBridgeUrl) {
          void handleConnectWs(res.data.defaultBridgeUrl);
          return 'connected';
        }
        if (res.data.ok && res.data.configured) return 'idle';
      } catch {
        // Ignore and fall through
      }
      return 'failed';
    };

    // A session with no runner of its own reports no URL, which is correct — but
    // it also means nothing to dial. Starting is the job of handleConnectWs(''),
    // which dispatches the runner and then polls it with visible progress.
    const startOwnRunner = () => handleConnectWs('');

    if (savedUrl || savedWake) {
      // A saved URL can be stale: the runner may have died, the Funnel host may
      // have changed, or the bridge token may have rotated. Verify it first and
      // only then trust it, so the page never hangs on a dead endpoint.
      void (async () => {
        const alive = savedUrl ? await probeBridge(savedUrl) : false;
        if (alive) {
          void handleConnectWs(savedUrl);
          return;
        }
        const discovered = await discover();
        if (discovered === 'connected') return;
        if (discovered === 'idle') {
          void startOwnRunner();
          return;
        }
        // Discovery has nothing either: try the saved URL anyway rather than
        // leaving the user with a dead page (it may be a transient blip).
        if (savedUrl) void handleConnectWs(savedUrl);
      })();
    } else {
      void (async () => {
        const discovered = await discover();
        if (discovered === 'idle') void startOwnRunner();
      })();
    }
  }, [handleConnectWs, navSection, runtimeMode, unlocked]);

  // Auto-stop when closing the last DroidPocket website tab
  useEffect(() => {
    if (getLocalBridgeUrl()) return;
    return mountTabLifecycleTracker(() => {
      const policy = autoStopPolicyRef.current;
      const backend = cloudBackendModeRef.current;
      if (policy === 'manual' || !cloudSessionActiveRef.current) return;
      let wakeKey = '';
      let savedWs = '';
      try {
        wakeKey = (localStorage.getItem('droidpocket_wake_key') || '').trim();
        savedWs = (localStorage.getItem('droidpocket_ws_url') || '').trim();
      } catch {
        // Ignore
      }
      if (policy === 'instant' || !adbRef.current) {
        if (savedWs) {
          void syncBridgeLifecycle(savedWs, wakeKey, policy, {
            action: 'stop-now',
            backend,
          });
        }
        sendCodespaceStopBeacon(wakeKey, backend);
      } else if (savedWs) {
        // Warm mode keeps VM hot for 30 min (<1s reconnect); Smart mode stops after 45s
        const graceSec = policy === 'warm' ? 1800 : 45;
        void syncBridgeLifecycle(savedWs, wakeKey, policy, {
          action: 'client-closing',
          graceSec,
          backend,
        });
      }
    });
  }, []);

  const handleStopCloud = useCallback(async () => {
    connectAbortRef.current = true;
    setStoppingCloud(true);
    const backend = cloudBackendModeRef.current;
    let wakeKey = '';
    let savedWs = '';
    try {
      wakeKey = (localStorage.getItem('droidpocket_wake_key') || '').trim();
      savedWs = (localStorage.getItem('droidpocket_ws_url') || '').trim();
    } catch {
      // Ignore
    }
    try {
      if (savedWs && !getLocalBridgeUrl()) {
        void syncBridgeLifecycle(savedWs, wakeKey, autoStopPolicyRef.current, {
          action: 'stop-now',
          backend,
        });
      }
      if (adb) {
        await adb.close().catch(() => {});
      }
      setAdb(null);
      setDeviceInfo(null);
      setWholeScreen(false);
      setDrawerOpen(false);
      cloudSessionActiveRef.current = false;

      if (getLocalBridgeUrl()) {
        setCodespaceState('Local PC · Disconnected');
        showNotice('Disconnected', 'Android is still running on your PC. Close the launcher to shut it down.', 'info');
        return;
      }
      const { data } = await callCodespaceApi('stop', wakeKey, backend);
      setCodespaceState(data.state || 'ShuttingDown');
      showNotice(
        data.ok ? 'Stopping Cloud Emulator' : 'Disconnected',
        data.message || 'Cloud shutdown requested.',
        data.ok ? 'info' : 'error'
      );
    } catch (err) {
      showNotice(
        'Stop Request Failed',
        err instanceof Error ? err.message : String(err),
        'error'
      );
    } finally {
      setStoppingCloud(false);
    }
  }, [adb, showNotice]);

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
    setWholeScreen(false);
    setDrawerOpen(false);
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
        if (isInstallablePackageName(file.name)) {
          showNotice('Installing app…', `${file.name} (${formatBytes(file.size)})`, 'info');
          try {
            const before = new Set(await listDeviceThirdPartyPackages(adb).catch(() => [] as string[]));
            await installApkOnDevice(adb, file);

            // Work out which package we just installed (manifest first, then "what is new on the phone").
            let pkg = '';
            let appName = file.name.replace(/\.(apk|apks|xapk|apkm)$/i, '');
            if (/\.apk$/i.test(file.name)) {
              const parsed = await parseApkFile(file, file.name).catch(() => null);
              if (parsed?.app.packageName) {
                pkg = parsed.app.packageName;
                appName = parsed.app.name || appName;
              }
            }
            if (!pkg) {
              const after = await listDeviceThirdPartyPackages(adb).catch(() => [] as string[]);
              const added = after.filter((p) => !before.has(p));
              if (added.length === 1) pkg = added[0];
            }

            if (pkg && !(await isPackageInstalled(adb, pkg))) {
              throw new Error(
                `Android said the install worked, but ${pkg} is not on the phone. Try installing again.`
              );
            }

            if (pkg) {
              const launchable = await listLaunchableApps(adb).catch(() => [] as LaunchableApp[]);
              const target = launchable.find((a) => a.packageName === pkg) ?? {
                packageName: pkg,
                component: null,
              };
              const opened = await launchApp(adb, target).then(
                () => true,
                () => false
              );
              showNotice(
                opened ? `Installed & opened ${appName}` : `Installed ${appName}`,
                opened
                  ? `${pkg} on ${deviceInfo?.model || 'Android'}`
                  : `${pkg} is installed. Open it from the Apps button on the phone screen.`,
                'success'
              );
            } else {
              showNotice(
                'App installed',
                `${file.name} is installed. Open it from the Apps button on the phone screen.`,
                'success'
              );
            }
          } catch (err) {
            showNotice(
              'App install failed',
              err instanceof Error ? err.message : 'PackageManager rejected the file.',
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

  const handleOpenBrave = useCallback(() => {
    const braveApp = apps.find((app) => app.builtInId === 'browser');
    if (!braveApp) return;
    setWholeScreen(false);
    setRuntimeMode('sandbox');
    setNavSection('emulator');
    handleOpenApp(braveApp.id);
  }, [apps, handleOpenApp]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {!unlocked && (
        <SessionCodeGate
          onUnlocked={(code) => {
            setActiveCode(code);
            setUnlocked(true);
          }}
        />
      )}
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
        accept=".apk,.apks,.xapk,.apkm"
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

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenBrave}
              title="Open Brave in the local sandbox"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold bg-[#FB542B] text-white hover:bg-[#e04a24] transition-colors whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Brave</span>
            </button>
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

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4">
        {/* Compact Mode & Theme Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-200 dark:border-slate-800">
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
              Cloud / USB
            </button>
            <button
              type="button"
              onClick={() => {
                setWholeScreen(false);
                setRuntimeMode('sandbox');
              }}
              className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                runtimeMode === 'sandbox'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Local Sandbox
            </button>
          </div>

          <button
            type="button"
            onClick={() => setStudioDark((d) => !d)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {studioDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {studioDark ? 'Light' : 'Dark'}
          </button>
        </div>

        {notice && (
          <div
            className={`mb-4 px-4 py-2 rounded-xl border flex items-center justify-between gap-4 text-xs ${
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
          /* Real Cloud / USB Android Controller */
          <div className={adb ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : 'flex justify-center'}>
            <div className={adb ? 'lg:col-span-6 flex justify-center' : 'w-full max-w-md flex justify-center'}>
              <WebAdbScreenPanel
                adb={adb}
                deviceInfo={deviceInfo}
                connecting={adbConnecting}
                connectStep={adbStep}
                connectError={adbError}
                codespaceState={codespaceState}
                cloudBackendMode={cloudBackendMode}
                onChangeCloudBackendMode={setCloudBackendMode}
                autoStopPolicy={autoStopPolicy}
                onChangeAutoStopPolicy={setAutoStopPolicy}
                onStopCloud={() => void handleStopCloud()}
                stoppingCloud={stoppingCloud}
                wholeScreen={wholeScreen}
                onToggleWholeScreen={() => {
                  setWholeScreen((w) => !w);
                  setDrawerOpen(false);
                }}
                onOpenDrawer={() => setDrawerOpen((d) => !d)}
                onRequestApkInstall={() => apkInputRef.current?.click()}
                onConnectUsb={() => void handleConnectUsb()}
                onConnectWs={(url) => void handleConnectWs(url)}
                onDisconnect={() => void handleDisconnectUsb()}
                onFilesDropped={(fl) => void handlePushToUsbDevice(fl, '/sdcard/Download')}
              />
            </div>

            {adb && deviceInfo && (
              <div className="lg:col-span-6">
                <WebAdbWorkbench
                  adb={adb}
                  deviceInfo={deviceInfo}
                  onPushFiles={handlePushToUsbDevice}
                  onRequestFileUpload={() => fileInputRef.current?.click()}
                  onRequestApkInstall={() => apkInputRef.current?.click()}
                  refreshTick={adbRefreshTick}
                />
              </div>
            )}

            {/* Slide-over Workbench Drawer inside Whole Screen mode */}
            {adb && deviceInfo && wholeScreen && drawerOpen && (
              <div className="fixed inset-y-0 right-0 z-[60] w-full max-w-md bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
                <div className="h-11 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Files &amp; Apps
                  </span>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    aria-label="Close drawer"
                    className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 thin-scrollbar">
                  <WebAdbWorkbench
                    adb={adb}
                    deviceInfo={deviceInfo}
                    onPushFiles={handlePushToUsbDevice}
                    onRequestFileUpload={() => fileInputRef.current?.click()}
                    onRequestApkInstall={() => apkInputRef.current?.click()}
                    refreshTick={adbRefreshTick}
                  />
                </div>
              </div>
            )}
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
                onVirtualFileSaved={() => void refreshFiles()}
                onInstallSandboxApp={(app) => {
                  setApps((prev) => {
                    const withoutDup = prev.filter((a) => a.packageName !== app.packageName);
                    return [...withoutDup, app];
                  });
                  setInspectedApkId(app.id);
                  showNotice(`Installed ${app.name}`, `${app.packageName} · Android 16`, 'success');
                }}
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
    </div>
  );
}

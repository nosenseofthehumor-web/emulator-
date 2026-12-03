import React, { useCallback, useEffect, useState } from 'react';
import type { Adb } from '@yume-chan/adb';
import {
  ArrowUp,
  Check,
  Copy,
  Download,
  File as FileIcon,
  Folder,
  FolderInput,
  PackagePlus,
  Play,
  RefreshCw,
  ShieldCheck,
  Terminal as TerminalIcon,
  Trash2,
  UploadCloud,
  Zap,
} from 'lucide-react';
import { formatBytes } from '../../utils/virtualFs';
import { AppLauncher } from './AppLauncher';
import {
  applyFastDeviceBoost,
  type ConnectedDeviceInfo,
  deleteDeviceFile,
  listDeviceDirectory,
  openGooglePlayStore,
  pullFileFromDevice,
  readDeviceGsfId,
  type RemoteFileEntry,
  runAdbShell,
} from '../../utils/webAdb';

interface WebAdbWorkbenchProps {
  adb: Adb;
  deviceInfo: ConnectedDeviceInfo;
  onPushFiles: (files: FileList, remoteDir: string) => Promise<void>;
  onRequestFileUpload: () => void;
  onRequestApkInstall: () => void;
  refreshTick: number;
}

export const WebAdbWorkbench: React.FC<WebAdbWorkbenchProps> = ({
  adb,
  deviceInfo,
  onPushFiles,
  onRequestFileUpload,
  onRequestApkInstall,
  refreshTick,
}) => {
  const [tab, setTab] = useState<'files' | 'apps' | 'shell'>('files');

  // Remote Files State
  const [cwd, setCwd] = useState('/sdcard/Download');
  const [entries, setEntries] = useState<RemoteFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Shell State
  const [shellInput, setShellInput] = useState('');
  const [shellOutput, setShellOutput] = useState<string[]>([
    `${deviceInfo.model} (${deviceInfo.serial})`,
  ]);
  const [quickStatus, setQuickStatus] = useState<string | null>(null);
  const [gsfId, setGsfId] = useState<string | null>(null);
  const [copiedGsf, setCopiedGsf] = useState(false);

  const handleOpenPlayStore = async () => {
    setQuickStatus('Launching Google Play Store…');
    try {
      await openGooglePlayStore(adb);
      setQuickStatus('Google Play Store opened on screen.');
      setTimeout(() => setQuickStatus(null), 2500);
    } catch (err) {
      setQuickStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTurboBoost = async () => {
    setQuickStatus('Applying zero-animation & fixed performance boost…');
    try {
      await applyFastDeviceBoost(adb);
      setQuickStatus('Turbo boost active (0x animations + performance mode).');
      setTimeout(() => setQuickStatus(null), 2500);
    } catch (err) {
      setQuickStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCheckGsfId = async () => {
    setQuickStatus('Checking Google Services Framework ID…');
    const id = await readDeviceGsfId(adb);
    if (id) {
      setGsfId(id);
      setQuickStatus(null);
    } else {
      setQuickStatus(
        'GSF ID not required (official Play-certified emulator) or sign into Play Store once first.'
      );
    }
  };

  const loadDirectory = useCallback(
    async (dirPath: string) => {
      setFilesLoading(true);
      setFileError(null);
      try {
        const list = await listDeviceDirectory(adb, dirPath);
        setEntries(list);
      } catch (err) {
        setFileError(err instanceof Error ? err.message : 'Unable to read directory');
      } finally {
        setFilesLoading(false);
      }
    },
    [adb]
  );

  useEffect(() => {
    void loadDirectory(cwd);
  }, [cwd, loadDirectory, refreshTick]);

  const handleRunShell = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = shellInput.trim();
    if (!cmd) return;
    setShellInput('');
    setShellOutput((prev) => [...prev.slice(-100), `$ ${cmd}`]);
    try {
      const out = await runAdbShell(adb, cmd);
      setShellOutput((prev) => [...prev.slice(-100), ...(out ? out.trimEnd().split('\n') : ['(no output)'])]);
    } catch (err) {
      setShellOutput((prev) => [
        ...prev.slice(-100),
        `error: ${err instanceof Error ? err.message : String(err)}`,
      ]);
    }
  };

  return (
    <div className="space-y-4">
      {/* Device Summary Header */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {deviceInfo.manufacturer ? `${deviceInfo.manufacturer} ` : ''}
              {deviceInfo.model}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
              {deviceInfo.serial} · Android {deviceInfo.androidVersion} · {deviceInfo.abi}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleOpenPlayStore()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              Play Store
            </button>
            <button
              type="button"
              onClick={onRequestApkInstall}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              Sideload APK
            </button>
            <button
              type="button"
              onClick={() => void handleTurboBoost()}
              title="Disable Android animations & enable fixed performance mode"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              Boost
            </button>
            <button
              type="button"
              onClick={() => void handleCheckGsfId()}
              title="Read GSF ID for Play Protect registration on custom Redroid VMs"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              GSF ID
            </button>
          </div>
        </div>

        {quickStatus && (
          <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-[11px] text-slate-700 dark:text-slate-300">
            {quickStatus}
          </div>
        )}

        {gsfId && (
          <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                GSF ID:{' '}
              </span>
              <span className="font-mono text-emerald-800 dark:text-emerald-300">{gsfId}</span>
              <a
                href="https://www.google.com/android/uncertified/"
                target="_blank"
                rel="noreferrer"
                className="ml-2 underline text-emerald-700 dark:text-emerald-400"
              >
                Register Play Protect
              </a>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(gsfId);
                setCopiedGsf(true);
                setTimeout(() => setCopiedGsf(false), 1500);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-medium"
            >
              {copiedGsf ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copiedGsf ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>

      {/* Segmented Switch */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {(
          [
            ['files', 'Phone Files'],
            ['apps', 'Installed Apps'],
            ['shell', 'ADB Shell'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              tab === id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'files' && (
        <div className="space-y-3">
          {/* Drag-and-drop push target */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setDragActive(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                void onPushFiles(e.dataTransfer.files, cwd);
              }
            }}
            className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
              dragActive
                ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50'
            }`}
          >
            <UploadCloud className="w-5 h-5 text-emerald-600 mx-auto mb-1" />
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Drop files to <span className="font-mono">{cwd}</span>
            </div>
            <button
              type="button"
              onClick={onRequestFileUpload}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
            >
              <FolderInput className="w-3.5 h-3.5" />
              Choose Files
            </button>
          </div>

          {/* Directory Navigation */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto thin-scrollbar">
              {['/sdcard', '/sdcard/Download', '/sdcard/Pictures', '/sdcard/Documents', '/sdcard/DCIM'].map(
                (p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCwd(p)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono whitespace-nowrap ${
                      cwd === p
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {p.replace('/sdcard', '') || '/sdcard'}
                  </button>
                )
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {cwd !== '/sdcard' && (
                <button
                  type="button"
                  onClick={() => {
                    const parent = cwd.split('/').slice(0, -1).join('/') || '/sdcard';
                    setCwd(parent);
                  }}
                  title="Parent folder"
                  aria-label="Parent folder"
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadDirectory(cwd)}
                title="Refresh folder"
                aria-label="Refresh folder"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${filesLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {fileError && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {fileError}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 max-h-[320px] overflow-y-auto thin-scrollbar divide-y divide-slate-100 dark:divide-slate-800">
            {entries.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {filesLoading ? 'Reading phone directory...' : 'Empty folder'}
              </div>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.path}
                  className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (entry.isDirectory) setCwd(entry.path);
                      else void pullFileFromDevice(adb, entry.path, entry.name);
                    }}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    {entry.isDirectory ? (
                      <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                    ) : (
                      <FileIcon className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {entry.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {entry.isDirectory ? 'Folder' : formatBytes(entry.size)}
                      </div>
                    </div>
                  </button>
                  {!entry.isDirectory && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void pullFileFromDevice(adb, entry.path, entry.name)}
                        title="Pull to PC"
                        aria-label={`Download ${entry.name}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteDeviceFile(adb, entry.path);
                          await loadDirectory(cwd);
                        }}
                        title="Delete from phone"
                        aria-label={`Delete ${entry.name}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'apps' && (
        <AppLauncher adb={adb} refreshTick={refreshTick} allowUninstall />
      )}

      {tab === 'shell' && (
        <div className="rounded-xl border border-slate-800 bg-slate-950 text-emerald-300 font-mono text-xs overflow-hidden flex flex-col h-[400px]">
          <div className="px-3 py-2 border-b border-slate-800 flex items-center gap-2 text-slate-400">
            <TerminalIcon className="w-3.5 h-3.5" />
            <span>adb shell ({deviceInfo.model})</span>
          </div>
          <div className="flex-1 overflow-y-auto thin-scrollbar p-3 space-y-1 text-[11px] leading-relaxed">
            {shellOutput.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap break-all">
                {line}
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => void handleRunShell(e)}
            className="px-3 py-2 border-t border-slate-800 flex items-center gap-2 bg-slate-900"
          >
            <span className="text-emerald-500">$</span>
            <input
              type="text"
              value={shellInput}
              onChange={(e) => setShellInput(e.target.value)}
              placeholder="Enter shell command..."
              className="flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-600"
            />
          </form>
        </div>
      )}
    </div>
  );
};

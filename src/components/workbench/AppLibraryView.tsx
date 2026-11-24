import React, { useState } from 'react';
import { Download, PackagePlus, Play, Trash2 } from 'lucide-react';
import type { InstalledApp } from '../../types/emulator';
import {
  buildDemoApkBlob,
  DEMO_APK_TEMPLATES,
  type DemoApkTemplate,
  parseApkFile,
} from '../../utils/apkParser';

interface AppLibraryViewProps {
  apps: InstalledApp[];
  onInstallParsedApp: (app: InstalledApp) => void;
  onOpenApp: (appId: string) => void;
  onUninstallApp: (appId: string) => void;
  onRequestApkUpload: () => void;
}

export const AppLibraryView: React.FC<AppLibraryViewProps> = ({
  apps,
  onInstallParsedApp,
  onOpenApp,
  onUninstallApp,
  onRequestApkUpload,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);

  const installTemplate = async (tpl: DemoApkTemplate) => {
    setBusyId(tpl.id);
    try {
      const blob = await buildDemoApkBlob(tpl);
      const { app } = await parseApkFile(blob, `${tpl.name}.apk`);
      onInstallParsedApp(app);
    } finally {
      setBusyId(null);
    }
  };

  const downloadTemplateApk = async (tpl: DemoApkTemplate) => {
    setBusyId(`dl-${tpl.id}`);
    try {
      const blob = await buildDemoApkBlob(tpl);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${tpl.name.toLowerCase().replace(/\s+/g, '-')}.apk`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setBusyId(null);
    }
  };

  const sideloaded = apps.filter((a) => a.kind === 'apk');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
            Android App Library &amp; Sideloaded APKs
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Install local <span className="font-mono">.apk</span> packages or test lightweight
            installable demo APKs.
          </p>
        </div>
        <button
          type="button"
          onClick={onRequestApkUpload}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
        >
          <PackagePlus className="w-4 h-4" />
          Sideload .apk from PC
        </button>
      </div>

      {/* Sideloaded APKs */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Installed User APKs ({sideloaded.length})
        </h3>
        {sideloaded.length === 0 ? (
          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No external APKs installed yet. Drag any <span className="font-mono">.apk</span> file
              onto the phone viewport or install a sample APK below.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sideloaded.map((app) => (
              <div
                key={app.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {app.iconDataUrl ? (
                    <img
                      src={app.iconDataUrl}
                      alt={app.name}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-xl object-cover shrink-0"
                    />
                  ) : (
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0"
                      style={{ backgroundColor: app.iconBg }}
                    >
                      {app.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {app.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      {app.packageName} · v{app.version}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenApp(app.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    <Play className="w-3 h-3" />
                    Run
                  </button>
                  <button
                    type="button"
                    onClick={() => onUninstallApp(app.id)}
                    aria-label={`Uninstall ${app.name}`}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ready-to-test Demo APKs */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Lightweight Sample APKs
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Install directly or download the generated <span className="font-mono">.apk</span> archive
          to your PC to test drag-and-drop sideloading.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {DEMO_APK_TEMPLATES.map((tpl) => {
            const alreadyInstalled = apps.some((a) => a.packageName === tpl.packageName);
            return (
              <div
                key={tpl.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0"
                      style={{ backgroundColor: tpl.iconBg }}
                    >
                      {tpl.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tpl.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        v{tpl.version} · ~{tpl.estimatedRamMb} MB
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-2.5 leading-relaxed">
                    {tpl.description}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={busyId === tpl.id}
                    onClick={() => {
                      if (alreadyInstalled) {
                        const existing = apps.find((a) => a.packageName === tpl.packageName);
                        if (existing) onOpenApp(existing.id);
                      } else {
                        void installTemplate(tpl);
                      }
                    }}
                    className="flex-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity"
                  >
                    {busyId === tpl.id
                      ? 'Building...'
                      : alreadyInstalled
                        ? 'Launch App'
                        : 'Install APK'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === `dl-${tpl.id}`}
                    onClick={() => void downloadTemplateApk(tpl)}
                    title="Download .apk file to PC"
                    aria-label={`Download ${tpl.name}.apk`}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

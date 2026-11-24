import React, { useState } from 'react';
import { Code2, Layers, Play, ShieldCheck } from 'lucide-react';
import type { InstalledApp } from '../../../types/emulator';
import { formatBytes } from '../../../utils/virtualFs';

interface ApkRuntimeViewProps {
  app: InstalledApp;
  dark: boolean;
}

export const ApkRuntimeView: React.FC<ApkRuntimeViewProps> = ({ app, dark }) => {
  const meta = app.apkMetadata;
  const hasWebBundle = Boolean(meta?.hasWebBundle && meta.webBundleHtml);
  const [tab, setTab] = useState<'runtime' | 'manifest'>(hasWebBundle ? 'runtime' : 'manifest');
  const [activeActivity, setActiveActivity] = useState(
    meta?.activities[0] || `${app.packageName}.MainActivity`
  );
  const [runtimeLog, setRuntimeLog] = useState<string[]>([
    `ART Sandbox mounted ${app.packageName} (${app.version})`,
    `Allocated ${app.estimatedRamMb} MB virtual heap ceiling`,
  ]);

  const triggerActivity = (act: string) => {
    setActiveActivity(act);
    setRuntimeLog((prev) => [
      ...prev.slice(-14),
      `Intent(ACTION_MAIN) -> launched ${act}`,
    ]);
  };

  return (
    <div className={`h-full flex flex-col ${dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'}`}>
      <div className={`px-3 py-2 border-b flex items-center justify-between gap-2 ${dark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}>
        <div className="flex items-center gap-2 min-w-0">
          {app.iconDataUrl ? (
            <img
              src={app.iconDataUrl}
              alt={app.name}
              referrerPolicy="no-referrer"
              className="w-6 h-6 rounded-md object-cover shrink-0"
            />
          ) : (
            <div
              className="w-6 h-6 rounded-md flex items-center justify-center text-white text-[10px] font-bold shrink-0"
              style={{ backgroundColor: app.iconBg }}
            >
              {app.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs font-semibold truncate">{app.name}</div>
            <div className="text-[10px] font-mono text-slate-500 truncate">{app.packageName}</div>
          </div>
        </div>

        <div className={`flex items-center p-0.5 rounded-md border ${dark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200'}`}>
          <button
            type="button"
            onClick={() => setTab('runtime')}
            className={`px-2 py-0.5 rounded text-[11px] font-medium ${
              tab === 'runtime'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Runtime
          </button>
          <button
            type="button"
            onClick={() => setTab('manifest')}
            className={`px-2 py-0.5 rounded text-[11px] font-medium ${
              tab === 'manifest'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Manifest
          </button>
        </div>
      </div>

      {tab === 'runtime' && hasWebBundle && meta?.webBundleHtml ? (
        <div className="flex-1 bg-white">
          <iframe
            title={app.name}
            srcDoc={meta.webBundleHtml}
            sandbox="allow-scripts allow-forms"
            className="w-full h-full border-0"
          />
        </div>
      ) : tab === 'runtime' ? (
        <div className="flex-1 overflow-y-auto thin-scrollbar p-3.5 space-y-3">
          <div className={`p-3 rounded-xl border ${dark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Play className="w-3.5 h-3.5 text-emerald-600" />
              Active Activity Surface
            </div>
            <div className="mt-1.5 text-[11px] font-mono text-emerald-600 dark:text-emerald-400 break-all">
              {activeActivity}
            </div>
            <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
              This APK uses compiled Dalvik/ART bytecode ({meta?.dexCount || 1} DEX{' '}
              {meta?.dexCount === 1 ? 'file' : 'files'}). Inspect extracted manifest permissions,
              activities, and native ABIs, or launch intents below.
            </p>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
              Declared Activities
            </div>
            <div className="space-y-1.5">
              {(meta?.activities || [`${app.packageName}.MainActivity`]).map((act) => (
                <button
                  key={act}
                  type="button"
                  onClick={() => triggerActivity(act)}
                  className={`w-full px-2.5 py-2 rounded-lg border text-left text-[11px] font-mono flex items-center justify-between gap-2 transition-colors ${
                    activeActivity === act
                      ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300'
                      : dark
                        ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span className="truncate">{act}</span>
                  <span className="text-[10px] font-sans font-medium shrink-0">Launch</span>
                </button>
              ))}
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-950 text-emerald-300 font-mono text-[10px] space-y-1 border border-slate-800">
            {runtimeLog.map((entry, idx) => (
              <div key={idx} className="truncate">
                {entry}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto thin-scrollbar p-3.5 space-y-3 text-xs">
          <div className={`p-3 rounded-xl border grid grid-cols-2 gap-2 ${dark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            <div>
              <div className="text-[10px] text-slate-500">Version</div>
              <div className="font-mono font-medium">{app.version}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Archive Size</div>
              <div className="font-mono font-medium">{formatBytes(meta?.totalSize || 0)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">DEX Bytecode</div>
              <div className="font-mono font-medium">{meta?.dexCount ?? 0} classes.dex</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Files in APK</div>
              <div className="font-mono font-medium">{meta?.fileCount ?? 0} entries</div>
            </div>
          </div>

          <div className={`p-3 rounded-xl border ${dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            <div className="flex items-center gap-1.5 font-semibold mb-1.5">
              <Layers className="w-3.5 h-3.5 text-slate-500" />
              Native ABIs
            </div>
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
              {meta?.nativeLibs.length ? meta.nativeLibs.join(', ') : 'Pure Dalvik / WebView (architecture-independent)'}
            </div>
          </div>

          <div className={`p-3 rounded-xl border ${dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            <div className="flex items-center gap-1.5 font-semibold mb-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Permissions ({meta?.permissions.length ?? 0})
            </div>
            {meta?.permissions.length ? (
              <ul className="space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                {meta.permissions.map((perm) => (
                  <li key={perm} className="truncate">
                    {perm}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500">No elevated permissions declared.</p>
            )}
          </div>

          {meta?.manifestStrings && meta.manifestStrings.length > 0 && (
            <div className={`p-3 rounded-xl border ${dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <div className="flex items-center gap-1.5 font-semibold mb-1.5">
                <Code2 className="w-3.5 h-3.5 text-slate-500" />
                Manifest String Pool Sample
              </div>
              <div className="font-mono text-[10px] text-slate-500 space-y-0.5 max-h-28 overflow-y-auto thin-scrollbar">
                {meta.manifestStrings.map((str, i) => (
                  <div key={i} className="truncate">
                    {str}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

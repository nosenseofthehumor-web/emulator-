import React from 'react';
import { Trash2 } from 'lucide-react';
import type { InstalledApp, MemorySettings } from '../../../types/emulator';
import { formatBytes } from '../../../utils/virtualFs';

interface SettingsAppProps {
  memorySettings: MemorySettings;
  onUpdateMemorySettings: (next: Partial<MemorySettings>) => void;
  apps: InstalledApp[];
  storageBytes: number;
  onUninstallApp: (appId: string) => void;
  onClearStorage: () => void;
}

export const SettingsApp: React.FC<SettingsAppProps> = ({
  memorySettings,
  onUpdateMemorySettings,
  apps,
  storageBytes,
  onUninstallApp,
  onClearStorage,
}) => {
  const dark = memorySettings.androidDarkMode;
  const userApks = apps.filter((a) => a.kind === 'apk');

  return (
    <div className={`h-full flex flex-col overflow-y-auto thin-scrollbar ${dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'}`}>
      <div className={`px-3.5 py-2.5 border-b ${dark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'}`}>
        <h2 className="text-sm font-semibold">Settings</h2>
        <p className="text-[11px] text-slate-500">Memory, display, and virtual disk</p>
      </div>

      <div className="p-3 space-y-3">
        <div className={`p-3 rounded-xl border ${dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="text-xs font-semibold mb-2">Virtual RAM Ceiling</div>
          <div className="grid grid-cols-3 gap-1.5">
            {([512, 1024, 2048] as const).map((limit) => {
              const active = memorySettings.ramLimitMb === limit;
              return (
                <button
                  key={limit}
                  type="button"
                  onClick={() => onUpdateMemorySettings({ ramLimitMb: limit })}
                  className={`py-1.5 rounded-lg text-xs font-mono font-medium border transition-colors ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : dark
                        ? 'bg-slate-950 border-slate-800 text-slate-300'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {limit >= 1024 ? `${limit / 1024} GB` : `${limit} MB`}
                </button>
              );
            })}
          </div>
        </div>

        <div className={`p-3 rounded-xl border space-y-3 ${dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-medium">Auto-Hibernate Background Apps</div>
              <div className="text-[11px] text-slate-500">Unmounts inactive DOM immediately</div>
            </div>
            <input
              type="checkbox"
              checked={memorySettings.autoHibernate}
              onChange={(e) => onUpdateMemorySettings({ autoHibernate: e.target.checked })}
              className="accent-emerald-600 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-medium">Eco Render Mode</div>
              <div className="text-[11px] text-slate-500">Reduces compositor animations</div>
            </div>
            <input
              type="checkbox"
              checked={memorySettings.ecoRenderMode}
              onChange={(e) => onUpdateMemorySettings({ ecoRenderMode: e.target.checked })}
              className="accent-emerald-600 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-medium">Android Dark Theme</div>
              <div className="text-[11px] text-slate-500">Switches system UI &amp; apps</div>
            </div>
            <input
              type="checkbox"
              checked={memorySettings.androidDarkMode}
              onChange={(e) => onUpdateMemorySettings({ androidDarkMode: e.target.checked })}
              className="accent-emerald-600 w-4 h-4"
            />
          </label>
        </div>

        <div className={`p-3 rounded-xl border ${dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold">Virtual /sdcard Storage</div>
              <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                {formatBytes(storageBytes)} used in IndexedDB
              </div>
            </div>
            <button
              type="button"
              onClick={onClearStorage}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-red-600 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              Clear Disk
            </button>
          </div>
        </div>

        <div className={`p-3 rounded-xl border ${dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="text-xs font-semibold mb-2">
            Sideloaded APKs ({userApks.length})
          </div>
          {userApks.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              No custom APKs installed yet. Drop an .apk file onto the screen to sideload.
            </p>
          ) : (
            <div className="space-y-2">
              {userApks.map((app) => (
                <div key={app.id} className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{app.name}</div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      {app.packageName}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUninstallApp(app.id)}
                    className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                    aria-label={`Uninstall ${app.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

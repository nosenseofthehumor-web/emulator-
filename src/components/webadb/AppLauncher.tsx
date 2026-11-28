import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Adb } from '@yume-chan/adb';
import { Loader2, RefreshCw, Search, Trash2, X } from 'lucide-react';
import {
  type LaunchableApp,
  launchApp,
  listLaunchableApps,
  uninstallPackageOnDevice,
} from '../../utils/webAdb';

interface AppLauncherProps {
  adb: Adb;
  /** Bump to reload the list (e.g. after installing an APK). */
  refreshTick?: number;
  /** Show a delete button on user-installed apps. */
  allowUninstall?: boolean;
  /** Called after an app is opened (e.g. to close the overlay and show the phone). */
  onLaunched?: (app: LaunchableApp) => void;
  onClose?: () => void;
  /** Fill the parent (overlay) instead of using a fixed max height. */
  fill?: boolean;
}

type Filter = 'all' | 'user' | 'system';

const TILE_COLORS = [
  'bg-emerald-600',
  'bg-sky-600',
  'bg-violet-600',
  'bg-amber-600',
  'bg-rose-600',
  'bg-teal-600',
  'bg-indigo-600',
  'bg-orange-600',
];

function tileColor(pkg: string): string {
  let h = 0;
  for (let i = 0; i < pkg.length; i++) h = (h * 31 + pkg.charCodeAt(i)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}

export const AppLauncher: React.FC<AppLauncherProps> = ({
  adb,
  refreshTick = 0,
  allowUninstall = false,
  onLaunched,
  onClose,
  fill = false,
}) => {
  const [apps, setApps] = useState<LaunchableApp[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [launching, setLaunching] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setApps(await listLaunchableApps(adb));
    } catch (err) {
      setStatus({
        kind: 'error',
        text: `Could not read the app list: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setLoading(false);
    }
  }, [adb]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((a) => {
      if (filter === 'user' && a.isSystem) return false;
      if (filter === 'system' && !a.isSystem) return false;
      if (!q) return true;
      return a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q);
    });
  }, [apps, filter, query]);

  const open = async (app: LaunchableApp) => {
    if (launching) return;
    setLaunching(app.packageName);
    setStatus({ kind: 'info', text: `Opening ${app.label}…` });
    try {
      await launchApp(adb, app);
      setStatus(null);
      onLaunched?.(app);
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLaunching(null);
    }
  };

  const remove = async (app: LaunchableApp) => {
    setStatus({ kind: 'info', text: `Uninstalling ${app.label}…` });
    try {
      await uninstallPackageOnDevice(adb, app.packageName);
      setStatus(null);
      await load();
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div
      className={`flex flex-col gap-3 ${
        fill ? 'h-full bg-slate-950 text-slate-100 p-3' : 'text-slate-900 dark:text-slate-100'
      }`}
    >
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps…"
            className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600"
          />
        </div>
        <button
          type="button"
          onClick={() => void load()}
          aria-label="Refresh apps"
          title="Refresh apps"
          className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close app list"
            title="Close"
            className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {(
          [
            ['all', 'All'],
            ['user', 'Installed'],
            ['system', 'Preloaded'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`flex-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
              filter === id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {status && (
        <div
          className={`px-3 py-2 rounded-lg text-[11px] leading-relaxed break-words ${
            status.kind === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          {status.text}
        </div>
      )}

      <div
        className={`grid grid-cols-3 sm:grid-cols-4 gap-2 overflow-y-auto thin-scrollbar content-start ${
          fill ? 'flex-1 min-h-0' : 'max-h-[380px]'
        }`}
      >
        {visible.length === 0 ? (
          <div className="col-span-full p-6 text-center text-xs text-slate-500">
            {loading ? 'Reading apps from the phone…' : 'No matching apps'}
          </div>
        ) : (
          visible.map((app) => (
            <div key={app.packageName} className="relative group">
              {/* Single tap opens the app */}
              <button
                type="button"
                onClick={() => void open(app)}
                disabled={launching !== null}
                title={app.packageName}
                className="w-full flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 active:scale-95 transition disabled:opacity-60"
              >
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center text-white text-sm font-bold ${tileColor(
                    app.packageName
                  )}`}
                >
                  {launching === app.packageName ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    app.label.slice(0, 2).toUpperCase()
                  )}
                </div>
                <span className="w-full text-[11px] leading-tight text-center truncate">
                  {app.label}
                </span>
              </button>
              {allowUninstall && !app.isSystem && (
                <button
                  type="button"
                  onClick={() => void remove(app)}
                  aria-label={`Uninstall ${app.label}`}
                  title="Uninstall"
                  className="absolute top-0.5 right-0.5 p-1 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

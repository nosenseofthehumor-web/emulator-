import React, { useEffect, useState } from 'react';
import { PauseCircle, Play, Square, Zap } from 'lucide-react';
import type { InstalledApp, MemorySettings } from '../../types/emulator';
import { formatBytes } from '../../utils/virtualFs';

interface MemoryInspectorProps {
  apps: InstalledApp[];
  memorySettings: MemorySettings;
  storageBytes: number;
  onUpdateMemorySettings: (next: Partial<MemorySettings>) => void;
  onOpenApp: (appId: string) => void;
  onHibernateApp: (appId: string) => void;
  onStopApp: (appId: string) => void;
  onHibernateAllBackground: () => void;
}

interface BrowserMemorySnapshot {
  usedJsHeapBytes: number | null;
  totalJsHeapBytes: number | null;
  domNodes: number;
}

export const MemoryInspector: React.FC<MemoryInspectorProps> = ({
  apps,
  memorySettings,
  storageBytes,
  onUpdateMemorySettings,
  onOpenApp,
  onHibernateApp,
  onStopApp,
  onHibernateAllBackground,
}) => {
  const [browserMem, setBrowserMem] = useState<BrowserMemorySnapshot>({
    usedJsHeapBytes: null,
    totalJsHeapBytes: null,
    domNodes: 0,
  });

  useEffect(() => {
    const sample = () => {
      const perf = performance as unknown as {
        memory?: { usedJSHeapSize: number; totalJSHeapSize: number };
      };
      setBrowserMem({
        usedJsHeapBytes: perf.memory ? perf.memory.usedJSHeapSize : null,
        totalJsHeapBytes: perf.memory ? perf.memory.totalJSHeapSize : null,
        domNodes: document.getElementsByTagName('*').length,
      });
    };
    sample();
    const id = setInterval(sample, 2500);
    return () => clearInterval(id);
  }, [apps]);

  const activeApps = apps.filter((a) => a.state === 'active');
  const hibernatedApps = apps.filter((a) => a.state === 'hibernated');
  const activeAppRam = activeApps.reduce((sum, a) => sum + a.estimatedRamMb, 0);
  const baseOsRam = 64;
  const totalVirtualRam = baseOsRam + activeAppRam;
  const ramPct = Math.min(100, Math.round((totalVirtualRam / memorySettings.ramLimitMb) * 100));

  return (
    <div className="space-y-4">
      {/* Memory Allocation Summary */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Low-Memory Runtime Budget
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Single-container execution keeps inactive DOM at 0 MB
            </p>
          </div>
          <button
            type="button"
            onClick={onHibernateAllBackground}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Zap className="w-3.5 h-3.5" />
            Free RAM
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-slate-600 dark:text-slate-300">Virtual Device RAM</span>
            <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
              {totalVirtualRam} MB / {memorySettings.ramLimitMb} MB ({ramPct}%)
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                ramPct > 85 ? 'bg-amber-600' : 'bg-emerald-600'
              }`}
              style={{ width: `${ramPct}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <div className="text-[11px] text-slate-500">Browser JS Heap</div>
            <div className="font-mono font-semibold tabular-nums mt-0.5 text-slate-900 dark:text-slate-100">
              {browserMem.usedJsHeapBytes !== null
                ? formatBytes(browserMem.usedJsHeapBytes)
                : `${browserMem.domNodes} DOM nodes`}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Hibernated Apps</div>
            <div className="font-mono font-semibold tabular-nums mt-0.5 text-slate-900 dark:text-slate-100">
              {hibernatedApps.length} (0 MB)
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">IndexedDB Disk</div>
            <div className="font-mono font-semibold tabular-nums mt-0.5 text-slate-900 dark:text-slate-100">
              {formatBytes(storageBytes)}
            </div>
          </div>
        </div>
      </div>

      {/* Memory Controls */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            RAM Ceiling
          </span>
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
            {([512, 1024, 2048] as const).map((limit) => (
              <button
                key={limit}
                type="button"
                onClick={() => onUpdateMemorySettings({ ramLimitMb: limit })}
                className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors ${
                  memorySettings.ramLimitMb === limit
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {limit >= 1024 ? `${limit / 1024}GB` : `${limit}MB`}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 cursor-pointer text-xs">
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              Auto-Hibernate Background Apps
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Dehydrates inactive app views immediately on Home press
            </div>
          </div>
          <input
            type="checkbox"
            checked={memorySettings.autoHibernate}
            onChange={(e) => onUpdateMemorySettings({ autoHibernate: e.target.checked })}
            className="w-4 h-4 accent-emerald-600"
          />
        </label>

        <label className="flex items-center justify-between gap-3 cursor-pointer text-xs">
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              Eco Compositor Mode
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Disables heavy shadows &amp; blur layers on low-spec PCs
            </div>
          </div>
          <input
            type="checkbox"
            checked={memorySettings.ecoRenderMode}
            onChange={(e) => onUpdateMemorySettings({ ecoRenderMode: e.target.checked })}
            className="w-4 h-4 accent-emerald-600"
          />
        </label>
      </div>

      {/* Process Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Process Table
          </span>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
            {apps.length} packages
          </span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[260px] overflow-y-auto thin-scrollbar">
          {apps.map((app) => (
            <div
              key={app.id}
              className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                  {app.name}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  {app.state === 'active'
                    ? `Active · ${app.estimatedRamMb} MB`
                    : app.state === 'hibernated'
                      ? 'Hibernated · 0 MB DOM'
                      : 'Stopped · 0 MB'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {app.state !== 'active' ? (
                  <button
                    type="button"
                    onClick={() => onOpenApp(app.id)}
                    className="p-1.5 rounded-md text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    title="Launch app"
                    aria-label={`Launch ${app.name}`}
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onHibernateApp(app.id)}
                    className="p-1.5 rounded-md text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                    title="Hibernate app"
                    aria-label={`Hibernate ${app.name}`}
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                  </button>
                )}
                {app.state !== 'stopped' && (
                  <button
                    type="button"
                    onClick={() => onStopApp(app.id)}
                    className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    title="Force stop"
                    aria-label={`Force stop ${app.name}`}
                  >
                    <Square className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

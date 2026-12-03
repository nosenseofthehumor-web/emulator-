import React, { useState } from 'react';
import { Check, PackagePlus, Play, Search, ShieldCheck } from 'lucide-react';
import type { InstalledApp } from '../../../types/emulator';
import {
  buildDemoApkBlob,
  DEMO_APK_TEMPLATES,
  type DemoApkTemplate,
  parseApkFile,
} from '../../../utils/apkParser';

interface PlayStoreAppProps {
  dark: boolean;
  apps: InstalledApp[];
  onInstallApp: (app: InstalledApp) => void;
  onOpenApp: (appId: string) => void;
  onRequestApkUpload: () => void;
}

export const PlayStoreApp: React.FC<PlayStoreAppProps> = ({
  dark,
  apps,
  onInstallApp,
  onOpenApp,
  onRequestApkUpload,
}) => {
  const [query, setQuery] = useState('');
  const [installingId, setInstallingId] = useState<string | null>(null);

  const handleInstall = async (tpl: DemoApkTemplate) => {
    setInstallingId(tpl.id);
    try {
      const blob = await buildDemoApkBlob(tpl);
      const { app } = await parseApkFile(blob, `${tpl.name}.apk`);
      onInstallApp(app);
    } finally {
      setInstallingId(null);
    }
  };

  const filtered = DEMO_APK_TEMPLATES.filter(
    (t) =>
      !query.trim() ||
      t.name.toLowerCase().includes(query.toLowerCase()) ||
      t.description.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      className={`h-full flex flex-col overflow-y-auto thin-scrollbar ${
        dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      <div
        className={`px-3.5 py-2.5 border-b space-y-2 ${
          dark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Play className="w-4 h-4 text-emerald-500 fill-emerald-500" />
            <span className="text-sm font-semibold">Google Play</span>
          </div>
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-3 h-3" />
            Android 16 Certified
          </span>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps & games..."
            className={`w-full pl-8 pr-3 py-1.5 rounded-full text-xs border outline-none ${
              dark
                ? 'bg-slate-900 border-slate-800 text-slate-100'
                : 'bg-slate-100 border-slate-200 text-slate-900'
            }`}
          />
        </div>
      </div>

      <div className="p-3 space-y-3">
        <div
          className={`p-3 rounded-xl border ${
            dark ? 'bg-emerald-950/30 border-emerald-900/60' : 'bg-emerald-50 border-emerald-200'
          }`}
        >
          <div className="text-xs font-semibold">Real Google Play Store</div>
          <p className="text-[11px] opacity-80 mt-0.5 leading-relaxed">
            Switch to <strong>Cloud / USB</strong> mode at the top to sign into the full Android 16
            Google Play Store &amp; install native ARM64/x86_64 apps, or sideload an{' '}
            <span className="font-mono">.apk</span> here.
          </p>
          <button
            type="button"
            onClick={onRequestApkUpload}
            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-600 text-white hover:bg-emerald-700"
          >
            <PackagePlus className="w-3 h-3" />
            Sideload .apk / .xapk
          </button>
        </div>

        <div className="text-xs font-semibold px-0.5">Instant Sandbox Apps</div>
        <div className="space-y-2">
          {filtered.map((tpl) => {
            const existing = apps.find((a) => a.packageName === tpl.packageName);
            return (
              <div
                key={tpl.id}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 ${
                  dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0"
                    style={{ backgroundColor: tpl.iconBg }}
                  >
                    {tpl.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{tpl.name}</div>
                    <div className="text-[10px] text-slate-500 truncate">{tpl.description}</div>
                  </div>
                </div>
                {existing ? (
                  <button
                    type="button"
                    onClick={() => onOpenApp(existing.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-600 text-white shrink-0"
                  >
                    <Check className="w-3 h-3" />
                    Open
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={installingId === tpl.id}
                    onClick={() => void handleInstall(tpl)}
                    className="px-3 py-1 rounded-full text-[11px] font-medium bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 shrink-0"
                  >
                    {installingId === tpl.id ? '...' : 'Install'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

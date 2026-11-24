import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const VERCEL_JSON_PREVIEW = `{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "rewrites": [
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}`;

export const VercelDeployView: React.FC = () => {
  const [copied, setCopied] = useState<'cmd' | 'cfg' | null>(null);

  const copyText = (text: string, which: 'cmd' | 'cfg') => {
    void navigator.clipboard.writeText(text);
    setCopied(which);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
          Vercel Static Deployment &amp; Low-Memory Architecture
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
          DroidPocket compiles to a pure static Vite bundle (<span className="font-mono">dist/</span>)
          with zero backend compute required. APK unpacking, virtual <span className="font-mono">/sdcard</span>{' '}
          storage, and app sandboxing execute entirely client-side.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Zero-Heap Disk Paging
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Transferred PC files and APKs are written straight to IndexedDB and loaded via
            on-demand Object URLs that revoke on close.
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Single-Container Mount
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Only the foreground Android app mounts in the DOM. Background apps dehydrate to JSON
            snapshots with 0 MB active DOM footprint.
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Edge-Ready Bundle
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Includes <span className="font-mono">vercel.json</span> with SPA rewrites and immutable
            asset caching for instant Vercel Edge CDN delivery.
          </p>
        </div>
      </div>

      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Deploy via Vercel CLI
          </div>
          <button
            type="button"
            onClick={() => copyText('npx vercel --prod', 'cmd')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {copied === 'cmd' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied === 'cmd' ? 'Copied' : 'Copy Command'}
          </button>
        </div>
        <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto">
          npm install &amp;&amp; npm run build &amp;&amp; npx vercel --prod
        </pre>
      </div>

      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Included vercel.json
          </div>
          <button
            type="button"
            onClick={() => copyText(VERCEL_JSON_PREVIEW, 'cfg')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {copied === 'cfg' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied === 'cfg' ? 'Copied' : 'Copy JSON'}
          </button>
        </div>
        <pre className="p-3 rounded-lg bg-slate-950 text-slate-200 text-xs font-mono overflow-x-auto">
          {VERCEL_JSON_PREVIEW}
        </pre>
      </div>
    </div>
  );
};

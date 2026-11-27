import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const CLOUD_START_CMD = `bash cloud-android/start.sh`;

const CODESPACES_NOTE = `1. Push this repo to GitHub and click Code -> Codespaces -> Create codespace on main (60 free hrs/mo, no card).
2. In the Codespace terminal, run:
   bash cloud-android/start.sh
3. Open the "Ports" tab in Codespaces, right-click port 7860 -> Port Visibility -> Public.
4. Copy the Forwarded Address (e.g. https://xyz-7860.app.github.dev) and paste it into DroidPocket's Cloud tab.`;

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
  const [copied, setCopied] = useState<'cmd' | 'cloud' | 'cfg' | null>(null);

  const copyText = (text: string, which: 'cmd' | 'cloud' | 'cfg') => {
    void navigator.clipboard.writeText(text);
    setCopied(which);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
          Free Cloud Android &amp; Vercel Deployment
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
          Host the UI for free on <strong>Vercel</strong> and optionally pair it with a free{' '}
          <strong>GitHub Codespaces</strong> Android container (no physical phone needed, ~50 MB PC
          RAM).
        </p>
      </div>

      {/* Free Cloud Android (No Phone Needed) */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Free Cloud Android (GitHub Codespaces + Redroid)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              60 free hours/month with Docker &amp; zero credit card required. Included via{' '}
              <span className="font-mono">.devcontainer/devcontainer.json</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText(CLOUD_START_CMD, 'cloud')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          >
            {copied === 'cloud' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copied === 'cloud' ? 'Copied' : 'Copy Command'}
          </button>
        </div>

        <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto whitespace-pre-wrap">
          {CODESPACES_NOTE}
        </pre>
      </div>

      {/* Why Hugging Face Spaces can't run Redroid directly */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          What about Hugging Face Spaces?
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Free Hugging Face Docker Spaces block privileged containers,{' '}
          <span className="font-mono">/dev/kvm</span>, and Linux{' '}
          <span className="font-mono">binder</span> kernel modules, so Redroid cannot boot there
          and software-emulated QEMU takes 10+ minutes at &lt;1 FPS. However, you <em>can</em> run{' '}
          <span className="font-mono">cloud-android/bridge.mjs</span> on a free HF Space as a
          public <span className="font-mono">wss://</span> relay if you forward ADB TCP from another
          machine (e.g., an Oracle Cloud Always-Free ARM VM or Wireless ADB over Tailscale).
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Low PC RAM (~50 MB)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Android executes remotely on Cloud Docker or on your USB device while the browser only
            paints frames to a single <span className="font-mono">&lt;canvas&gt;</span>.
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Streaming Drag &amp; Drop
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Files and <span className="font-mono">.apk</span> packages stream chunk-by-chunk via
            Web Streams so large transfers don&apos;t bloat browser memory.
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
            Deploy Frontend via Vercel CLI
          </div>
          <button
            type="button"
            onClick={() => copyText('npm run build && npx vercel --prod', 'cmd')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {copied === 'cmd' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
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
            {copied === 'cfg' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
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

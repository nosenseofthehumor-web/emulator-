import React, { useState } from 'react';
import { Check, Cloud, Copy, Play, Power, Server, ShieldCheck, Zap } from 'lucide-react';
import { callCodespaceApi, loadCloudBackendMode } from '../../utils/codespaceLifecycle';

const GH_ACTIONS_STEPS = `1. Push this repo to GitHub (includes .github/workflows/cloud-android.yml).
2. In GitHub -> Settings -> Developer settings -> Fine-grained tokens:
   Create a token for this repo with "Actions: Read and write" permission.
3. In Vercel -> Settings -> Environment Variables, set:
   GITHUB_PAT=github_pat_...
   WAKE_SECRET=any-long-secret
   BACKEND_MODE=actions          # (or leave "auto" and pick GitHub Actions in the Cloud dropdown)
4. Open your Vercel site -> enter WAKE_SECRET once -> it automatically dispatches a 4-core / 16 GB RAM
   ubuntu-24.04 KVM VM, boots Android 16 + Google Play, decrypts the Cloudflare WSS tunnel automatically
   (zero URL copy-pasting!), and shuts down automatically when you close your Vercel tab!`;

const CODESPACES_ENV_GUIDE = `GITHUB_PAT=github_pat_...     # Fine-grained PAT: "Codespaces" + "Codespaces lifecycle admin" (Read & Write)
WAKE_SECRET=any-long-secret   # Paste this same key once into DroidPocket -> Wake / Auto-Stop Key
# Optional: grant "Actions: Read & Write" on the same PAT so you can switch between Codespaces & GitHub Actions anytime!`;

const ORACLE_STEPS = `ssh ubuntu@<oracle-arm-vm-ip>
git clone <your-repo-url> droidpocket && cd droidpocket/cloud-android/Oracle
ALLOWED_ORIGINS=https://YOUR-APP.vercel.app bash setup-oracle.sh
# Builds Android 16 (Redroid 16) + Google Play Store (MindTheGapps ARM64) on 4 OCPU / 24 GB RAM — 100% Free 24/7!`;

const DEVPOD_LOCAL_CMD = `ANDROID_VERSION=16 USE_PLAYSTORE=1 USE_CLOUDFLARED=1 BRIDGE_TOKEN=$(openssl rand -hex 16) bash cloud-android/start.sh`;

export const VercelDeployView: React.FC = () => {
  const [copied, setCopied] = useState<string | null>(null);
  const [providerTab, setProviderTab] = useState<'actions' | 'codespaces' | 'oracle' | 'local'>('actions');
  const [lifecycleMsg, setLifecycleMsg] = useState<string | null>(null);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);

  const copyText = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const runLifecycleAction = async (
    action: 'status' | 'start' | 'stop',
    forcedBackend?: 'actions' | 'codespaces'
  ) => {
    setLifecycleBusy(true);
    setLifecycleMsg(null);
    let key = '';
    try {
      key = localStorage.getItem('droidpocket_wake_key') || '';
    } catch {
      key = '';
    }
    try {
      const { data } = await callCodespaceApi(action, key, forcedBackend || loadCloudBackendMode());
      setLifecycleMsg(data.message || JSON.stringify(data));
    } catch (err) {
      setLifecycleMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLifecycleBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
          Fast Android 16 · Google Play · Free Cloud Alternatives &amp; Auto-Start/Stop
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
          Host the UI on <strong>Vercel</strong> (~50 MB browser RAM) and run{' '}
          <strong>Android 16 + Google Play Store</strong> on free cloud KVM runners that{' '}
          <strong>start automatically when you open your Vercel site</strong> and{' '}
          <strong>stop automatically when you close it</strong>.
        </p>
      </div>

      {/* Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Zap className="w-4 h-4 text-amber-500" />
            Turbo 60 FPS + Native KVM
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Direct KVM execution (no Docker-in-Docker lag), <span className="font-mono">TCP_NODELAY</span>,
            WebGL GPU frame rendering, Quickboot snapshots, and 64 kbps Opus audio.
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            Android 16 + Google Play
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Official <strong>Android 16 (API 36)</strong> Play-certified images with built-in ARM64
            app translation on x86_64 KVM, plus Redroid 16 + MindTheGapps on ARM64 VMs.
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Power className="w-4 h-4 text-sky-500" />
            Auto-Start &amp; Auto-Stop
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Opening your Vercel URL starts your GitHub Actions VM or Codespace automatically; closing
            the last browser tab stops it after a 45s reload-safe grace window.
          </p>
        </div>
      </div>

      {/* Provider Switcher */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Choose Your Free Android 16 Backend
          </h3>
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(
              [
                ['actions', '1. GitHub Actions KVM (Free · No Card)'],
                ['codespaces', '2. Codespaces Auto-Start/Stop'],
                ['oracle', '3. Oracle Free 24/7 (24 GB RAM)'],
                ['local', '4. DevPod / Local WSL2'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setProviderTab(id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  providerTab === id
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {providerTab === 'actions' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  #1 Free No-Credit-Card Alternative to Codespaces (Open to All GitHub Accounts)
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Uses GitHub&apos;s <span className="font-mono">ubuntu-24.04</span> runner (<strong>4 vCPU / 16 GB RAM</strong>,
                  native <span className="font-mono">/dev/kvm</span>, pre-installed Android SDK) via{' '}
                  <span className="font-mono">.github/workflows/cloud-android.yml</span>. Does <strong>not</strong> touch your
                  Codespaces quota (2,000 free mins/mo on private repos, unlimited on public repos),
                  encrypts the live tunnel URL with X25519 so zero copy-pasting is needed, and
                  auto-starts / auto-stops when you open and close your Vercel site.
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(GH_ACTIONS_STEPS, 'actions')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              >
                {copied === 'actions' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'actions' ? 'Copied' : 'Copy Steps'}
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto whitespace-pre-wrap">
              {GH_ACTIONS_STEPS}
            </pre>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={lifecycleBusy}
                onClick={() => void runLifecycleAction('status', 'actions')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Server className="w-3.5 h-3.5" />
                Check Actions Runner
              </button>
              <button
                type="button"
                disabled={lifecycleBusy}
                onClick={() => void runLifecycleAction('start', 'actions')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Play className="w-3.5 h-3.5" />
                Start Actions Runner
              </button>
              <button
                type="button"
                disabled={lifecycleBusy}
                onClick={() => void runLifecycleAction('stop', 'actions')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600 text-white hover:bg-amber-700"
              >
                <Power className="w-3.5 h-3.5" />
                Stop Actions Runner
              </button>
            </div>
          </div>
        )}

        {providerTab === 'codespaces' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  GitHub Codespaces — Automatic Start on Vercel Open &amp; Automatic Stop on Close
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Add these 2 Environment Variables in <strong>Vercel → Settings → Environment Variables</strong>,
                  redeploy once, and enter <span className="font-mono">WAKE_SECRET</span> in DroidPocket&apos;s Cloud tab:
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(CODESPACES_ENV_GUIDE, 'env')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              >
                {copied === 'env' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'env' ? 'Copied' : 'Copy Env Vars'}
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto whitespace-pre-wrap">
              {CODESPACES_ENV_GUIDE}
            </pre>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={lifecycleBusy}
                onClick={() => void runLifecycleAction('status', 'codespaces')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Server className="w-3.5 h-3.5" />
                Check Codespace
              </button>
              <button
                type="button"
                disabled={lifecycleBusy}
                onClick={() => void runLifecycleAction('start', 'codespaces')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Play className="w-3.5 h-3.5" />
                Wake Codespace
              </button>
              <button
                type="button"
                disabled={lifecycleBusy}
                onClick={() => void runLifecycleAction('stop', 'codespaces')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600 text-white hover:bg-amber-700"
              >
                <Power className="w-3.5 h-3.5" />
                Stop Codespace
              </button>
            </div>
          </div>
        )}

        {providerTab === 'oracle' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Fastest Always-On Free Server (4 ARM64 OCPUs · 24 GB RAM · 24/7 Forever)
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Runs <strong>Redroid Android 16 + MindTheGapps Google Play Store</strong> natively
                  at 60 FPS with 0 boot wait because the VM stays online 24/7 for $0/month.
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(ORACLE_STEPS, 'oracle')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              >
                {copied === 'oracle' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'oracle' ? 'Copied' : 'Copy Commands'}
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto whitespace-pre-wrap">
              {ORACLE_STEPS}
            </pre>
          </div>
        )}

        {providerTab === 'local' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  DevPod (Open-Source devcontainer.json) · Local WSL2 / Linux KVM PC
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Run unlimited hours on any Linux/WSL2 PC or remote VM with <span className="font-mono">DevPod</span>{' '}
                  or directly via <span className="font-mono">start.sh</span> — prints a zero-signup{' '}
                  <span className="font-mono">trycloudflare.com</span> HTTPS URL so you can control it from anywhere:
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(DEVPOD_LOCAL_CMD, 'univ')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              >
                {copied === 'univ' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'univ' ? 'Copied' : 'Copy Command'}
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto whitespace-pre-wrap">
              {DEVPOD_LOCAL_CMD}
            </pre>
          </div>
        )}

        {lifecycleMsg && (
          <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono text-slate-700 dark:text-slate-200">
            {lifecycleMsg}
          </div>
        )}
      </div>

      {/* Why Firebase Studio / Cloud Shell / Colab free don't work */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          Why not Firebase Studio, Google Cloud Shell, Colab Free, or Hugging Face Spaces?
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Google closed new signups for <strong>Firebase Studio</strong> ahead of its March 2027
          sunset, and <strong>Google Cloud Shell / Colab Free / HF Spaces</strong> block{' '}
          <span className="font-mono">/dev/kvm</span> and <span className="font-mono">/dev/binder</span>{' '}
          (Android 16 API 36 requires hardware acceleration and refuses <span className="font-mono">-accel off</span>).
          By contrast, <strong>GitHub Actions <span className="font-mono">ubuntu-24.04</span></strong>,{' '}
          <strong>GitHub Codespaces</strong>, and <strong>Oracle Always Free ARM64</strong> expose
          real kernel acceleration today for $0.
        </p>
      </div>

      {/* Deploy to Vercel */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Cloud className="w-4 h-4 text-emerald-600" />
            Deploy Frontend + Auto-Start/Stop Serverless API to Vercel
          </div>
          <button
            type="button"
            onClick={() => copyText('npm run build && npx vercel --prod', 'cmd')}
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
    </div>
  );
};

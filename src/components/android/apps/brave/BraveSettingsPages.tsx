import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FileAudio,
  FileVideo,
  Info,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  Video,
  Wallet,
  Wifi,
  Zap,
} from 'lucide-react';
import { EXTRACTOR_SETUP, isExtractorConfigured } from './media';
import {
  DOWNLOAD_FOLDERS,
  SEARCH_ENGINES,
  type BraveSettings,
  type ShieldPrefKey,
} from './model';
import { SHIELD_PREF_META } from './shields';
import type { BraveController } from './useBrave';
import type { PageProps } from './BraveLibraryPages';
import { SandboxNote } from './BraveLibraryPages';
import {
  BraveMark,
  Chip,
  PageHeader,
  RowButton,
  SectionCard,
  SwitchRow,
  cx,
} from './ui';

const QUALITIES = ['2160p', '1080p', '720p', '480p', '360p'];

export const SettingsPage: React.FC<PageProps> = ({ brave, dark }) => {
  const settings = brave.settings;
  const [bridge, setBridge] = useState<boolean | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    isExtractorConfigured().then(setBridge);
  }, []);

  const set = <K extends keyof BraveSettings>(key: K, value: BraveSettings[K]) =>
    brave.updateSettingsValue(key, value);

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader dark={dark} title="Settings" subtitle="Shields · downloads · privacy" onBack={brave.backOrHome} />
      <div className="p-2.5 space-y-2">
        <SectionCard dark={dark} title="Search engine">
          <div className="space-y-0.5">
            {SEARCH_ENGINES.map((engine) => (
              <button
                key={engine.id}
                type="button"
                onClick={() => brave.setSearchEngine(engine.id)}
                className={cx('w-full flex items-center gap-2 px-1 py-1.5 rounded-lg text-left', dark ? 'hover:bg-slate-800' : 'hover:bg-slate-100')}
              >
                <span className="w-4 h-4 rounded-full flex items-center justify-center text-white text-[8px] font-bold shrink-0" style={{ background: engine.color }}>
                  {engine.short.charAt(0)}
                </span>
                <span className="flex-1 text-[11px] font-medium">{engine.label}</span>
                {settings.searchEngine === engine.id && <Check className="w-3.5 h-3.5 text-[#FB542B]" />}
              </button>
            ))}
          </div>
          <div className={cx('text-[9px] mt-1', dark ? 'text-slate-500' : 'text-slate-400')}>
            Tip: type <span className="font-mono">!w</span>, <span className="font-mono">!g</span> or{' '}
            <span className="font-mono">!d</span> in the address bar to search another engine once.
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Shields — global defaults">
          {SHIELD_PREF_META.map((meta) => (
            <ShieldSwitch
              key={meta.key}
              dark={dark}
              metaKey={meta.key}
              checked={settings[meta.key]}
              label={meta.label}
              detail={meta.detail}
              onChange={(value) => set(meta.key, value)}
            />
          ))}
        </SectionCard>

        <SectionCard dark={dark} title="Media downloads">
          <div className="mb-2">
            <div className={cx('text-[10px] font-medium mb-1', dark ? 'text-slate-300' : 'text-slate-700')}>Preferred video quality</div>
            <div className="flex flex-wrap gap-1">
              {QUALITIES.map((quality) => (
                <button
                  key={quality}
                  type="button"
                  onClick={() => set('preferredQuality', quality)}
                  className={cx(
                    'px-2 py-1 rounded-md text-[10px] font-medium border',
                    settings.preferredQuality === quality
                      ? 'bg-[#FB542B] border-[#FB542B] text-white'
                      : dark
                        ? 'border-slate-700 text-slate-300'
                        : 'border-slate-200 text-slate-600'
                  )}
                >
                  {quality}
                </button>
              ))}
            </div>
          </div>
          <FolderPicker
            dark={dark}
            label="Video folder"
            value={settings.videoFolder}
            onChange={(path) => set('videoFolder', path)}
          />
          <FolderPicker
            dark={dark}
            label="Audio folder"
            value={settings.audioFolder}
            onChange={(path) => set('audioFolder', path)}
          />
          <SwitchRow
            dark={dark}
            label="Add downloads to Playlist"
            detail="Finished audio/video also appear in Brave Playlist for offline playback."
            checked={settings.addToPlaylist}
            onChange={(value) => set('addToPlaylist', value)}
          />
        </SectionCard>

        <SectionCard
          dark={dark}
          title="Extractor bridge"
          action={
            <Chip dark={dark} tone={bridge ? 'green' : 'neutral'}>
              {bridge === null ? 'checking' : bridge ? 'connected' : 'not configured'}
            </Chip>
          }
        >
          <p className={cx('text-[9px] leading-snug', dark ? 'text-slate-400' : 'text-slate-500')}>
            YouTube / Vimeo / HLS downloads are resolved by a server-side cobalt-compatible extractor.
            Direct media files never need it.
          </p>
          <div className="flex items-center gap-1.5 mt-1.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`${EXTRACTOR_SETUP.env}=https://your-cobalt-instance.example`);
                  brave.showToast('Environment variable copied', 'success');
                } catch {
                  brave.showToast('Clipboard blocked', 'error');
                }
              }}
              className={cx('flex items-center gap-1 px-1.5 py-1 rounded-md border text-[9px] font-medium', dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600')}
            >
              <Copy className="w-2.5 h-2.5" /> Copy env var
            </button>
            <button
              type="button"
              onClick={() => brave.openInternal('downloads')}
              className="px-1.5 py-1 rounded-md bg-[#FB542B] text-white text-[9px] font-semibold"
            >
              Open downloads
            </button>
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Privacy">
          <SwitchRow
            dark={dark}
            label="Private tabs use Tor"
            detail="Shows a Tor badge on private tabs. Traffic modelling only in this sandbox."
            checked={settings.torInPrivate}
            onChange={(value) => set('torInPrivate', value)}
          />
          <SwitchRow
            dark={dark}
            label="Reader mode proxy"
            detail="Fetches readable article text via the public r.jina.ai proxy. The URL leaves this device."
            checked={settings.readerProxy}
            onChange={(value) => set('readerProxy', value)}
          />
        </SectionCard>

        <SectionCard dark={dark} title="New tab page">
          <SwitchRow
            dark={dark}
            label="Brave News"
            detail="Shows the curated sample feed under top sites."
            checked={settings.showNews}
            onChange={(value) => set('showNews', value)}
          />
          <SwitchRow
            dark={dark}
            label="Shields stats banner"
            detail="Live counter of blocked trackers on the new tab page."
            checked={settings.newTabStats}
            onChange={(value) => set('newTabStats', value)}
          />
        </SectionCard>

        <SectionCard dark={dark} title="Brave features">
          <RowButton dark={dark} icon={<Shield className="w-3.5 h-3.5" />} label="Shields" detail="Global stats and per-site overrides" onClick={() => brave.openInternal('shields-stats')} right={<ChevronRight className="w-3 h-3 text-slate-400" />} />
          <RowButton dark={dark} icon={<Coins className="w-3.5 h-3.5" />} label="Brave Rewards" detail="BAT sandbox ledger and creator tips" onClick={() => brave.openInternal('rewards')} right={<ChevronRight className="w-3 h-3 text-slate-400" />} />
          <RowButton dark={dark} icon={<Wallet className="w-3.5 h-3.5" />} label="Brave Wallet" detail="Watch-only sandbox portfolio" onClick={() => brave.openInternal('wallet')} right={<ChevronRight className="w-3 h-3 text-slate-400" />} />
          <RowButton dark={dark} icon={<Wifi className="w-3.5 h-3.5" />} label="VPN + Firewall" detail={brave.state.vpn.status === 'connected' ? 'Connected' : 'Off'} onClick={() => brave.openInternal('vpn')} right={<ChevronRight className="w-3 h-3 text-slate-400" />} />
          <RowButton
            dark={dark}
            icon={<Video className="w-3.5 h-3.5" />}
            label="Brave Talk"
            detail="Start a private call on talk.brave.com"
            onClick={() => window.open('https://talk.brave.com', '_blank', 'noopener,noreferrer')}
            right={<ExternalLink className="w-3 h-3 text-slate-400" />}
          />
          <RowButton
            dark={dark}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            label="Sync"
            detail="Device-local in this sandbox build"
          />
        </SectionCard>

        <SectionCard dark={dark} title="Data">
          <RowButton dark={dark} icon={<Trash2 className="w-3.5 h-3.5" />} label="Clear browsing history" detail={`${brave.state.history.length} entries`} onClick={brave.clearHistory} danger />
          <RowButton dark={dark} icon={<Shield className="w-3.5 h-3.5" />} label="Reset Shields counters" detail={`${brave.state.shieldStats.blockedTotal.toLocaleString()} blocked all-time`} onClick={brave.resetShieldStats} danger />
          <RowButton
            dark={dark}
            icon={<AlertTriangle className="w-3.5 h-3.5" />}
            label={confirmReset ? 'Tap again to reset everything' : 'Reset Brave to defaults'}
            detail="Clears tabs, history, rewards, VPN state and settings"
            onClick={() => {
              if (confirmReset) {
                brave.resetBrowser();
                setConfirmReset(false);
              } else {
                setConfirmReset(true);
                window.setTimeout(() => setConfirmReset(false), 4000);
              }
            }}
            danger
          />
        </SectionCard>

        <RowButton dark={dark} icon={<Info className="w-3.5 h-3.5" />} label="About Brave" detail="1.78 · DroidPocket build" onClick={() => brave.openInternal('about')} right={<ChevronRight className="w-3 h-3 text-slate-400" />} />
      </div>
    </div>
  );
};

function ShieldSwitch({
  dark,
  metaKey,
  checked,
  label,
  detail,
  onChange,
}: {
  dark: boolean;
  metaKey: ShieldPrefKey;
  checked: boolean;
  label: string;
  detail: string;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="py-0.5" data-shield={metaKey}>
      <SwitchRow dark={dark} label={label} detail={detail} checked={checked} onChange={onChange} />
    </div>
  );
}

function FolderPicker({
  dark,
  label,
  value,
  onChange,
}: {
  dark: boolean;
  label: string;
  value: string;
  onChange: (path: string) => void;
}) {
  return (
    <div className="mb-1.5">
      <div className={cx('text-[10px] font-medium mb-1', dark ? 'text-slate-300' : 'text-slate-700')}>{label}</div>
      <div className="flex flex-wrap gap-1">
        {DOWNLOAD_FOLDERS.map((folder) => (
          <button
            key={folder.path}
            type="button"
            onClick={() => onChange(folder.path)}
            className={cx(
              'px-1.5 py-0.5 rounded-md text-[9px] font-mono border',
              value === folder.path
                ? 'bg-[#FB542B] border-[#FB542B] text-white'
                : dark
                  ? 'border-slate-700 text-slate-400'
                  : 'border-slate-200 text-slate-500'
            )}
          >
            {folder.path}
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  About                                                                     */
/* -------------------------------------------------------------------------- */

export const AboutPage: React.FC<PageProps> = ({ brave, dark }) => (
  <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
    <PageHeader dark={dark} title="About Brave" subtitle="DroidPocket build" onBack={brave.backOrHome} />
    <div className="p-2.5 space-y-2">
      <div className={cx('rounded-2xl border p-3 text-center', dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200')}>
        <BraveMark size={40} className="mx-auto" />
        <div className="text-[14px] font-semibold mt-1.5">Brave 1.78.102</div>
        <div className={cx('text-[10px]', dark ? 'text-slate-400' : 'text-slate-500')}>
          Chromium 132 · Android 16 · DroidPocket image
        </div>
        <div className="flex justify-center gap-1 mt-1.5">
          <Chip dark={dark} tone="orange">Shields v3</Chip>
          <Chip dark={dark} tone="green">VPN model</Chip>
          <Chip dark={dark} tone="purple">Downloads</Chip>
        </div>
      </div>

      <SectionCard dark={dark} title="What works for real">
        <Feature dark={dark} icon={<Lock className="w-3 h-3" />} label="HTTPS upgrades, reader proxy, iframe browsing" detail="Pages render through the platform WebView; reader text is fetched live." />
        <Feature dark={dark} icon={<Download className="w-3 h-3" />} label="Direct media downloads" detail="Real bytes stream into IndexedDB at /sdcard and play offline in Media, Files and Playlist." />
        <Feature dark={dark} icon={<FileVideo className="w-3 h-3" />} label="Embedded video playback" detail="YouTube and Vimeo play inside the app through their privacy-friendly embeds." />
        <Feature dark={dark} icon={<FileAudio className="w-3 h-3" />} label="Local playlist" detail="Completed downloads play from the virtual disk without touching the network." />
      </SectionCard>

      <SectionCard dark={dark} title="What is modelled">
        <Feature dark={dark} icon={<ShieldCheck className="w-3 h-3" />} label="Shields blocklist" detail="Counts and blocked hostnames are derived from the site, not intercepted requests." />
        <Feature dark={dark} icon={<Wifi className="w-3 h-3" />} label="VPN tunnel" detail="Connect state, servers, kill switch and counters are UI state inside the emulator." />
        <Feature dark={dark} icon={<Coins className="w-3 h-3" />} label="Rewards & Wallet" detail="BAT balances and addresses are a local sandbox ledger with no keys or custody." />
        <Feature dark={dark} icon={<Zap className="w-3 h-3" />} label="Tor private tabs" detail="Private tabs skip history; the Tor badge is cosmetic." />
      </SectionCard>

      <SectionCard dark={dark} title="YouTube downloads">
        <p className={cx('text-[9px] leading-snug', dark ? 'text-slate-400' : 'text-slate-500')}>
          Browsers cannot read YouTube's streams: the player response is CORS-protected and URLs are
          signature-bound to the client. Brave therefore ships a serverless bridge that forwards to a
          cobalt-compatible extractor you host.
        </p>
        <div className={cx('mt-1.5 rounded-lg border p-1.5 font-mono text-[9px]', dark ? 'border-slate-800 bg-slate-950 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-600')}>
          {EXTRACTOR_SETUP.env}=https://cobalt.example
        </div>
        <button
          type="button"
          onClick={() => window.open('https://github.com/imputnet/cobalt', '_blank', 'noopener,noreferrer')}
          className="mt-1.5 flex items-center gap-1 text-[10px] font-semibold text-[#FB542B]"
        >
          <ExternalLink className="w-3 h-3" /> Self-host cobalt (GitHub)
        </button>
      </SectionCard>

      <RowButton
        dark={dark}
        icon={<ExternalLink className="w-3.5 h-3.5" />}
        label="Brave browser docs"
        detail="brave.com/brave-features"
        onClick={() => window.open('https://brave.com/brave-features/', '_blank', 'noopener,noreferrer')}
      />
      <SandboxNote dark={dark}>
        Brave is a trademark of Brave Software. This build is an independent emulator skin inside
        DroidPocket and is not affiliated with Brave.
      </SandboxNote>
    </div>
  </div>
);

function Feature({ dark, icon, label, detail }: { dark: boolean; icon: React.ReactNode; label: string; detail: string }) {
  return (
    <div className="flex items-start gap-1.5 py-1">
      <span className={cx('mt-0.5', dark ? 'text-[#FB542B]' : 'text-[#FB542B]')}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-[10px] font-medium">{label}</span>
        <span className={cx('block text-[9px] leading-snug', dark ? 'text-slate-500' : 'text-slate-500')}>{detail}</span>
      </span>
    </div>
  );
}

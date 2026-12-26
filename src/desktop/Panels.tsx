import {
  Ban,
  Bookmark,
  Check,
  ChevronLeft,
  Clock3,
  Download,
  ExternalLink,
  FileDown,
  FolderOpen,
  Gift,
  Globe2,
  History,
  LockKeyhole,
  Menu as MenuIcon,
  MonitorDown,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Trash2,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  SEARCH_ENGINES,
  VPN_REGIONS,
  vpnRegionById,
} from './model';
import { bridge } from './bridge';
import { formatBytes, formatDuration, hostLabel, relativeTime } from './format';
import type {
  AppInfo,
  Bookmark as BookmarkType,
  DesktopSettings,
  HistoryEntry,
  MediaAvailability,
  MediaJobProgress,
  MediaRepairProgress,
  MediaProbeResult,
  NativeDownload,
  RewardsState,
  VpnUiState,
} from './types';

/* -------------------------------------------------------------------------- */
/*  Shells                                                                    */
/* -------------------------------------------------------------------------- */

export function PanelFrame({
  title,
  subtitle,
  icon,
  onClose,
  children,
  side = 'right',
  width = 'w-[390px]',
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  side?: 'left' | 'right';
  width?: string;
}) {
  return (
    <div
      className={`absolute top-3 z-40 ${side === 'left' ? 'left-3' : 'right-3'} ${width} overflow-hidden rounded-2xl border border-white/10 bg-[#14171d]/97 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl`}
    >
      <div className="flex items-start gap-3 border-b border-white/[0.07] px-4 py-3.5">
        {icon && <div className="mt-0.5 text-[#2DD4BF]">{icon}</div>}
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
          {subtitle && <p className="mt-0.5 truncate text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
          aria-label="Close panel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[calc(100vh-190px)] overflow-y-auto p-4">{children}</div>
    </div>
  );
}

export function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
  width = 'max-w-2xl',
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  width?: string;
  footer?: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
      <div
        className={`flex max-h-[86vh] w-full ${width} flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#12151a] shadow-2xl`}
      >
        <div className="flex items-start gap-3 border-b border-white/[0.07] px-6 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-100">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="border-t border-white/[0.07] px-6 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Shields                                                                   */
/* -------------------------------------------------------------------------- */

export function ShieldsPanel({
  host,
  blocked,
  blockedHosts,
  enabled,
  httpsUpgrade,
  youtubeAds,
  siteDisabled,
  onToggleEnabled,
  onToggleHttps,
  onToggleYoutubeAds,
  onToggleSite,
  onClose,
}: {
  host: string;
  blocked: number;
  blockedHosts: string[];
  enabled: boolean;
  httpsUpgrade: boolean;
  youtubeAds: boolean;
  siteDisabled: boolean;
  onToggleEnabled: () => void;
  onToggleHttps: () => void;
  onToggleYoutubeAds: () => void;
  onToggleSite: () => void;
  onClose: () => void;
}) {
  return (
    <PanelFrame
      title="Shields"
      subtitle={host || 'No site loaded'}
      icon={<Shield className="h-5 w-5" />}
      onClose={onClose}
      side="left"
      width="w-[360px]"
    >
      <div className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-slate-500">Blocked on this page</p>
          <p className="text-2xl font-semibold text-white">{blocked.toLocaleString()}</p>
        </div>
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
            enabled && !siteDisabled ? 'bg-[#2DD4BF]/20 text-[#2DD4BF]' : 'bg-white/5 text-slate-500'
          }`}
        >
          {enabled && !siteDisabled ? <ShieldCheck className="h-5 w-5" /> : <ShieldOff className="h-5 w-5" />}
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <SettingRow
          label="Shields"
          description="Block ads and trackers before they load."
          checked={enabled}
          onChange={onToggleEnabled}
        />
        <SettingRow
          label="Block YouTube video ads"
          description="Hides ad slots and skips in-player ads on youtube.com. Best effort — YouTube changes its player often."
          checked={youtubeAds}
          onChange={onToggleYoutubeAds}
          disabled={!enabled}
        />
        <SettingRow
          label="Upgrade connections to HTTPS"
          description="HTTP addresses are rewritten to https:// when possible."
          checked={httpsUpgrade}
          onChange={onToggleHttps}
        />
        <SettingRow
          label={`Shields for ${host || 'this site'}`}
          description="Turn blocking off for one site when it breaks."
          checked={!siteDisabled}
          onChange={onToggleSite}
          disabled={!host}
        />
      </div>

      {blockedHosts.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Trackers stopped here
          </p>
          <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-black/20 p-2">
            {blockedHosts.map((entry) => (
              <div key={entry} className="flex items-center gap-2 px-1 py-0.5 text-[11px] text-slate-400">
                <Ban className="h-3 w-3 text-[#2DD4BF]" />
                <span className="truncate font-mono">{entry}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="mt-3 text-[10px] leading-relaxed text-slate-600">
        Blocking runs in Chromium’s network stack with a curated tracker list, plus a YouTube ad
        layer that cancels ad requests and skips in-player ads. It is not a full EasyList engine —
        turn Shields off per site if a login or video player breaks.
      </p>
    </PanelFrame>
  );
}

function SettingRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      disabled={disabled}
      className="flex w-full items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-left transition hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-40"
    >
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-slate-200">{label}</p>
        {description && <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{description}</p>}
      </div>
      <Toggle checked={checked} />
    </button>
  );
}

export function Toggle({ checked }: { checked: boolean }) {
  return (
    <span
      className={`relative h-5 w-9 shrink-0 rounded-full transition ${
        checked ? 'bg-[#2DD4BF]' : 'bg-slate-700'
      }`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${
          checked ? 'left-[18px]' : 'left-0.5'
        }`}
      />
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  Menu                                                                      */
/* -------------------------------------------------------------------------- */

export type MenuAction =
  | 'new-tab'
  | 'new-private'
  | 'bookmarks'
  | 'history'
  | 'downloads'
  | 'media'
  | 'vpn'
  | 'rewards'
  | 'settings'
  | 'open-downloads'
  | 'github'
  | 'about';

export function MenuPanel({
  onAction,
  onClose,
  privateTab,
  mediaAvailable,
}: {
  onAction: (action: MenuAction) => void;
  onClose: () => void;
  privateTab: boolean;
  mediaAvailable: boolean;
}) {
  const items: { id: MenuAction; label: string; icon: React.ReactNode; hint?: string; accent?: boolean }[] = [
    { id: 'new-tab', label: 'New tab', icon: <Plus className="h-4 w-4" />, hint: 'Ctrl+T' },
    { id: 'new-private', label: 'New private window', icon: <LockKeyhole className="h-4 w-4" />, hint: 'Ctrl+Shift+N' },
    { id: 'bookmarks', label: 'Bookmarks', icon: <Bookmark className="h-4 w-4" />, hint: 'Ctrl+Shift+O' },
    { id: 'history', label: 'History', icon: <History className="h-4 w-4" />, hint: 'Ctrl+H' },
    { id: 'downloads', label: 'Downloads', icon: <Download className="h-4 w-4" />, hint: 'Ctrl+J' },
    {
      id: 'media',
      label: 'Media extraction',
      icon: <Video className="h-4 w-4" />,
      hint: mediaAvailable ? 'engine ready' : 'engine missing',
      accent: true,
    },
    { id: 'vpn', label: 'VPN & proxy', icon: <Zap className="h-4 w-4" /> },
    { id: 'rewards', label: 'Rewards', icon: <Gift className="h-4 w-4" /> },
  ];

  return (
    <PanelFrame title="Vela Browser" subtitle={privateTab ? 'Private tab active' : 'On the record'} onClose={onClose} width="w-[330px]">
      <div className="space-y-0.5">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onAction(item.id)}
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] transition hover:bg-white/[0.06] ${
              item.accent ? 'text-[#2DD4BF]' : 'text-slate-300'
            }`}
          >
            <span className={item.accent ? 'text-[#2DD4BF]' : 'text-slate-500'}>{item.icon}</span>
            <span className="flex-1">{item.label}</span>
            {item.hint && <span className="text-[10px] text-slate-600">{item.hint}</span>}
          </button>
        ))}
      </div>

      <div className="my-2 h-px bg-white/[0.07]" />
      <div className="space-y-0.5">
        <button
          type="button"
          onClick={() => onAction('open-downloads')}
          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] text-slate-300 transition hover:bg-white/[0.06]"
        >
          <FolderOpen className="h-4 w-4 text-slate-500" />
          <span className="flex-1">Open downloads folder</span>
        </button>
        <button
          type="button"
          onClick={() => onAction('settings')}
          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] text-slate-300 transition hover:bg-white/[0.06]"
        >
          <Settings className="h-4 w-4 text-slate-500" />
          <span className="flex-1">Settings</span>
          <span className="text-[10px] text-slate-600">Ctrl+,</span>
        </button>
        <button
          type="button"
          onClick={() => onAction('github')}
          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] text-slate-300 transition hover:bg-white/[0.06]"
        >
          <ExternalLink className="h-4 w-4 text-slate-500" />
          <span className="flex-1">Project on GitHub</span>
        </button>
      </div>
    </PanelFrame>
  );
}

/* -------------------------------------------------------------------------- */
/*  Downloads                                                                 */
/* -------------------------------------------------------------------------- */

export function DownloadsPanel({
  downloads,
  mediaJobs,
  downloadDir,
  onAction,
  onCancelMedia,
  onOpenPath,
  onClear,
  onClose,
}: {
  downloads: NativeDownload[];
  mediaJobs: MediaJobProgress[];
  downloadDir: string;
  onAction: (id: string, action: string) => void;
  onCancelMedia: (id: string) => void;
  onOpenPath: (path: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const empty = downloads.length === 0 && mediaJobs.length === 0;

  return (
    <PanelFrame
      title="Downloads"
      subtitle={downloadDir || 'Vela Browser folder'}
      icon={<Download className="h-5 w-5" />}
      onClose={onClose}
      width="w-[400px]"
    >
      {downloadDir && (
        <button
          type="button"
          onClick={() => onOpenPath(downloadDir)}
          className="mb-3 flex w-full items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-[11px] text-slate-400 transition hover:bg-white/[0.05]"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span className="min-w-0 flex-1 truncate font-mono">{downloadDir}</span>
          <span className="text-slate-600">open</span>
        </button>
      )}

      {empty && (
        <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
          <FileDown className="mx-auto h-7 w-7 text-slate-600" />
          <p className="mt-2 text-sm text-slate-400">No downloads yet</p>
          <p className="mt-1 text-[11px] text-slate-600">
            Files land in the Vela Browser folder. YouTube and Vimeo pages can be extracted as MP4 or M4A.
          </p>
        </div>
      )}

      <div className="space-y-2">
        {mediaJobs.map((job) => (
          <DownloadCard
            key={job.id}
            name={job.title}
            detail={
              job.status === 'failed'
                ? job.error || 'Extraction failed'
                : job.status === 'cancelled'
                  ? 'Cancelled'
                  : job.status === 'completed'
                    ? job.filePath || 'Completed'
                    : job.note || `${job.percent.toFixed(0)}%`
            }
            details={job.status === 'failed' ? job.details : null}
            percent={job.percent}
            state={job.status}
            icon={<Video className="h-4 w-4" />}
            actions={
              <>
                {job.status === 'downloading' && (
                  <IconButton label="Cancel" onClick={() => onCancelMedia(job.id)}>
                    <X className="h-3.5 w-3.5" />
                  </IconButton>
                )}
                {job.status === 'completed' && job.filePath && (
                  <IconButton label="Open file" onClick={() => onOpenPath(job.filePath as string)}>
                    <Play className="h-3.5 w-3.5" />
                  </IconButton>
                )}
              </>
            }
          />
        ))}
        {downloads.map((download) => (
          <DownloadCard
            key={download.id}
            name={download.fileName}
            detail={
              download.state === 'progressing'
                ? `${formatBytes(download.received)}${download.total ? ` of ${formatBytes(download.total)}` : ''}`
                : download.state === 'completed'
                  ? `${formatBytes(download.received)} · saved`
                  : `${download.state}${download.total ? ` · ${formatBytes(download.total)}` : ''}`
            }
            percent={download.total ? (download.received / download.total) * 100 : 0}
            state={download.state}
            icon={<Download className="h-4 w-4" />}
            actions={
              <>
                {download.state === 'progressing' && (
                  <>
                    <IconButton label="Pause" onClick={() => onAction(download.id, 'pause')}>
                      <Pause className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton label="Cancel" onClick={() => onAction(download.id, 'cancel')}>
                      <X className="h-3.5 w-3.5" />
                    </IconButton>
                  </>
                )}
                {download.state !== 'progressing' && (
                  <IconButton label="Show in folder" onClick={() => onAction(download.id, 'reveal')}>
                    <FolderOpen className="h-3.5 w-3.5" />
                  </IconButton>
                )}
              </>
            }
          />
        ))}
      </div>

      {!empty && (
        <button
          type="button"
          onClick={onClear}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.07] py-2 text-[11px] text-slate-500 transition hover:bg-white/5 hover:text-slate-300"
        >
          <Trash2 className="h-3.5 w-3.5" /> Clear finished list
        </button>
      )}
    </PanelFrame>
  );
}

function DownloadCard({
  name,
  detail,
  details,
  percent,
  state,
  icon,
  actions,
}: {
  name: string;
  detail: string;
  details?: string | null;
  percent: number;
  state: string;
  icon: React.ReactNode;
  actions: React.ReactNode;
}) {
  const done = state === 'completed';
  const failed = state === 'failed' || state === 'interrupted' || state === 'cancelled';
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
      <div className="flex items-start gap-2.5">
        <span className={`mt-0.5 ${done ? 'text-emerald-400' : failed ? 'text-red-400' : 'text-[#2DD4BF]'}`}>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-medium text-slate-200" title={name}>
            {name}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-slate-500" title={detail}>
            {detail}
          </p>
        </div>
        <div className="flex items-center gap-1">{actions}</div>
      </div>
      {!done && !failed && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-[#2DD4BF] transition-[width]"
            style={{ width: `${Math.min(100, Math.max(3, percent))}%` }}
          />
        </div>
      )}
      {details && (
        <details className="mt-2 text-[10px] text-slate-500">
          <summary className="cursor-pointer select-none">Show yt-dlp output</summary>
          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-black/30 p-2 text-[10px] leading-relaxed">
            {details}
          </pre>
        </details>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className="rounded-md p-1.5 text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
    >
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  Media extraction                                                          */
/* -------------------------------------------------------------------------- */

export function MediaPanel({
  initialUrl,
  availability,
  jobs,
  onJobStarted,
  onAvailabilityChanged,
  onOpenDownloads,
  onToast,
  onClose,
}: {
  initialUrl: string;
  availability: MediaAvailability | null;
  jobs: MediaJobProgress[];
  onJobStarted: (job: MediaJobProgress) => void;
  onAvailabilityChanged: (next: MediaAvailability) => void;
  onOpenDownloads: () => void;
  onToast: (message: string) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<MediaProbeResult | null>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [errorDetails, setErrorDetails] = useState('');
  const [cookiesFromBrowser, setCookiesFromBrowser] = useState('vela');
  const [starting, setStarting] = useState(false);
  const [localAvailability, setLocalAvailability] = useState<MediaAvailability | null>(availability);
  const [repairing, setRepairing] = useState(false);
  const [repairState, setRepairState] = useState<MediaRepairProgress | null>(null);

  useEffect(() => {
    setLocalAvailability(availability);
  }, [availability]);

  useEffect(
    () => bridge.media.onRepairProgress((progress) => setRepairState(progress)),
    []
  );

  const installEngine = async () => {
    setRepairing(true);
    setError('');
    const response = await bridge.media.repair();
    setRepairing(false);
    const next = await bridge.media.available().catch(() => null);
    if (next) {
      setLocalAvailability(next);
      onAvailabilityChanged(next);
    }
    if (!response.ok) {
      const message = response.error || 'Could not install the media engine.';
      setRepairState({ stage: 'failed', percent: 100, message });
      setError(message);
      return;
    }
    setRepairState({ stage: 'ready', percent: 100, message: 'Media engine ready.' });
    onToast('Media engine installed — extraction is ready.');
    if (initialUrl) void probe(initialUrl);
  };

  const probe = async (target: string) => {
    const clean = target.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    setErrorDetails('');
    setResult(null);
    try {
      const response = await bridge.media.probe(clean, { cookiesFromBrowser });
      setResult(response);
      if (!response.ok) {
        setError(response.error || 'Could not analyse that page.');
        setErrorDetails(response.details || '');
        return;
      }
      const preferred = response.options.find((option) => option.id === 'best') ?? response.options[0];
      setSelected(preferred?.id ?? '');
    } catch (probeError) {
      setError(probeError instanceof Error ? probeError.message : 'Probe failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialUrl) void probe(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl]);

  const activeJob = useMemo(
    () => jobs.find((job) => job.sourceUrl === (result?.webpageUrl || url) && job.status === 'downloading'),
    [jobs, result?.webpageUrl, url]
  );

  const start = async () => {
    const option = result?.options.find((entry) => entry.id === selected);
    if (!option || !result) return;
    setStarting(true);
    const target = result.webpageUrl || url;
    const response = await bridge.media.download({
      url: target,
      selector: option.selector,
      title: result.title || 'Media',
      cookiesFromBrowser,
    });
    setStarting(false);
    if (!response.ok || !response.id) {
      setError(response.error || 'Could not start the extraction.');
      return;
    }
    onJobStarted({
      id: response.id,
      title: result.title || 'Media',
      sourceUrl: target,
      percent: 0,
      status: 'downloading',
      kind: 'media',
      filePath: null,
      error: null,
    });
    onToast(`Extracting ${option.label.toLowerCase()}…`);
  };

  return (
    <ModalFrame
      title="Media extraction"
      subtitle="YouTube, Vimeo and ~1,800 other sites via bundled yt-dlp"
      onClose={onClose}
      width="max-w-xl"
    >
      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0d1014] px-3 py-2">
        <Globe2 className="h-4 w-4 shrink-0 text-slate-500" />
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void probe(url);
          }}
          placeholder="https://www.youtube.com/watch?v=…"
          className="min-w-0 flex-1 bg-transparent text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none"
          spellCheck={false}
        />
        <button
          type="button"
          onClick={() => void probe(url)}
          disabled={loading}
          className="rounded-lg bg-[#2DD4BF] px-3 py-1.5 text-xs font-semibold text-[#04211f] transition hover:bg-[#5EEAD4] disabled:opacity-50"
        >
          {loading ? 'Analysing…' : 'Analyse'}
        </button>
      </div>

      <div className="mt-2 space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <span>If the site asks you to sign in:</span>
          <select
            value={cookiesFromBrowser}
            onChange={(event) => setCookiesFromBrowser(event.target.value)}
            className="rounded-md border border-white/10 bg-[#0d1014] px-2 py-1 text-[11px] text-slate-200 focus:border-[#2DD4BF]/60 focus:outline-none"
          >
            <option value="vela">Use Vela Browser (this app)</option>
            <option value="">No cookies</option>
            <option value="chrome">Use Chrome cookies</option>
            <option value="edge">Use Edge cookies</option>
            <option value="firefox">Use Firefox cookies</option>
            <option value="brave">Use Brave cookies</option>
          </select>
        </div>
        <p className="text-[10px] leading-relaxed text-slate-600">
          {cookiesFromBrowser === 'vela'
            ? 'Sign in to the site in a normal Vela tab first. Vela passes only that site’s cookies to the downloader in a temporary file, then deletes it when the job ends.'
            : 'Cookies are read directly from the browser you choose.'}
        </p>
      </div>

      {localAvailability && !localAvailability.ytDlp && (
        <div className="mt-3 rounded-xl border border-[#2DD4BF]/25 bg-[#2DD4BF]/5 p-3">
          <div className="flex items-start gap-2.5">
            <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF]" />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-semibold text-slate-100">Install the media engine</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                It ships inside this app as a protected copy. Installing extracts that copy, or downloads it
                once if Windows removed the file.
              </p>
              <button
                type="button"
                onClick={() => void installEngine()}
                disabled={repairing}
                className="mt-2 rounded-lg bg-[#2DD4BF] px-3 py-1.5 text-[11px] font-semibold text-[#04211f] transition hover:bg-[#5EEAD4] disabled:opacity-50"
              >
                {repairing ? 'Installing…' : 'Install media engine'}
              </button>
              {repairState && (
                <div className="mt-2">
                  <p className={`text-[10px] ${repairState.stage === 'failed' ? 'text-red-300' : 'text-slate-500'}`}>
                    {repairState.message}
                  </p>
                  {repairState.stage !== 'ready' && repairState.stage !== 'failed' && (
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#2DD4BF] transition-[width]"
                        style={{ width: `${Math.max(4, repairState.percent)}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-xl border border-red-400/25 bg-red-400/10 px-3 py-2 text-[11px] leading-relaxed text-red-200">
          <p>{error}</p>
          {errorDetails && (
            <details className="mt-1.5 text-red-200/80">
              <summary className="cursor-pointer select-none">Show yt-dlp output</summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-black/25 p-2 text-[10px] leading-relaxed">
                {errorDetails}
              </pre>
            </details>
          )}
        </div>
      )}

      {loading && (
        <div className="mt-4 space-y-2">
          <div className="h-4 w-2/3 animate-pulse rounded bg-white/10" />
          <div className="h-24 animate-pulse rounded-xl bg-white/5" />
          <div className="h-10 animate-pulse rounded-lg bg-white/5" />
        </div>
      )}

      {result?.ok && (
        <div className="mt-4">
          <div className="flex gap-3">
            {result.thumbnail && (
              <img
                src={result.thumbnail}
                alt=""
                className="h-20 w-32 shrink-0 rounded-xl object-cover"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="min-w-0">
              <h3 className="line-clamp-2 text-sm font-semibold text-slate-100">{result.title}</h3>
              <p className="mt-1 text-[11px] text-slate-500">
                {[result.uploader, formatDuration(result.duration || 0), result.extractor]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="mt-1 text-[10px] text-slate-600">
                {result.ffmpeg ? 'ffmpeg detected — merged HD formats enabled' : 'No ffmpeg — single-file formats only'}
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-1.5">
            {result.options.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setSelected(option.id)}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                  selected === option.id
                    ? 'border-[#2DD4BF]/60 bg-[#2DD4BF]/10'
                    : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]'
                }`}
              >
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                    selected === option.id ? 'border-[#2DD4BF] bg-[#2DD4BF]' : 'border-slate-600'
                  }`}
                >
                  {selected === option.id && <Check className="h-2.5 w-2.5 text-[#04211f]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-medium text-slate-200">{option.label}</span>
                  {option.note && <span className="block text-[10px] text-slate-500">{option.note}</span>}
                </span>
                {option.kind === 'audio' ? (
                  <FileDown className="h-3.5 w-3.5 text-slate-500" />
                ) : (
                  <Video className="h-3.5 w-3.5 text-slate-500" />
                )}
              </button>
            ))}
          </div>

          {activeJob && (
            <div className="mt-3 rounded-xl border border-[#2DD4BF]/25 bg-[#2DD4BF]/5 p-3">
              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <span className="truncate">Extracting…</span>
                <span>{activeJob.percent.toFixed(0)}%</span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-[#2DD4BF]"
                  style={{ width: `${Math.max(4, activeJob.percent)}%` }}
                />
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void start()}
              disabled={!selected || starting}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#2DD4BF] px-4 py-2.5 text-sm font-semibold text-[#04211f] transition hover:bg-[#5EEAD4] disabled:opacity-50"
            >
              <MonitorDown className="h-4 w-4" />
              {starting ? 'Starting…' : 'Download'}
            </button>
            <button
              type="button"
              onClick={onOpenDownloads}
              className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-slate-300 transition hover:bg-white/5"
            >
              Downloads
            </button>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
            Only download media you have the rights to. Sites’ terms of service still apply.
          </p>
        </div>
      )}
    </ModalFrame>
  );
}

/* -------------------------------------------------------------------------- */
/*  VPN                                                                       */
/* -------------------------------------------------------------------------- */

export function VpnPanel({
  vpn,
  onConnect,
  onDisconnect,
  onRegion,
  onOptions,
  onApplyProxy,
  onToast,
  onClose,
}: {
  vpn: VpnUiState;
  onConnect: () => void;
  onDisconnect: () => void;
  onRegion: (id: string) => void;
  onOptions: (patch: Partial<VpnUiState>) => void;
  onApplyProxy: (enabled: boolean, rules: string) => Promise<{ ok: boolean; error?: string }>;
  onToast: (message: string) => void;
  onClose: () => void;
}) {
  const [proxyDraft, setProxyDraft] = useState(vpn.proxyRules || 'socks5://127.0.0.1:1080');
  const [busy, setBusy] = useState(false);
  const region = vpnRegionById(vpn.regionId);
  const connected = vpn.status === 'connected';

  const applyProxy = async () => {
    setBusy(true);
    const result = await onApplyProxy(!vpn.proxyEnabled, proxyDraft);
    setBusy(false);
    if (result.ok) {
      onToast(vpn.proxyEnabled ? 'Proxy routing disabled' : `Traffic routed through ${proxyDraft}`);
    }
  };

  return (
    <ModalFrame title="VPN & proxy" subtitle="Connection control for this browser session" onClose={onClose} width="max-w-lg">
      <div className="rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#1a1f27] to-[#12151a] p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
                connected ? 'bg-emerald-400/15 text-emerald-400' : 'bg-white/5 text-slate-500'
              }`}
            >
              <Zap className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-100">
                {vpn.status === 'connecting' ? 'Connecting…' : connected ? 'Tunnel active' : 'Tunnel off'}
              </p>
              <p className="text-[11px] text-slate-500">
                {connected ? `${region.flag} ${region.city}, ${region.country}` : 'Choose a region and connect'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={connected ? onDisconnect : onConnect}
            disabled={vpn.status === 'connecting'}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              connected
                ? 'border border-white/15 text-slate-200 hover:bg-white/5'
                : 'bg-[#2DD4BF] text-[#04211f] hover:bg-[#5EEAD4]'
            } disabled:opacity-50`}
          >
            {connected ? 'Disconnect' : vpn.status === 'connecting' ? 'Please wait' : 'Connect'}
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <SettingRow
            label="Firewall"
            description="Block non-tunnel traffic"
            checked={vpn.firewall}
            onChange={() => onOptions({ firewall: !vpn.firewall })}
          />
          <SettingRow
            label="Kill switch"
            description="Drop traffic if the tunnel drops"
            checked={vpn.killSwitch}
            onChange={() => onOptions({ killSwitch: !vpn.killSwitch })}
          />
        </div>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Region</p>
        <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-xl border border-white/[0.06] p-1.5">
          {VPN_REGIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onRegion(item.id)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition ${
                vpn.regionId === item.id ? 'bg-[#2DD4BF]/10 text-[#2DD4BF]' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <span>{item.flag}</span>
              <span className="flex-1 truncate">
                {item.city}
                <span className="text-slate-500"> · {item.country}</span>
              </span>
              <span className="text-[10px] text-slate-600">{item.latencyMs} ms</span>
              {vpn.regionId === item.id && <Check className="h-3 w-3" />}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
        <div className="flex items-center gap-2 text-[12px] font-medium text-slate-200">
          <Globe2 className="h-3.5 w-3.5 text-[#2DD4BF]" /> Route traffic through a real proxy
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
          The region list is a product prototype. Actual routing uses Chromium’s proxy stack: point it at
          your own SOCKS5/HTTP proxy (for example a WireGuard → SOCKS bridge).
        </p>
        <div className="mt-2 flex gap-2">
          <input
            value={proxyDraft}
            onChange={(event) => setProxyDraft(event.target.value)}
            placeholder="socks5://127.0.0.1:1080"
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d1014] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 placeholder:text-slate-600 focus:border-[#2DD4BF]/50 focus:outline-none"
            spellCheck={false}
          />
          <button
            type="button"
            onClick={() => void applyProxy()}
            disabled={busy}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
              vpn.proxyEnabled
                ? 'border border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                : 'bg-white/10 text-slate-200 hover:bg-white/15'
            }`}
          >
            {busy ? '…' : vpn.proxyEnabled ? 'Proxy on' : 'Enable proxy'}
          </button>
        </div>
        {vpn.proxyError && <p className="mt-1.5 text-[10px] text-red-300">{vpn.proxyError}</p>}
      </div>
    </ModalFrame>
  );
}

/* -------------------------------------------------------------------------- */
/*  Rewards                                                                   */
/* -------------------------------------------------------------------------- */

export function RewardsPanel({
  rewards,
  onClaim,
  onClose,
}: {
  rewards: RewardsState;
  onClaim: () => void;
  onClose: () => void;
}) {
  return (
    <PanelFrame
      title="Vela Rewards"
      subtitle="Sample ledger · stored on this device"
      icon={<Gift className="h-5 w-5" />}
      onClose={onClose}
      width="w-[360px]"
    >
      <div className="rounded-2xl border border-[#2DD4BF]/20 bg-gradient-to-br from-[#2DD4BF]/15 to-transparent p-4">
        <p className="text-[10px] uppercase tracking-[0.18em] text-[#2DD4BF]">BAT balance</p>
        <p className="mt-1 text-3xl font-semibold text-white">{rewards.bat.toFixed(2)}</p>
        <p className="mt-1 text-[11px] text-slate-400">
          {rewards.ads} sample ads this session · {rewards.earned.toFixed(2)} BAT earned
        </p>
        <button
          type="button"
          onClick={onClaim}
          className="mt-3 w-full rounded-xl bg-[#2DD4BF] py-2 text-xs font-semibold text-[#04211f] transition hover:bg-[#5EEAD4]"
        >
          Watch a sample ad · earn BAT
        </button>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Activity</p>
        <div className="space-y-1">
          {rewards.activity.slice(0, 8).map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-2 rounded-lg border border-white/[0.05] px-2.5 py-1.5 text-[11px]"
            >
              <Sparkles className="h-3 w-3 text-amber-400" />
              <span className="min-w-0 flex-1 truncate text-slate-300">{entry.label}</span>
              <span className={entry.amount >= 0 ? 'text-emerald-400' : 'text-slate-500'}>
                {entry.amount >= 0 ? '+' : ''}
                {entry.amount.toFixed(2)}
              </span>
              <span className="text-[9px] text-slate-600">{relativeTime(entry.at)}</span>
            </div>
          ))}
        </div>
      </div>

      <p className="mt-3 text-[10px] leading-relaxed text-slate-600">
        Rewards here is a local prototype ledger, not a custodial wallet. No BAT is transferred and no
        ad network is contacted.
      </p>
    </PanelFrame>
  );
}

/* -------------------------------------------------------------------------- */
/*  History & bookmarks                                                       */
/* -------------------------------------------------------------------------- */

export function HistoryPanel({
  history,
  onOpen,
  onClear,
  onClose,
}: {
  history: HistoryEntry[];
  onOpen: (url: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  return (
    <PanelFrame title="History" subtitle={`${history.length} entries · private tabs excluded`} icon={<Clock3 className="h-5 w-5" />} onClose={onClose}>
      {history.length === 0 ? (
        <EmptyState icon={<History className="h-7 w-7" />} title="No history yet" text="Normal tabs record visits locally. Nothing leaves this machine." />
      ) : (
        <div className="space-y-1">
          {history.slice(0, 100).map((entry) => (
            <div key={entry.id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
              <Globe2 className="h-3.5 w-3.5 shrink-0 text-slate-600" />
              <button
                type="button"
                onClick={() => onOpen(entry.url)}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-[12px] text-slate-200">{entry.title}</span>
                <span className="block truncate text-[10px] text-slate-600">
                  {hostLabel(entry.url)} · {relativeTime(entry.visitedAt)}
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
      {history.length > 0 && (
        <button
          type="button"
          onClick={onClear}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.07] py-2 text-[11px] text-slate-500 transition hover:bg-white/5 hover:text-slate-300"
        >
          <Trash2 className="h-3.5 w-3.5" /> Clear history
        </button>
      )}
    </PanelFrame>
  );
}

export function BookmarksPanel({
  bookmarks,
  onOpen,
  onRemove,
  onClose,
}: {
  bookmarks: BookmarkType[];
  onOpen: (url: string) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <PanelFrame title="Bookmarks" subtitle={`${bookmarks.length} saved`} icon={<Bookmark className="h-5 w-5" />} onClose={onClose}>
      {bookmarks.length === 0 ? (
        <EmptyState icon={<Bookmark className="h-7 w-7" />} title="Nothing saved yet" text="Use the star in the address bar to save a page." />
      ) : (
        <div className="space-y-1">
          {bookmarks.map((bookmark) => (
            <div key={bookmark.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
              <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#2DD4BF]" />
              <button type="button" onClick={() => onOpen(bookmark.url)} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[12px] text-slate-200">{bookmark.title}</span>
                <span className="block truncate text-[10px] text-slate-600">{hostLabel(bookmark.url)}</span>
              </button>
              <button
                type="button"
                onClick={() => onRemove(bookmark.id)}
                className="rounded p-1 text-slate-600 opacity-0 transition hover:bg-white/10 hover:text-red-400 group-hover:opacity-100"
                aria-label="Remove bookmark"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </PanelFrame>
  );
}

function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center text-slate-600">{icon}</div>
      <p className="mt-2 text-sm text-slate-400">{title}</p>
      <p className="mx-auto mt-1 max-w-[240px] text-[11px] leading-relaxed text-slate-600">{text}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Settings                                                                  */
/* -------------------------------------------------------------------------- */

export function SettingsModal({
  settings,
  appInfo,
  downloadDir,
  shieldsEnabled,
  onUpdate,
  onSearchEngine,
  onClearData,
  onOpenPath,
  onOpenExternal,
  onOpenMedia,
  onClose,
}: {
  settings: DesktopSettings;
  appInfo: AppInfo | null;
  downloadDir: string;
  shieldsEnabled: boolean;
  onUpdate: (patch: Partial<DesktopSettings>) => void;
  onSearchEngine: (engine: DesktopSettings['searchEngine']) => void;
  onClearData: () => void;
  onOpenPath: (path: string) => void;
  onOpenExternal: (url: string) => void;
  onOpenMedia: () => void;
  onClose: () => void;
}) {
  return (
    <ModalFrame
      title="Settings"
      subtitle="Everything is stored locally in this Windows app"
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600">
          <span>
            v{appInfo?.version ?? '0.1.0'} · Electron {appInfo?.electron ?? '—'} · {appInfo?.platform ?? 'web'}
          </span>
          <span>Unofficial prototype · no telemetry</span>
        </div>
      }
    >
      <Section title="Search & new tab">
        <div className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
          <Search className="h-4 w-4 text-slate-500" />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-slate-200">Default search engine</p>
            <p className="text-[10px] text-slate-500">Used for address-bar queries</p>
          </div>
          <select
            value={settings.searchEngine}
            onChange={(event) => onSearchEngine(event.target.value as DesktopSettings['searchEngine'])}
            className="rounded-lg border border-white/10 bg-[#0d1014] px-2 py-1.5 text-[11px] text-slate-300 focus:outline-none"
          >
            {SEARCH_ENGINES.map((engine) => (
              <option key={engine.id} value={engine.id}>
                {engine.label}
              </option>
            ))}
          </select>
        </div>
        <SettingRow
          label="Vela Brief on the new tab"
          description="Show the curated sample cards."
          checked={settings.showNews}
          onChange={() => onUpdate({ showNews: !settings.showNews })}
        />
      </Section>

      <Section title="Shields">
        <SettingRow
          label="Block ads and trackers"
          description="Applied to both normal and private tabs."
          checked={shieldsEnabled}
          onChange={() => onUpdate({ shieldsEnabled: !shieldsEnabled })}
        />
        <SettingRow
          label="Upgrade to HTTPS"
          description="Rewrite http:// addresses when the site supports it."
          checked={settings.httpsUpgrade}
          onChange={() => onUpdate({ httpsUpgrade: !settings.httpsUpgrade })}
        />
        <SettingRow
          label="Shield counter in the address bar"
          description="Show how many requests were stopped on each page."
          checked={settings.showShieldBadge}
          onChange={() => onUpdate({ showShieldBadge: !settings.showShieldBadge })}
        />
      </Section>

      <Section title="Downloads">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
          <p className="text-[12px] font-medium text-slate-200">Save location</p>
          <p className="mt-0.5 break-all font-mono text-[10px] text-slate-500">{downloadDir || 'Downloads/Vela Browser'}</p>
          <button
            type="button"
            onClick={() => onOpenPath(downloadDir)}
            className="mt-2 flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] text-slate-200 transition hover:bg-white/15"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Open folder
          </button>
        </div>
        <InfoRow
          icon={<Video className="h-3.5 w-3.5" />}
          label="Media extractor"
          value={appInfo?.ytDlp ? 'installed and verified' : 'not installed — open Media to repair'}
          tone={appInfo?.ytDlp ? 'good' : 'warn'}
        />
        <InfoRow
          icon={<Sparkles className="h-3.5 w-3.5" />}
          label="ffmpeg"
          value={appInfo?.ffmpeg ? 'detected on PATH — HD merges enabled' : 'not detected — single-file formats only'}
          tone={appInfo?.ffmpeg ? 'good' : 'muted'}
        />
        <button
          type="button"
          onClick={onOpenMedia}
          className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:bg-white/5"
        >
          <Video className="h-3.5 w-3.5 text-[#2DD4BF]" /> Open media extraction
        </button>
        <p className="px-1 text-[10px] leading-relaxed text-slate-600">
          The engine ships inside the app. If Windows removes it, open Media and press Install media engine.
          Install ffmpeg yourself for 1080p+ merges; the browser detects it automatically.
        </p>
      </Section>

      <Section title="Privacy">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
          <p className="text-[12px] font-medium text-slate-200">Clear browsing data</p>
          <p className="mt-0.5 text-[10px] text-slate-500">Removes history, shield counters and the sample rewards ledger.</p>
          <button
            type="button"
            onClick={onClearData}
            className="mt-2 flex items-center gap-1.5 rounded-lg border border-red-400/30 bg-red-400/10 px-2.5 py-1.5 text-[11px] text-red-300 transition hover:bg-red-400/15"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Clear now
          </button>
        </div>
        <InfoRow
          icon={<LockKeyhole className="h-3.5 w-3.5" />}
          label="Private tabs"
          value="Use an in-memory Chromium partition; nothing is written to history"
          tone="good"
        />
        <InfoRow
          icon={<Shield className="h-3.5 w-3.5" />}
          label="Permissions"
          value="Camera, microphone, fullscreen and notifications only"
          tone="muted"
        />
      </Section>

      <Section title="About this build">
        <p className="text-[11px] leading-relaxed text-slate-400">
          Vela Browser is an independent browser built in this repository: Electron + Chromium underneath,
          its own interface, icon and product defaults. Shields, Rewards and the VPN panel are Vela features
          — its own product, with no branding borrowed from another browser.
        </p>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
          Windows SmartScreen will warn about an unsigned EXE. Choose <em>More info → Run anyway</em>. The
          portable build stores its profile under your Windows user data folder and keeps downloads in
          Documents-style Downloads → Vela Browser.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenMedia}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:bg-white/5"
          >
            <Video className="h-3.5 w-3.5 text-[#2DD4BF]" /> Media extraction
          </button>
          <button
            type="button"
            onClick={() => onOpenExternal('https://duckduckgo.com')}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:bg-white/5"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Default search
          </button>
        </div>
      </Section>

      <Section title="Keyboard shortcuts">
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          {[
            ['New tab', 'Ctrl + T'],
            ['New private tab', 'Ctrl + Shift + N'],
            ['Close tab', 'Ctrl + W'],
            ['Focus address bar', 'Ctrl + L'],
            ['Reload', 'Ctrl + R'],
            ['Downloads', 'Ctrl + J'],
            ['History', 'Ctrl + H'],
            ['Settings', 'Ctrl + ,'],
          ].map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between rounded-lg border border-white/[0.05] px-2 py-1.5">
              <span className="text-slate-400">{label}</span>
              <span className="font-mono text-[10px] text-slate-500">{keys}</span>
            </div>
          ))}
        </div>
      </Section>
    </ModalFrame>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 last:mb-0">
      <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">{title}</h3>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function InfoRow({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: 'good' | 'warn' | 'muted';
}) {
  const color = tone === 'good' ? 'text-emerald-400' : tone === 'warn' ? 'text-amber-400' : 'text-slate-500';
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
      <span className={`mt-0.5 ${color}`}>{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-slate-200">{label}</p>
        <p className="text-[10px] leading-snug text-slate-500">{value}</p>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  FileAudio,
  FileVideo,
  History as HistoryIcon,
  Info,
  ListVideo,
  Loader2,
  Plus,
  RotateCw,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import { formatBytes } from '../../../../utils/virtualFs';
import {
  type MediaFormat,
  describeFormatSize,
  downloadManager,
  isExtractorConfigured,
} from './media';
import { DOWNLOAD_FOLDERS, hostOf, prettyHost, vpnRegionById } from './model';
import {
  SHIELD_PREF_META,
  effectiveShieldPrefs,
  groupBlockedItems,
} from './shields';
import type { BraveController } from './useBrave';
import { useMediaProbe } from './useMediaProbe';
import {
  BraveMark,
  Chip,
  ProgressBar,
  Segmented,
  Sheet,
  SiteAvatar,
  Toggle,
  cx,
} from './ui';

/* -------------------------------------------------------------------------- */
/*  Menu                                                                      */
/* -------------------------------------------------------------------------- */

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  dark: boolean;
  brave: BraveController;
}

const MENU_GRID = [
  { key: 'newtab', label: 'New tab', icon: Plus },
  { key: 'private', label: 'Private', icon: EyeOff },
  { key: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { key: 'history', label: 'History', icon: Clock },
  { key: 'downloads', label: 'Downloads', icon: Download },
  { key: 'vpn', label: 'VPN', icon: Wifi },
  { key: 'rewards', label: 'Rewards', icon: Coins },
  { key: 'wallet', label: 'Wallet', icon: Wallet },
  { key: 'playlist', label: 'Playlist', icon: ListVideo },
  { key: 'shields', label: 'Shields', icon: ShieldCheck },
  { key: 'settings', label: 'Settings', icon: Settings },
  { key: 'about', label: 'About', icon: Info },
] as const;

export const MenuSheet: React.FC<OverlayProps & { onDownloadVideo: () => void }> = ({
  open,
  onClose,
  dark,
  brave,
  onDownloadVideo,
}) => {
  const tab = brave.activeTab;
  const url = tab?.url ?? '';
  const canShare = Boolean(url) && !url.startsWith('brave://');
  const vpnConnected = brave.state.vpn.status === 'connected';
  const region = vpnRegionById(brave.state.vpn.regionId);
  const bookmarked = brave.isBookmarked(url);

  const handleGrid = (key: (typeof MENU_GRID)[number]['key']) => {
    onClose();
    if (key === 'newtab') brave.openNewTab(false);
    else if (key === 'private') brave.openNewTab(true);
    else if (key === 'shields') brave.openInternal('shields-stats');
    else brave.openInternal(key);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dark={dark}
      title="Brave menu"
      subtitle={vpnConnected ? `VPN protected · ${region.flag} ${region.city}` : 'Shields up · VPN off'}
      maxHeight="90%"
      leading={<BraveMark size={26} />}
    >
      <div className="grid grid-cols-4 gap-1.5">
        {MENU_GRID.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleGrid(item.key)}
              className={cx(
                'flex flex-col items-center gap-1 py-2 rounded-xl border',
                dark ? 'bg-slate-900 border-slate-800 hover:bg-slate-800' : 'bg-slate-50 border-slate-200 hover:bg-white'
              )}
            >
              <Icon className="w-4 h-4 text-[#FB542B]" />
              <span className="text-[9px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className={cx('mt-2 rounded-xl border divide-y overflow-hidden', dark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-100')}>
        <MenuRow
          dark={dark}
          icon={<Download className="w-3.5 h-3.5" />}
          label="Download video on this page"
          detail={url && canShare ? prettyHost(url) : 'Open a page first'}
          highlight
          onClick={() => {
            onClose();
            onDownloadVideo();
          }}
        />
        <MenuRow
          dark={dark}
          icon={<Bookmark className="w-3.5 h-3.5" />}
          label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
          onClick={() => {
            if (url) brave.toggleBookmark(url, tab?.title ?? prettyHost(url));
            onClose();
          }}
        />
        <MenuRow
          dark={dark}
          icon={<Sparkles className="w-3.5 h-3.5" />}
          label={tab?.reader ? 'Exit reader mode' : 'Reader mode'}
          detail={brave.settings.readerProxy ? 'Text-only view via proxy' : 'Requires enabling the reader proxy'}
          onClick={() => {
            brave.toggleReader(!tab?.reader);
            onClose();
          }}
        />
        <MenuRow
          dark={dark}
          icon={<Copy className="w-3.5 h-3.5" />}
          label="Copy link"
          onClick={async () => {
            if (!canShare) return;
            try {
              await navigator.clipboard.writeText(url);
              brave.showToast('Link copied', 'success');
            } catch {
              brave.showToast('Clipboard blocked in this frame', 'error');
            }
            onClose();
          }}
        />
        <MenuRow
          dark={dark}
          icon={<ExternalLink className="w-3.5 h-3.5" />}
          label="Open in a real tab"
          onClick={() => {
            if (canShare) window.open(url, '_blank', 'noopener,noreferrer');
            onClose();
          }}
        />
        <MenuRow
          dark={dark}
          icon={<X className="w-3.5 h-3.5" />}
          label="Close this tab"
          danger
          onClick={() => {
            if (tab) brave.closeTab(tab.id);
            onClose();
          }}
        />
      </div>

      <div className={cx('mt-2 text-center text-[9px]', dark ? 'text-slate-600' : 'text-slate-400')}>
        Brave 1.78 · {vpnConnected ? 'VPN on' : 'VPN off'} · {brave.tabs.length} tab
        {brave.tabs.length === 1 ? '' : 's'}
      </div>
    </Sheet>
  );
};

function MenuRow({
  dark,
  icon,
  label,
  detail,
  onClick,
  highlight,
  danger,
}: {
  dark: boolean;
  icon: React.ReactNode;
  label: string;
  detail?: string;
  onClick: () => void;
  highlight?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'w-full flex items-center gap-2.5 px-2 py-2 text-left',
        dark ? 'hover:bg-slate-900' : 'hover:bg-slate-50',
        highlight && 'bg-[#FB542B]/5'
      )}
    >
      <span className={cx(danger ? 'text-red-500' : highlight ? 'text-[#FB542B]' : dark ? 'text-slate-400' : 'text-slate-500')}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className={cx('block text-[11px] font-medium truncate', danger ? 'text-red-500' : '')}>{label}</span>
        {detail && <span className={cx('block text-[9px] truncate', dark ? 'text-slate-500' : 'text-slate-500')}>{detail}</span>}
      </span>
      <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  Tab switcher                                                              */
/* -------------------------------------------------------------------------- */

export const TabSwitcher: React.FC<OverlayProps> = ({ open, onClose, dark, brave }) => {
  if (!open) return null;
  const normal = brave.tabs.filter((tab) => !tab.private);
  const priv = brave.tabs.filter((tab) => tab.private);

  const card = (tabId: string) => {
    brave.setActiveTab(tabId);
    onClose();
  };

  return (
    <div className={cx('absolute inset-0 z-50 flex flex-col', dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900')}>
      <div className={cx('flex items-center gap-2 px-2.5 py-2 border-b', dark ? 'border-slate-800' : 'border-slate-200')}>
        <div className="text-[13px] font-semibold flex-1">
          Tabs <span className={cx('text-[10px] font-normal', dark ? 'text-slate-400' : 'text-slate-500')}>{brave.tabs.length}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            brave.openNewTab(true);
            onClose();
          }}
          className={cx('flex items-center gap-1 px-1.5 py-1 rounded-lg border text-[10px] font-medium', dark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600')}
        >
          <EyeOff className="w-3 h-3" /> Private
        </button>
        <button
          type="button"
          onClick={() => {
            brave.openNewTab(false);
            onClose();
          }}
          className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#FB542B] text-white text-[10px] font-semibold"
        >
          <Plus className="w-3 h-3" /> New
        </button>
        <button type="button" aria-label="Close tab switcher" onClick={onClose} className="p-1 rounded-lg">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto thin-scrollbar p-2.5 space-y-2">
        {normal.length === 0 && <div className={cx('text-[10px] text-center py-1', dark ? 'text-slate-500' : 'text-slate-400')}>No normal tabs</div>}
        <div className="grid grid-cols-2 gap-1.5">
          {normal.map((tab) => (
            <div
              key={tab.id}
              className={cx(
                'relative rounded-xl border p-1.5 flex flex-col gap-1 min-h-[74px]',
                tab.id === brave.activeTab?.id
                  ? 'border-[#FB542B] bg-[#FB542B]/5'
                  : dark
                    ? 'border-slate-800 bg-slate-900'
                    : 'border-slate-200 bg-slate-50'
              )}
            >
              <button type="button" onClick={() => card(tab.id)} className="flex-1 text-left min-w-0">
                <SiteAvatar url={tab.url} label={tab.title} size={16} color="#334155" />
                <div className="text-[10px] font-medium leading-snug line-clamp-2 mt-1">{tab.title}</div>
                <div className={cx('text-[8px] truncate mt-0.5', dark ? 'text-slate-500' : 'text-slate-500')}>
                  {prettyHost(tab.url)}
                </div>
              </button>
              <button
                type="button"
                aria-label="Close tab"
                onClick={() => brave.closeTab(tab.id)}
                className={cx('absolute top-1 right-1 p-0.5 rounded', dark ? 'hover:bg-slate-800 text-slate-500' : 'hover:bg-slate-200 text-slate-400')}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
        </div>

        {priv.length > 0 && (
          <>
            <div className="flex items-center justify-between mt-1">
              <div className="text-[10px] font-semibold text-violet-400 flex items-center gap-1">
                <EyeOff className="w-3 h-3" /> Private {brave.settings.torInPrivate ? '· Tor' : ''}
              </div>
              <button type="button" onClick={brave.closePrivateTabs} className="text-[9px] font-medium text-red-500">
                Close all
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {priv.map((tab) => (
                <div
                  key={tab.id}
                  className={cx(
                    'relative rounded-xl border p-1.5 min-h-[74px]',
                    tab.id === brave.activeTab?.id ? 'border-violet-400 bg-violet-500/10' : 'border-violet-500/30 bg-violet-500/5'
                  )}
                >
                  <button type="button" onClick={() => card(tab.id)} className="text-left w-full">
                    <EyeOff className="w-3.5 h-3.5 text-violet-400" />
                    <div className="text-[10px] font-medium leading-snug line-clamp-2 mt-1">{tab.title}</div>
                    <div className="text-[8px] text-violet-400/80 truncate mt-0.5">{prettyHost(tab.url)}</div>
                  </button>
                  <button
                    type="button"
                    aria-label="Close private tab"
                    onClick={() => brave.closeTab(tab.id)}
                    className="absolute top-1 right-1 p-0.5 rounded text-violet-300"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {brave.state.closedTabs.length > 0 && (
          <button
            type="button"
            onClick={() => {
              brave.reopenClosedTab();
              onClose();
            }}
            className={cx('w-full flex items-center justify-center gap-1 py-1.5 rounded-lg border text-[10px] font-medium', dark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500')}
          >
            <HistoryIcon className="w-3 h-3" /> Reopen last closed tab
          </button>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Shields panel                                                             */
/* -------------------------------------------------------------------------- */

export const ShieldsPanel: React.FC<OverlayProps> = ({ open, onClose, dark, brave }) => {
  const shield = brave.activeShield;
  const host = shield.host || hostOf(brave.activeTab?.url ?? '');
  const prefs = effectiveShieldPrefs(brave.settings, brave.state.siteOverrides, host);
  const groups = useMemo(() => groupBlockedItems(shield.items), [shield.items]);
  const siteOverride = brave.state.siteOverrides[host] ?? {};

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dark={dark}
      title="Shields"
      subtitle={host ? `${host} · ${shield.total} blocked` : 'No site loaded'}
      leading={<BraveMark size={26} />}
    >
      <div className="rounded-xl bg-gradient-to-br from-[#FB542B] to-[#C0350F] text-white p-2.5 flex items-center gap-2.5">
        <ShieldCheck className="w-7 h-7 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-[18px] font-semibold leading-tight tabular-nums">{shield.total}</div>
          <div className="text-[9px] opacity-90">
            ads &amp; trackers blocked on this page
          </div>
        </div>
        <div className="text-right text-[9px] opacity-90">
          <div>{formatBytes(shield.bandwidthSavedBytes)}</div>
          <div>{Math.round(shield.timeSavedMs / 1000)}s faster</div>
        </div>
      </div>

      {shield.httpsUpgraded && (
        <div className={cx('mt-2 flex items-center gap-1 text-[9px] rounded-lg border p-1.5', dark ? 'border-emerald-500/30 text-emerald-400' : 'border-emerald-300 text-emerald-700')}>
          <Shield className="w-3 h-3" /> Connection upgraded to HTTPS by Shields
        </div>
      )}

      <div className={cx('mt-2 rounded-xl border divide-y overflow-hidden', dark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-100')}>
        {SHIELD_PREF_META.filter((meta) => meta.key !== 'httpsUpgrade').map((meta) => (
          <div key={meta.key} className="flex items-center gap-2 px-2 py-1.5">
            <div className="flex-1 min-w-0">
              <div className="text-[10px] font-medium">{meta.label}</div>
              <div className={cx('text-[8px] truncate', dark ? 'text-slate-500' : 'text-slate-500')}>
                {shield.protections.find((protection) => protection.key === meta.key)?.blocked ?? 0} blocked here
              </div>
            </div>
            <Toggle
              label={meta.label}
              checked={Boolean(prefs[meta.key])}
              onChange={(value) => {
                if (!host) return;
                brave.setSiteShield(host, meta.key, value);
              }}
            />
          </div>
        ))}
      </div>

      <div className="flex items-center gap-1.5 mt-2">
        <button
          type="button"
          disabled={!host}
          onClick={() => {
            if (host) brave.resetSiteShield(host);
          }}
          className={cx('flex-1 py-1 rounded-lg border text-[10px] font-medium', dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600', !host && 'opacity-40')}
        >
          Reset site to defaults
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            brave.openInternal('settings');
          }}
          className="flex-1 py-1 rounded-lg bg-[#FB542B] text-white text-[10px] font-semibold"
        >
          Global settings
        </button>
      </div>

      {groups.length > 0 && (
        <div className="mt-2">
          <div className={cx('text-[9px] font-semibold uppercase tracking-wide mb-1', dark ? 'text-slate-500' : 'text-slate-400')}>
            Blocked requests
          </div>
          <div className={cx('rounded-xl border p-2 space-y-1.5', dark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50')}>
            {groups.map((group) => (
              <div key={group.category}>
                <div className="flex items-center gap-1 text-[9px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FB542B]" />
                  {group.category}
                  <span className={cx('font-normal', dark ? 'text-slate-500' : 'text-slate-400')}>{group.hosts.length}</span>
                </div>
                <div className={cx('font-mono text-[8px] leading-snug truncate pl-2.5', dark ? 'text-slate-500' : 'text-slate-500')}>
                  {group.hosts.slice(0, 6).join(', ')}
                  {group.hosts.length > 6 ? ` +${group.hosts.length - 6}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={cx('mt-2 text-[9px] flex items-start gap-1', dark ? 'text-slate-500' : 'text-slate-400')}>
        <Info className="w-2.5 h-2.5 shrink-0 mt-0.5" />
        {Object.keys(siteOverride).length > 0
          ? `${Object.keys(siteOverride).length} setting(s) overridden for ${host}.`
          : 'These settings follow the global Shield defaults for this site.'}
      </div>
    </Sheet>
  );
};

/* -------------------------------------------------------------------------- */
/*  Download sheet                                                            */
/* -------------------------------------------------------------------------- */

export const DownloadSheet: React.FC<
  OverlayProps & { url: string | null; onDownloaded?: () => void }
> = ({ open, onClose, dark, brave, url, onDownloaded }) => {
  const { probe, loading } = useMediaProbe(open && url ? url : '');
  const [kind, setKind] = useState<'video' | 'audio'>('video');
  const [formatId, setFormatId] = useState<string | null>(null);
  const [folder, setFolder] = useState(brave.settings.videoFolder);
  const [bridge, setBridge] = useState<boolean | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    isExtractorConfigured().then(setBridge);
    setError('');
    setFormatId(null);
    setKind('video');
    setFolder(brave.settings.videoFolder);
  }, [open, url, brave.settings.videoFolder]);

  useEffect(() => {
    if (kind === 'audio') setFolder(brave.settings.audioFolder);
    else setFolder(brave.settings.videoFolder);
  }, [kind, brave.settings.audioFolder, brave.settings.videoFolder]);

  const formats = useMemo(
    () => (probe?.formats ?? []).filter((format) => format.kind === kind),
    [probe, kind]
  );

  useEffect(() => {
    if (!probe) return;
    const hasVideo = probe.formats.some((format) => format.kind === 'video');
    const hasAudio = probe.formats.some((format) => format.kind === 'audio');
    if (!hasVideo && hasAudio) setKind('audio');
  }, [probe]);

  useEffect(() => {
    if (formats.length === 0) return;
    const preferred = formats.find((format) =>
      format.quality.toLowerCase().startsWith(brave.settings.preferredQuality.toLowerCase())
    );
    setFormatId((current) => (current && formats.some((format) => format.id === current) ? current : (preferred ?? formats[0]).id));
  }, [formats, brave.settings.preferredQuality]);

  const selected = formats.find((format) => format.id === formatId) ?? formats[0] ?? null;
  const hasAudio = (probe?.formats ?? []).some((format) => format.kind === 'audio');
  const needsBridge = Boolean(probe?.requiresBridge || selected?.requiresBridge);

  const start = () => {
    const chosen = selected ?? probe?.formats[0] ?? null;
    if (!probe || !chosen) {
      setError('No downloadable format was found for this page.');
      return;
    }
    downloadManager.enqueue(probe, chosen, {
      folder,
      title: probe.title,
      thumbnail: probe.thumbnail,
    });
    brave.showToast(`Saving to ${folder}`, 'success');
    onDownloaded?.();
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dark={dark}
      title="Download media"
      subtitle={url ? prettyHost(url) : 'No page'}
      maxHeight="92%"
      leading={
        <span className="w-7 h-7 rounded-lg bg-[#FB542B]/15 flex items-center justify-center">
          <Download className="w-4 h-4 text-[#FB542B]" />
        </span>
      }
    >
      {loading ? (
        <div className="py-6 flex flex-col items-center gap-2 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-[10px]">Reading video metadata…</span>
        </div>
      ) : !probe || probe.formats.length === 0 ? (
        <div className="py-5 text-center space-y-1.5">
          <AlertTriangle className="w-5 h-5 mx-auto text-amber-500" />
          <div className="text-[11px] font-semibold">Nothing to download here</div>
          <div className={cx('text-[9px] leading-snug max-w-[250px] mx-auto', dark ? 'text-slate-400' : 'text-slate-500')}>
            {probe?.message ?? 'Open a YouTube video, a Vimeo page or a direct .mp4/.mp3 link.'}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className={cx('flex items-start gap-2 rounded-lg border p-1.5', dark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50')}>
            {probe.thumbnail ? (
              <img src={probe.thumbnail} alt="" className="w-16 h-10 rounded object-cover shrink-0" referrerPolicy="no-referrer" />
            ) : (
              <span className={cx('w-16 h-10 rounded flex items-center justify-center shrink-0', dark ? 'bg-slate-800' : 'bg-slate-200')}>
                <FileVideo className="w-4 h-4 text-slate-400" />
              </span>
            )}
            <div className="flex-1 min-w-0">
              <div className="text-[10px] font-semibold leading-snug line-clamp-2">{probe.title}</div>
              <div className={cx('text-[9px] truncate', dark ? 'text-slate-400' : 'text-slate-500')}>
                {probe.author ?? hostOf(probe.sourceUrl)}
                {probe.durationLabel ? ` · ${probe.durationLabel}` : ''}
              </div>
            </div>
          </div>

          {hasAudio && probe.formats.some((format) => format.kind === 'video') && (
            <Segmented
              dark={dark}
              value={kind}
              onChange={(value) => {
                setKind(value);
                setFormatId(null);
              }}
              options={[
                { id: 'video', label: 'Video + audio' },
                { id: 'audio', label: 'Audio only' },
              ]}
            />
          )}

          <div className="space-y-1">
            {formats.map((format) => (
              <FormatRow
                key={format.id}
                dark={dark}
                format={format}
                selected={selected?.id === format.id}
                onSelect={() => setFormatId(format.id)}
              />
            ))}
          </div>

          <div>
            <div className={cx('text-[9px] font-semibold uppercase tracking-wide mb-1', dark ? 'text-slate-500' : 'text-slate-400')}>
              Save to
            </div>
            <div className="flex flex-wrap gap-1">
              {DOWNLOAD_FOLDERS.filter((option) =>
                kind === 'audio' ? option.path !== '/sdcard/Movies' : option.path !== '/sdcard/Music'
              ).map((option) => (
                <button
                  key={option.path}
                  type="button"
                  onClick={() => setFolder(option.path)}
                  className={cx(
                    'px-1.5 py-0.5 rounded-md text-[9px] font-mono border',
                    folder === option.path
                      ? 'bg-[#FB542B] border-[#FB542B] text-white'
                      : dark
                        ? 'border-slate-700 text-slate-400'
                        : 'border-slate-200 text-slate-500'
                  )}
                >
                  {option.path}
                </button>
              ))}
            </div>
          </div>

          {needsBridge && bridge === false && (
            <div className={cx('rounded-lg border p-1.5 text-[9px] leading-snug flex items-start gap-1', dark ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-800')}>
              <AlertTriangle className="w-2.5 h-2.5 mt-0.5 shrink-0" />
              <span>
                This format needs the extractor bridge. You can queue it now — it will save as soon as{' '}
                <span className="font-mono">MEDIA_EXTRACTOR_URL</span> is configured. Direct media links
                work without it.
              </span>
            </div>
          )}

          {error && <div className="text-[9px] text-red-500">{error}</div>}

          <button
            type="button"
            onClick={start}
            className="w-full py-1.5 rounded-lg bg-[#FB542B] text-white text-[11px] font-semibold flex items-center justify-center gap-1"
          >
            <Download className="w-3 h-3" />
            Download {selected ? `· ${selected.label}` : ''}
          </button>
          <button
            type="button"
            onClick={() => window.open(probe.sourceUrl, '_blank', 'noopener,noreferrer')}
            className={cx('w-full py-1 rounded-lg border text-[9px] font-medium flex items-center justify-center gap-1', dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600')}
          >
            <ExternalLink className="w-2.5 h-2.5" /> Open source page
          </button>
          {probe.message && (
            <div className={cx('text-[8px] text-center', dark ? 'text-slate-600' : 'text-slate-400')}>{probe.message}</div>
          )}
        </div>
      )}
    </Sheet>
  );
};

function FormatRow({
  dark,
  format,
  selected,
  onSelect,
}: {
  dark: boolean;
  format: MediaFormat;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cx(
        'w-full flex items-center gap-2 px-1.5 py-1 rounded-lg border text-left',
        selected
          ? 'border-[#FB542B] bg-[#FB542B]/10'
          : dark
            ? 'border-slate-800 hover:bg-slate-900'
            : 'border-slate-200 hover:bg-slate-50'
      )}
    >
      <span
        className={cx(
          'w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0',
          selected ? 'border-[#FB542B] bg-[#FB542B]' : dark ? 'border-slate-600' : 'border-slate-300'
        )}
      >
        {selected && <Check className="w-2.5 h-2.5 text-white" />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[10px] font-medium truncate">{format.label}</span>
        <span className={cx('block text-[8px] truncate', dark ? 'text-slate-500' : 'text-slate-500')}>
          {describeFormatSize(format)}
          {format.note ? ` · ${format.note}` : ''}
        </span>
      </span>
      {format.requiresBridge ? <Chip dark={dark} tone="purple">bridge</Chip> : <Chip dark={dark} tone="green">direct</Chip>}
      {format.kind === 'audio' && <FileAudio className="w-3 h-3 text-amber-500" />}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  Toast                                                                     */
/* -------------------------------------------------------------------------- */

export const BraveToast: React.FC<{
  dark: boolean;
  toast: BraveController['toast'];
  onDismiss: () => void;
}> = ({ dark, toast, onDismiss }) => {
  if (!toast) return null;
  const tone =
    toast.kind === 'success'
      ? 'border-emerald-500/40 bg-emerald-600'
      : toast.kind === 'error'
        ? 'border-red-500/40 bg-red-600'
        : dark
          ? 'border-slate-700 bg-slate-800'
          : 'border-slate-300 bg-slate-900';
  return (
    <button
      type="button"
      onClick={onDismiss}
      className={cx(
        'absolute left-2 right-2 bottom-[58px] z-[60] rounded-xl border px-3 py-1.5 text-white text-[10px] font-medium text-left shadow-lg',
        tone
      )}
    >
      {toast.message}
    </button>
  );
};

/* -------------------------------------------------------------------------- */
/*  Download progress pill                                                    */
/* -------------------------------------------------------------------------- */

export const DownloadPill: React.FC<{
  dark: boolean;
  jobs: { id: string; status: string; receivedBytes: number; totalBytes: number; title: string }[];
  onClick: () => void;
}> = ({ dark, jobs, onClick }) => {
  const active = jobs.filter((job) => job.status === 'downloading' || job.status === 'queued');
  if (active.length === 0) return null;
  const primary = active[0];
  const percent = primary.totalBytes > 0 ? (primary.receivedBytes / primary.totalBytes) * 100 : 15;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'absolute bottom-[58px] right-2 z-30 w-[180px] rounded-xl border px-2 py-1.5 text-left shadow-lg backdrop-blur',
        dark ? 'bg-slate-900/95 border-slate-700' : 'bg-white/95 border-slate-200'
      )}
    >
      <div className="flex items-center gap-1">
        <Download className="w-3 h-3 text-[#FB542B]" />
        <span className="text-[9px] font-semibold flex-1 truncate">
          {active.length === 1 ? active[0].title : `${active.length} downloads`}
        </span>
        <RotateCw className="w-2.5 h-2.5 animate-spin text-slate-400" />
      </div>
      <div className="mt-1">
        <ProgressBar value={percent} dark={dark} height={2} />
      </div>
      <div className={cx('text-[8px] mt-0.5 flex justify-between', dark ? 'text-slate-500' : 'text-slate-500')}>
        <span>{Math.round(percent)}%</span>
        <span>{formatBytes(primary.receivedBytes)}</span>
      </div>
    </button>
  );
};

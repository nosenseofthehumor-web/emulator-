import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Coins,
  Download,
  EyeOff,
  Home,
  Lock,
  MoreVertical,
  RotateCw,
  Search,
  Shield,
  Wifi,
  X,
} from 'lucide-react';
import { StartPage } from './StartPage';
import { BookmarksPage, DownloadsPage, HistoryPage, PlaylistPage, RewardsPage, ShieldStatsPage, VpnPage, WalletPage } from './BraveLibraryPages';
import { AboutPage, SettingsPage } from './BraveSettingsPages';
import {
  BraveToast,
  DownloadPill,
  DownloadSheet,
  MenuSheet,
  ShieldsPanel,
  TabSwitcher,
} from './BraveOverlays';
import {
  DirectMediaView,
  ReaderView,
  VideoSiteView,
  WebFrame,
} from './MediaViews';
import {
  TOP_SITES,
  hostIsVimeo,
  hostIsYoutube,
  isDirectMediaUrl,
  prettyHost,
  searchEngineById,
  vpnRegionById,
} from './model';
import { downloadManager, vimeoIdOf, youtubeIdOf } from './media';
import { useBrave } from './useBrave';
import { useDownloadJobs } from './useDownloads';
import { useMediaProbe } from './useMediaProbe';
import { SiteAvatar, cx } from './ui';

interface BraveAppProps {
  dark: boolean;
  onVirtualFileSaved?: () => void;
}

type OverlayId = 'menu' | 'tabs' | 'shields' | 'download' | null;

const DirectMediaRoute: React.FC<{
  url: string;
  dark: boolean;
  brave: ReturnType<typeof useBrave>;
  onDownload: (url: string) => void;
  onShields: () => void;
}> = ({ url, dark, brave, onDownload, onShields }) => {
  const { probe, loading } = useMediaProbe(url);
  if (loading || !probe) {
    return (
      <div className={cx('h-full flex flex-col items-center justify-center gap-2', dark ? 'bg-slate-950 text-slate-400' : 'bg-white text-slate-500')}>
        <RotateCw className="w-5 h-5 animate-spin" />
        <span className="text-[10px]">Reading media headers…</span>
        <button type="button" onClick={() => onDownload(url)} className="text-[10px] font-semibold text-[#FB542B]">
          Download anyway
        </button>
      </div>
    );
  }
  return (
    <DirectMediaView
      dark={dark}
      brave={brave}
      url={url}
      probe={probe}
      onDownload={onDownload}
      onShields={onShields}
    />
  );
};

export const BraveApp: React.FC<BraveAppProps> = ({ dark, onVirtualFileSaved }) => {
  const brave = useBrave({ onVirtualFileSaved });
  const { state, settings, activeTab, activeShield, page } = brave;
  const [overlay, setOverlay] = useState<OverlayId>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [addressFocused, setAddressFocused] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const jobs = useDownloadJobs();

  const url = activeTab?.url ?? '';
  const engine = searchEngineById(settings.searchEngine);
  const isNewTab = page === 'newtab';
  const isPrivate = Boolean(activeTab?.private);
  const vpnConnected = state.vpn.status === 'connected';
  const region = vpnRegionById(state.vpn.regionId);

  useEffect(() => {
    setAddress(url.startsWith('brave://') ? url : url);
  }, [url, activeTab?.id]);

  /* Toast when a download lands, even if the app is in the foreground. */
  useEffect(() => {
    return downloadManager.attachFileSink((job, meta) => {
      brave.showToast(`Saved ${meta.name} to ${meta.folder}`, 'success');
    });
  }, [brave.showToast]);

  /* Catch up on files that finished while Brave was hibernated: refresh the
     emulated /sdcard list and back-fill the offline playlist. */
  const handledFileIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const fresh = jobs.filter(
      (job) => job.status === 'completed' && job.fileId && !handledFileIds.current.has(job.fileId)
    );
    if (fresh.length === 0) return;
    fresh.forEach((job) => {
      if (!job.fileId) return;
      handledFileIds.current.add(job.fileId);
      if (settings.addToPlaylist && (job.kind === 'video' || job.kind === 'audio')) {
        brave.addToPlaylist({
          id: `pl-${job.fileId}`,
          title: job.title,
          fileId: job.fileId,
          kind: job.kind,
          folder: job.folder,
          addedAt: Date.now(),
          sourceUrl: job.sourceUrl,
        });
      }
    });
    brave.notifyFileSaved();
  }, [jobs, settings.addToPlaylist, brave.addToPlaylist, brave.notifyFileSaved]);

  const suggestions = useMemo(() => {
    const query = address.trim().toLowerCase();
    if (!query) return [];
    const historyMatches = state.history
      .filter((entry) => entry.url.toLowerCase().includes(query) || entry.title.toLowerCase().includes(query))
      .slice(0, 4);
    const bookmarkMatches = state.bookmarks
      .filter((bookmark) => bookmark.url.toLowerCase().includes(query) || bookmark.title.toLowerCase().includes(query))
      .slice(0, 2);
    const siteMatches = TOP_SITES.filter((site) => site.title.toLowerCase().includes(query)).slice(0, 2);
    return [
      ...historyMatches.map((entry) => ({ kind: 'history' as const, url: entry.url, title: entry.title })),
      ...bookmarkMatches.map((bookmark) => ({ kind: 'bookmark' as const, url: bookmark.url, title: bookmark.title })),
      ...siteMatches.map((site) => ({ kind: 'site' as const, url: site.url, title: site.title })),
    ].slice(0, 6);
  }, [address, state.history, state.bookmarks]);

  const submitAddress = (event?: React.FormEvent) => {
    event?.preventDefault();
    setSuggestionsOpen(false);
    setAddressFocused(false);
    inputRef.current?.blur();
    if (!address.trim()) return;
    brave.navigate(address);
  };

  const openDownloadSheet = (target: string | null = url) => {
    if (!target || target.startsWith('brave://')) {
      brave.showToast('Open a web page first', 'error');
      return;
    }
    setDownloadUrl(target);
    setOverlay('download');
  };

  const renderContent = () => {
    if (!activeTab) return null;

    if (page === 'newtab') return <StartPage brave={brave} dark={dark} />;
    if (page === 'settings') return <SettingsPage brave={brave} dark={dark} />;
    if (page === 'downloads') return <DownloadsPage brave={brave} dark={dark} />;
    if (page === 'history') return <HistoryPage brave={brave} dark={dark} />;
    if (page === 'bookmarks') return <BookmarksPage brave={brave} dark={dark} />;
    if (page === 'rewards') return <RewardsPage brave={brave} dark={dark} />;
    if (page === 'wallet') return <WalletPage brave={brave} dark={dark} />;
    if (page === 'vpn') return <VpnPage brave={brave} dark={dark} />;
    if (page === 'playlist') return <PlaylistPage brave={brave} dark={dark} />;
    if (page === 'shields-stats') return <ShieldStatsPage brave={brave} dark={dark} />;
    if (page === 'about') return <AboutPage brave={brave} dark={dark} />;

    if (activeTab.reader) return <ReaderView dark={dark} brave={brave} url={url} />;

    if (isDirectMediaUrl(url)) {
      return (
        <DirectMediaRoute
          url={url}
          dark={dark}
          brave={brave}
          onDownload={openDownloadSheet}
          onShields={() => setOverlay('shields')}
        />
      );
    }

    if (hostIsYoutube(url) && youtubeIdOf(url)) {
      return <VideoSiteView dark={dark} brave={brave} url={url} onDownload={openDownloadSheet} onShields={() => setOverlay('shields')} />;
    }
    if (hostIsVimeo(url) && vimeoIdOf(url)) {
      return <VideoSiteView dark={dark} brave={brave} url={url} onDownload={openDownloadSheet} onShields={() => setOverlay('shields')} />;
    }

    return (
      <WebFrame
        dark={dark}
        brave={brave}
        url={url}
        reloadTick={brave.reloadTick}
        onLoaded={brave.finishLoading}
        onReader={() => brave.toggleReader(true)}
        onShields={() => setOverlay('shields')}
        onDownload={openDownloadSheet}
        readerActive={activeTab.reader}
      />
    );
  };

  return (
    <div className={cx('relative h-full w-full flex flex-col overflow-hidden', dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900')}>
      {/* Address / toolbar */}
      <div className={cx('shrink-0 px-1.5 pt-1.5 pb-1 border-b', dark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white')}>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setOverlay('shields')}
            className={cx(
              'relative flex items-center gap-0.5 px-1 py-1 rounded-lg text-[9px] font-semibold shrink-0',
              activeShield.total > 0 ? 'text-[#FB542B]' : dark ? 'text-slate-500' : 'text-slate-400'
            )}
            aria-label="Open Brave Shields"
          >
            <Shield className="w-3.5 h-3.5" fill={activeShield.total > 0 ? '#FB542B' : 'none'} />
            <span className="tabular-nums">{activeShield.total}</span>
          </button>

          <form onSubmit={submitAddress} className="flex-1 min-w-0 relative">
            <div
              className={cx(
                'flex items-center gap-1 px-2 py-1 rounded-full border',
                addressFocused
                  ? 'border-[#FB542B] ring-2 ring-[#FB542B]/20'
                  : dark
                    ? 'border-slate-800 bg-slate-900'
                    : 'border-slate-200 bg-slate-100'
              )}
            >
              {isNewTab ? (
                <Search className="w-3 h-3 text-slate-400 shrink-0" />
              ) : /^https:/i.test(url) ? (
                <Lock className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
              ) : (
                <Shield className="w-2.5 h-2.5 text-[#FB542B] shrink-0" />
              )}
              <input
                ref={inputRef}
                value={address}
                onChange={(event) => {
                  setAddress(event.target.value);
                  setSuggestionsOpen(true);
                }}
                onFocus={(event) => {
                  setAddressFocused(true);
                  setSuggestionsOpen(true);
                  event.target.select();
                }}
                onBlur={() => {
                  setAddressFocused(false);
                  window.setTimeout(() => setSuggestionsOpen(false), 140);
                }}
                placeholder={`Search ${engine.short} or type a URL`}
                aria-label="Address and search bar"
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                className="flex-1 min-w-0 bg-transparent outline-none text-[10px] font-medium"
              />
              {address && (
                <button
                  type="button"
                  aria-label="Clear address"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setAddress('');
                    inputRef.current?.focus();
                  }}
                  className="p-0.5 rounded text-slate-400 shrink-0"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
              {isPrivate && <EyeOff className="w-2.5 h-2.5 text-violet-400 shrink-0" />}
            </div>

            {suggestionsOpen && addressFocused && address.trim().length > 0 && (
              <div
                className={cx(
                  'absolute left-0 right-0 top-[calc(100%+3px)] z-30 rounded-xl border shadow-xl overflow-hidden',
                  dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
                )}
              >
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    brave.navigate(address);
                    setSuggestionsOpen(false);
                    setAddressFocused(false);
                    inputRef.current?.blur();
                  }}
                  className={cx('w-full flex items-center gap-1.5 px-2 py-1.5 text-left', dark ? 'hover:bg-slate-800' : 'hover:bg-slate-50')}
                >
                  <Search className="w-3 h-3 text-[#FB542B]" />
                  <span className="text-[10px] font-medium truncate">Search {engine.short} for “{address}”</span>
                </button>
                {suggestions.map((suggestion) => (
                  <button
                    key={`${suggestion.kind}-${suggestion.url}`}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      brave.navigate(suggestion.url);
                      setSuggestionsOpen(false);
                      setAddressFocused(false);
                    }}
                    className={cx('w-full flex items-center gap-1.5 px-2 py-1.5 text-left border-t', dark ? 'border-slate-800 hover:bg-slate-800' : 'border-slate-100 hover:bg-slate-50')}
                  >
                    <SiteAvatar url={suggestion.url} label={suggestion.title} size={14} color={suggestion.kind === 'bookmark' ? '#FB542B' : '#334155'} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[10px] font-medium truncate">{suggestion.title}</span>
                      <span className="block text-[8px] text-slate-500 truncate">{prettyHost(suggestion.url)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </form>

          <button
            type="button"
            onClick={() => {
              brave.reload();
              setAddress(url);
            }}
            aria-label="Reload page"
            className={cx('p-1 rounded-lg shrink-0', dark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-100')}
          >
            <RotateCw className={cx('w-3.5 h-3.5', brave.loading && 'animate-spin')} />
          </button>
          <button
            type="button"
            onClick={() => setOverlay('menu')}
            aria-label="Open Brave menu"
            className={cx('p-1 rounded-lg shrink-0', dark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100')}
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>
      </div>

      {brave.loading && (
        <div className={cx('relative h-[2px] overflow-hidden shrink-0', dark ? 'bg-slate-800' : 'bg-slate-200')}>
          <div className="brave-progress absolute inset-0" />
        </div>
      )}

      {isPrivate && (
        <div className="shrink-0 flex items-center gap-1.5 px-2 py-1 bg-violet-500/15 text-violet-500 dark:text-violet-300">
          <EyeOff className="w-2.5 h-2.5" />
          <span className="text-[9px] font-medium flex-1 truncate">
            Private {settings.torInPrivate ? '· Tor' : ''} — history is not saved
          </span>
          <button type="button" onClick={brave.closePrivateTabs} className="text-[9px] font-semibold">
            Close all
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 relative">{renderContent()}</div>

      {/* Bottom toolbar */}
      <div
        className={cx(
          'shrink-0 h-10 px-1 flex items-center justify-between border-t',
          dark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
        )}
      >
        <div className="flex items-center">
          <ToolButton label="Back" dark={dark} disabled={!brave.canGoBack} onClick={brave.goBack}>
            <ArrowLeft className="w-4 h-4" />
          </ToolButton>
          <ToolButton label="Forward" dark={dark} disabled={!brave.canGoForward} onClick={brave.goForward}>
            <ArrowRight className="w-4 h-4" />
          </ToolButton>
          <ToolButton label="Home" dark={dark} onClick={brave.goHome}>
            <Home className="w-4 h-4" />
          </ToolButton>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => (vpnConnected ? brave.openInternal('vpn') : brave.connectVpn())}
            aria-label={vpnConnected ? `VPN connected to ${region.city}` : 'Connect Brave VPN'}
            className={cx(
              'flex items-center gap-0.5 px-1 py-1 rounded-lg text-[9px] font-semibold',
              vpnConnected ? 'text-emerald-500' : dark ? 'text-slate-500' : 'text-slate-400'
            )}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span className="tabular-nums">{vpnConnected ? region.flag : 'VPN'}</span>
          </button>
          <button
            type="button"
            onClick={() => (jobs.length > 0 ? brave.openInternal('downloads') : openDownloadSheet())}
            aria-label="Downloads"
            className={cx('relative p-1.5 rounded-lg', dark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100')}
          >
            <Download className="w-4 h-4" />
            {jobs.some((job) => job.status === 'downloading') && (
              <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#FB542B]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => brave.openInternal('rewards')}
            aria-label="Brave Rewards"
            className="relative p-1.5 rounded-lg text-[#FB542B]"
          >
            <Coins className="w-4 h-4" />
            <span className="absolute -bottom-0.5 right-0.5 text-[7px] font-bold tabular-nums">
              {state.rewards.bat.toFixed(0)}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setOverlay('tabs')}
            aria-label={`Tabs: ${brave.tabs.length}`}
            className={cx(
              'relative flex items-center justify-center w-6 h-6 rounded-md border text-[10px] font-semibold tabular-nums ml-0.5',
              isPrivate
                ? 'border-violet-400 text-violet-400'
                : dark
                  ? 'border-slate-600 text-slate-200'
                  : 'border-slate-400 text-slate-700'
            )}
          >
            {brave.tabs.length}
          </button>
        </div>
      </div>

      <DownloadPill
        dark={dark}
        jobs={jobs}
        onClick={() => brave.openInternal('downloads')}
      />

      <BraveToast dark={dark} toast={brave.toast} onDismiss={brave.dismissToast} />

      <TabSwitcher open={overlay === 'tabs'} onClose={() => setOverlay(null)} dark={dark} brave={brave} />
      <MenuSheet
        open={overlay === 'menu'}
        onClose={() => setOverlay(null)}
        dark={dark}
        brave={brave}
        onDownloadVideo={() => openDownloadSheet()}
      />
      <ShieldsPanel open={overlay === 'shields'} onClose={() => setOverlay(null)} dark={dark} brave={brave} />
      <DownloadSheet
        open={overlay === 'download'}
        onClose={() => setOverlay(null)}
        dark={dark}
        brave={brave}
        url={downloadUrl}
      />
    </div>
  );
};

const ToolButton: React.FC<{
  label: string;
  dark: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, dark, disabled, onClick, children }) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className={cx(
      'p-1.5 rounded-lg',
      disabled ? 'opacity-25' : dark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
    )}
  >
    {children}
  </button>
);

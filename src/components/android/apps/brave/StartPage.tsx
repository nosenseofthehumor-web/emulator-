import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Clock,
  Coins,
  Download,
  ListVideo,
  Lock,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { formatBytes } from '../../../../utils/virtualFs';
import {
  NEWS_SAMPLES,
  TOP_SITES,
  formatDuration,
  hostOf,
  relativeTime,
  searchEngineById,
  vpnRegionById,
} from './model';
import type { BraveController } from './useBrave';
import { useDownloadJobs } from './useDownloads';
import { BraveMark, BRAVE_ORANGE, Chip, SiteAvatar, cx } from './ui';

interface StartPageProps {
  brave: BraveController;
  dark: boolean;
}

const QUICK_CHIPS = [
  { label: 'Brave', query: '!b brave browser privacy' },
  { label: '!w Wikipedia', query: '!w Brave browser' },
  { label: '!g Google', query: '!g web video download' },
  { label: '!d DuckDuckGo', query: '!d private search' },
];

export const StartPage: React.FC<StartPageProps> = ({ brave, dark }) => {
  const { state, settings } = brave;
  const [query, setQuery] = useState('');
  const jobs = useDownloadJobs();
  const engine = searchEngineById(settings.searchEngine);

  const vpnOn = state.vpn.status === 'connected';
  const vpnConnecting = state.vpn.status === 'connecting' || state.vpn.status === 'disconnecting';
  const region = vpnRegionById(state.vpn.regionId);
  const activeJobs = jobs.filter((job) => job.status === 'downloading' || job.status === 'queued');
  const finishedJobs = jobs.filter((job) => job.status === 'completed');
  const recent = state.history.slice(0, 4);
  const playlist = state.playlist.slice(0, 5);

  const topSites = useMemo(() => {
    const bookmarks = state.bookmarks.slice(0, 4).map((bookmark) => ({
      title: bookmark.title || hostOf(bookmark.url),
      url: bookmark.url,
      color: '#475569',
      glyph: bookmark.title.charAt(0) || 'B',
    }));
    const merged = [...bookmarks, ...TOP_SITES];
    const seen = new Set<string>();
    return merged.filter((site) => {
      const host = hostOf(site.url);
      if (seen.has(host)) return false;
      seen.add(host);
      return true;
    });
  }, [state.bookmarks]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    brave.navigate(query);
    setQuery('');
  };

  return (
    <div
      className={cx(
        'h-full overflow-y-auto thin-scrollbar',
        dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'
      )}
    >
      <div className="px-3 pt-3 pb-6 space-y-3">
        {/* Hero */}
        <div className="flex items-center gap-2">
          <BraveMark size={26} />
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-semibold leading-tight">Brave</div>
            <div className={cx('text-[10px]', dark ? 'text-slate-400' : 'text-slate-500')}>
              Private search · Shields up
            </div>
          </div>
          <button
            type="button"
            onClick={() => brave.openInternal('rewards')}
            className={cx(
              'flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold',
              dark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
            )}
          >
            <Coins className="w-3 h-3 text-[#FB542B]" />
            {state.rewards.bat.toFixed(2)} BAT
          </button>
        </div>

        <form onSubmit={submit} className="relative">
          <div
            className={cx(
              'flex items-center gap-1.5 px-2.5 py-2 rounded-xl border shadow-sm',
              dark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
            )}
          >
            <span
              className="w-4 h-4 rounded-full flex items-center justify-center text-white shrink-0"
              style={{ background: engine.color }}
            >
              <Search className="w-2.5 h-2.5" />
            </span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${engine.short} or type a URL`}
              className={cx(
                'flex-1 bg-transparent text-[12px] outline-none min-w-0',
                dark ? 'placeholder:text-slate-500' : 'placeholder:text-slate-400'
              )}
              aria-label="Search or enter address"
            />
            <button
              type="submit"
              aria-label="Go"
              className="p-1 rounded-md text-white"
              style={{ background: BRAVE_ORANGE }}
            >
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="flex items-center gap-1 mt-1.5 overflow-x-auto thin-scrollbar">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => brave.navigate(chip.query)}
                className={cx(
                  'px-1.5 py-0.5 rounded-md text-[9px] font-medium whitespace-nowrap border',
                  dark
                    ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </form>

        {/* Shield stats */}
        {settings.newTabStats && (
          <button
            type="button"
            onClick={() => brave.openInternal('shields-stats')}
            className={cx(
              'w-full rounded-xl border p-2.5 text-left flex items-center gap-3',
              dark ? 'bg-gradient-to-br from-slate-900 to-slate-900/40 border-slate-800' : 'bg-gradient-to-br from-orange-50 to-white border-orange-100'
            )}
          >
            <div className="w-8 h-8 rounded-full bg-[#FB542B]/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-[#FB542B]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[12px] font-semibold">
                {state.shieldStats.blockedTotal.toLocaleString()} trackers &amp; ads blocked
              </div>
              <div className={cx('text-[10px]', dark ? 'text-slate-400' : 'text-slate-500')}>
                {formatBytes(state.shieldStats.bandwidthSavedBytes)} saved ·{' '}
                {formatDuration(state.shieldStats.timeSavedMs)} faster
              </div>
            </div>
            <Chip dark={dark} tone="orange">
              {brave.blockedToday.toLocaleString()} today
            </Chip>
          </button>
        )}

        {/* Quick actions */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => brave.openInternal('vpn')}
            className={cx(
              'rounded-xl border p-2 text-left min-w-0',
              vpnOn
                ? 'border-emerald-500/40 bg-emerald-500/10'
                : dark
                  ? 'bg-slate-900 border-slate-800'
                  : 'bg-slate-50 border-slate-200'
            )}
          >
            <div className="flex items-center gap-1">
              {vpnOn ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-500" />
              ) : vpnConnecting ? (
                <Wifi className="w-3.5 h-3.5 text-amber-500 animate-pulse" />
              ) : (
                <WifiOff className={cx('w-3.5 h-3.5', dark ? 'text-slate-500' : 'text-slate-400')} />
              )}
              <span className="text-[10px] font-semibold truncate">{vpnOn ? 'VPN on' : 'VPN off'}</span>
            </div>
            <div className={cx('text-[9px] mt-0.5 truncate', dark ? 'text-slate-400' : 'text-slate-500')}>
              {vpnOn ? `${region.flag} ${region.city}` : 'Tap to connect'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => brave.openInternal('downloads')}
            className={cx(
              'rounded-xl border p-2 text-left min-w-0',
              dark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
            )}
          >
            <div className="flex items-center gap-1">
              <Download className="w-3.5 h-3.5 text-sky-500" />
              <span className="text-[10px] font-semibold truncate">Downloads</span>
            </div>
            <div className={cx('text-[9px] mt-0.5 truncate', dark ? 'text-slate-400' : 'text-slate-500')}>
              {activeJobs.length > 0
                ? `${activeJobs.length} in progress`
                : `${finishedJobs.length} in /sdcard`}
            </div>
          </button>

          <button
            type="button"
            onClick={() => brave.openInternal('history')}
            className={cx(
              'rounded-xl border p-2 text-left min-w-0',
              dark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
            )}
          >
            <div className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-violet-500" />
              <span className="text-[10px] font-semibold truncate">History</span>
            </div>
            <div className={cx('text-[9px] mt-0.5 truncate', dark ? 'text-slate-400' : 'text-slate-500')}>
              {state.history.length} visits
            </div>
          </button>
        </div>

        {/* Top sites */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Top sites</div>
            <button
              type="button"
              onClick={() => brave.openInternal('bookmarks')}
              className="text-[9px] font-medium text-[#FB542B] flex items-center gap-0.5"
            >
              <Bookmark className="w-2.5 h-2.5" /> Bookmarks
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {topSites.slice(0, 8).map((site) => (
              <button
                key={site.url}
                type="button"
                onClick={() => brave.navigate(site.url)}
                className={cx(
                  'rounded-xl border p-1.5 flex flex-col items-center gap-1 min-w-0',
                  dark ? 'bg-slate-900/70 border-slate-800 hover:bg-slate-800' : 'bg-slate-50 border-slate-200 hover:bg-white'
                )}
              >
                <SiteAvatar url={site.url} label={site.title} color={site.color} glyph={site.glyph} size={24} />
                <span className={cx('text-[9px] truncate w-full text-center', dark ? 'text-slate-300' : 'text-slate-600')}>
                  {site.title}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Playlist */}
        {playlist.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1">
                <ListVideo className="w-3 h-3" /> Continue watching
              </div>
              <button
                type="button"
                onClick={() => brave.openInternal('playlist')}
                className="text-[9px] font-medium text-[#FB542B]"
              >
                Open
              </button>
            </div>
            <div className="flex gap-1.5 overflow-x-auto thin-scrollbar pb-1">
              {playlist.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => brave.openInternal('playlist')}
                  className={cx(
                    'w-[110px] shrink-0 rounded-lg border overflow-hidden text-left',
                    dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                  )}
                >
                  <div className="h-9 bg-gradient-to-br from-violet-500/30 to-sky-500/20 flex items-center justify-center">
                    <Play className="w-3.5 h-3.5 text-white" fill="currentColor" />
                  </div>
                  <div className="p-1">
                    <div className="text-[9px] font-medium truncate">{item.title}</div>
                    <div className="text-[8px] text-slate-500 truncate">{item.folder}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Recent history */}
        {recent.length > 0 && (
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Recently visited</div>
            <div className={cx('rounded-xl border divide-y', dark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-100')}>
              {recent.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => brave.navigate(entry.url)}
                  className={cx('w-full flex items-center gap-2 px-2 py-1.5 text-left', dark ? 'hover:bg-slate-900' : 'hover:bg-slate-50')}
                >
                  <SiteAvatar url={entry.url} label={entry.title} size={16} color="#1E293B" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[10px] font-medium truncate">{entry.title}</span>
                    <span className="block text-[9px] text-slate-500 truncate">{hostOf(entry.url)}</span>
                  </span>
                  <span className="text-[8px] text-slate-400 shrink-0">{relativeTime(entry.visitedAt)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* News */}
        {settings.showNews && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-[#FB542B]" /> Brave News
              </div>
              <Chip dark={dark}>sample feed</Chip>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {NEWS_SAMPLES.slice(0, 2).map((story) => (
                <button
                  key={story.title}
                  type="button"
                  onClick={() => brave.navigate(story.query)}
                  className={cx(
                    'rounded-xl border overflow-hidden text-left',
                    dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                  )}
                >
                  <div className="h-1" style={{ background: story.color }} />
                  <div className="p-2">
                    <div className="text-[8px] font-semibold uppercase tracking-wide" style={{ color: story.color }}>
                      {story.source}
                    </div>
                    <div className="text-[10px] font-medium leading-snug mt-0.5 line-clamp-3">{story.title}</div>
                    <div className="text-[8px] text-slate-500 mt-1">{story.minutes} min read</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Trust footer */}
        <div className={cx('rounded-xl border p-2 flex items-start gap-2', dark ? 'border-slate-800' : 'border-slate-200')}>
          <Lock className="w-3 h-3 text-emerald-500 mt-0.5 shrink-0" />
          <div className={cx('text-[9px] leading-snug', dark ? 'text-slate-400' : 'text-slate-500')}>
            Shields, VPN and the Rewards ledger run as part of this emulated Android image. Media
            downloads write real files into <span className="font-mono">/sdcard</span>.
          </div>
        </div>

        <div className={cx('flex items-center justify-between text-[9px] pt-1', dark ? 'text-slate-600' : 'text-slate-400')}>
          <span className="flex items-center gap-1">
            <Zap className="w-2.5 h-2.5" /> Brave 1.78 · DroidPocket build
          </span>
          <button type="button" onClick={() => brave.openInternal('about')} className="font-medium">
            About
          </button>
        </div>
      </div>
    </div>
  );
};

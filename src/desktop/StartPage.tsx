import {
  ArrowRight,
  Bookmark,
  Clock3,
  Download,
  Gift,
  Globe2,
  LockKeyhole,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import iconUrl from '../../desktop/assets/icon.png';
import {
  NEWS_SAMPLES,
  SEARCH_ENGINES,
  TOP_SITES,
  vpnRegionById,
  type SearchEngineId,
} from '../components/android/apps/brave/model';
import { isDesktopShell } from './bridge';
import { relativeTime } from './format';
import type {
  AppInfo,
  Bookmark as BookmarkType,
  HistoryEntry,
  PanelId,
  RewardsState,
  VpnUiState,
} from './types';

interface StartPageProps {
  engine: SearchEngineId;
  showNews: boolean;
  totalBlocked: number;
  downloadsCount: number;
  bookmarks: BookmarkType[];
  history: HistoryEntry[];
  vpn: VpnUiState;
  rewards: RewardsState;
  appInfo: AppInfo | null;
  onSearch: (query: string) => void;
  onOpen: (url: string) => void;
  onOpenPanel: (panel: PanelId) => void;
  onEngineChange: (engine: SearchEngineId) => void;
}

export function StartPage({
  engine,
  showNews,
  totalBlocked,
  downloadsCount,
  bookmarks,
  history,
  vpn,
  rewards,
  appInfo,
  onSearch,
  onOpen,
  onOpenPanel,
  onEngineChange,
}: StartPageProps) {
  const [query, setQuery] = useState('');
  const activeEngine = SEARCH_ENGINES.find((item) => item.id === engine) ?? SEARCH_ENGINES[0];
  const region = vpnRegionById(vpn.regionId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim()) onSearch(query.trim());
  };

  return (
    <div className="h-full overflow-y-auto bg-[radial-gradient(1200px_600px_at_50%_-10%,rgba(251,84,43,0.18),transparent_60%),linear-gradient(180deg,#0f1115_0%,#0c0e12_100%)]">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-6 pb-10 pt-12">
        {!isDesktopShell && (
          <div className="mb-8 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-200">
            Web preview — the tab engine, downloads and media extraction run in the packaged Windows EXE.
            This page is the exact UI the EXE loads.
          </div>
        )}

        <div className="flex items-center gap-4">
          <img
            src={iconUrl}
            alt="Brave Desktop"
            className="h-14 w-14 rounded-2xl shadow-[0_18px_50px_-18px_rgba(251,84,43,0.8)]"
          />
          <div>
            <h1 className="text-[28px] font-semibold tracking-tight text-white">
              Brave <span className="text-[#FB542B]">Desktop</span>
            </h1>
            <p className="mt-0.5 text-sm text-slate-400">
              Private by default. Shields, downloads, media extraction and a proxy tunnel — in one Windows app.
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-9">
          <div className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-[#171a20] px-5 py-4 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.9)] transition focus-within:border-[#FB542B]/60 focus-within:bg-[#1b1f26]">
            <Search className="h-5 w-5 shrink-0 text-slate-500 group-focus-within:text-[#FB542B]" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${activeEngine.label} or enter an address`}
              className="min-w-0 flex-1 bg-transparent text-[15px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
              spellCheck={false}
            />
            <select
              value={engine}
              onChange={(event) => onEngineChange(event.target.value as SearchEngineId)}
              className="rounded-lg border border-white/10 bg-[#12151a] px-2 py-1.5 text-xs text-slate-300 focus:outline-none"
              aria-label="Search engine"
            >
              {SEARCH_ENGINES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FB542B] text-white transition hover:bg-[#ff6a45]"
              aria-label="Search"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2 px-1 text-[11px] text-slate-500">
            <LockKeyhole className="h-3 w-3" />
            <span>HTTPS upgraded by default</span>
            <span className="text-slate-700">•</span>
            <span>{activeEngine.label} is the default engine</span>
          </div>
        </form>

        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
          <QuickCard
            icon={<ShieldCheck className="h-4 w-4" />}
            label="Shields"
            value={`${totalBlocked.toLocaleString()} blocked`}
            accent="#FB542B"
            onClick={() => onOpenPanel('shields')}
          />
          <QuickCard
            icon={<Zap className="h-4 w-4" />}
            label="VPN tunnel"
            value={vpn.status === 'connected' ? `${region.flag} ${region.city}` : 'Not connected'}
            accent={vpn.status === 'connected' ? '#34D399' : '#60A5FA'}
            onClick={() => onOpenPanel('vpn')}
          />
          <QuickCard
            icon={<Download className="h-4 w-4" />}
            label="Downloads"
            value={`${downloadsCount} this session`}
            accent="#A78BFA"
            onClick={() => onOpenPanel('downloads')}
          />
          <QuickCard
            icon={<Gift className="h-4 w-4" />}
            label="Rewards"
            value={`${rewards.bat.toFixed(2)} BAT`}
            accent="#FBBF24"
            onClick={() => onOpenPanel('rewards')}
          />
        </div>

        <section className="mt-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Top sites</h2>
            <button
              type="button"
              onClick={() => onOpenPanel('history')}
              className="flex items-center gap-1 text-[11px] text-slate-500 transition hover:text-slate-300"
            >
              <Clock3 className="h-3 w-3" /> History
            </button>
          </div>
          <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
            {TOP_SITES.map((site) => (
              <button
                key={site.title}
                type="button"
                onClick={() => onOpen(site.url)}
                className="group flex flex-col items-center gap-2 rounded-xl border border-transparent p-2 transition hover:border-white/10 hover:bg-white/[0.04]"
                title={site.url}
              >
                <span
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold text-white shadow-lg transition group-hover:scale-105"
                  style={{ backgroundColor: site.color }}
                >
                  {site.glyph}
                </span>
                <span className="w-full truncate text-center text-[11px] text-slate-400 group-hover:text-slate-200">
                  {site.title}
                </span>
              </button>
            ))}
          </div>
        </section>

        {(history.length > 0 || bookmarks.length > 0) && (
          <section className="mt-9 grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                <Clock3 className="h-3.5 w-3.5" /> Recent
              </div>
              <div className="space-y-1">
                {history.slice(0, 4).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpen(entry.url)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/5"
                  >
                    <Globe2 className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-300">{entry.title}</span>
                    <span className="shrink-0 text-[10px] text-slate-600">{relativeTime(entry.visitedAt)}</span>
                  </button>
                ))}
                {history.length === 0 && (
                  <p className="px-2 py-1 text-xs text-slate-600">Pages you visit show up here.</p>
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                <Bookmark className="h-3.5 w-3.5" /> Bookmarks
              </div>
              <div className="space-y-1">
                {bookmarks.slice(0, 4).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpen(entry.url)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/5"
                  >
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#FB542B]" />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-300">{entry.title}</span>
                  </button>
                ))}
                {bookmarks.length === 0 && (
                  <p className="px-2 py-1 text-xs text-slate-600">Star a page to pin it here.</p>
                )}
              </div>
            </div>
          </section>
        )}

        {showNews && (
          <section className="mt-9">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Brave Brief</h2>
              <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-slate-500">
                Curated samples · no tracking feed
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {NEWS_SAMPLES.map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={() => onSearch(card.query)}
                  className="group rounded-2xl border border-white/[0.07] bg-[#14171d] p-4 text-left transition hover:-translate-y-0.5 hover:border-white/15 hover:bg-[#171b22]"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: card.color }}
                    />
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {card.source}
                    </span>
                    <span className="ml-auto text-[10px] text-slate-600">{card.minutes} min</span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold leading-snug text-slate-200 group-hover:text-white">
                    {card.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">{card.blurb}</p>
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="mt-auto pt-10">
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4 text-[11px] text-slate-600">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-3 w-3 text-[#FB542B]" /> Shields on
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3 w-3" /> v{appInfo?.version ?? '0.1.0'}
              </span>
              {appInfo && <span>Electron {appInfo.electron}</span>}
            </div>
            <span>Unofficial open-source prototype · not affiliated with Brave Software</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function QuickCard({
  icon,
  label,
  value,
  accent,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  accent: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-left transition hover:border-white/15 hover:bg-white/[0.05]"
    >
      <span
        className="flex h-9 w-9 items-center justify-center rounded-xl"
        style={{ backgroundColor: `${accent}1f`, color: accent }}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
        <span className="block truncate text-sm font-medium text-slate-200">{value}</span>
      </span>
    </button>
  );
}

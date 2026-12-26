import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bookmark,
  Check,
  ChevronRight,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FileAudio,
  FileVideo,
  Globe,
  History as HistoryIcon,
  Info,
  ListVideo,
  Loader2,
  MapPin,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  downloadVirtualFileToPc,
  formatBytes,
  getVirtualFileBlob,
} from '../../../../utils/virtualFs';
import {
  EXTRACTOR_SETUP,
  downloadManager,
  isExtractorConfigured,
} from './media';
import {
  DOWNLOAD_FOLDERS,
  type PlaylistItem,
  VPN_REGIONS,
  dayKey,
  hostOf,
  relativeTime,
  vpnRegionById,
} from './model';
import { SHIELD_PREF_META } from './shields';
import type { BraveController } from './useBrave';
import { useDownloadJobs } from './useDownloads';
import {
  BRAVE_ORANGE,
  Chip,
  EmptyState,
  PageHeader,
  ProgressBar,
  RowButton,
  SectionCard,
  Segmented,
  SiteAvatar,
  SwitchRow,
  cx,
} from './ui';

export interface PageProps {
  brave: BraveController;
  dark: boolean;
}

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/* -------------------------------------------------------------------------- */
/*  Downloads                                                                 */
/* -------------------------------------------------------------------------- */

const STATUS_META: Record<
  string,
  { label: string; tone: 'neutral' | 'orange' | 'green' | 'blue' | 'red' | 'purple' }
> = {
  queued: { label: 'Queued', tone: 'neutral' },
  downloading: { label: 'Downloading', tone: 'blue' },
  paused: { label: 'Paused', tone: 'orange' },
  completed: { label: 'Saved', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  'needs-bridge': { label: 'Needs bridge', tone: 'purple' },
};

export const DownloadsPage: React.FC<PageProps> = ({ brave, dark }) => {
  const jobs = useDownloadJobs();
  const [bridge, setBridge] = useState<boolean | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  useEffect(() => {
    isExtractorConfigured().then(setBridge);
  }, []);

  const completed = jobs.filter((job) => job.status === 'completed');
  const totalBytes = completed.reduce((sum, job) => sum + job.receivedBytes, 0);

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader
        dark={dark}
        title="Downloads"
        subtitle={`${completed.length} saved · ${formatBytes(totalBytes)}`}
        onBack={brave.backOrHome}
        action={
          jobs.length > 0 ? (
            <button
              type="button"
              onClick={() => downloadManager.clearFinished()}
              className={cx('text-[10px] font-medium px-1.5 py-1 rounded-md', dark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-100')}
            >
              Clear finished
            </button>
          ) : undefined
        }
      />

      <div className="p-2.5 space-y-2">
        <div
          className={cx(
            'rounded-xl border p-2.5',
            bridge
              ? 'border-emerald-500/30 bg-emerald-500/5'
              : dark
                ? 'border-amber-500/30 bg-amber-500/5'
                : 'border-amber-300 bg-amber-50'
          )}
        >
          <div className="flex items-center gap-1.5">
            {bridge ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            )}
            <span className="text-[11px] font-semibold">
              {bridge === null ? 'Checking extractor bridge…' : bridge ? 'Extractor bridge connected' : 'Extractor bridge not configured'}
            </span>
          </div>
          <p className={cx('text-[9px] leading-snug mt-1', dark ? 'text-slate-400' : 'text-slate-500')}>
            Direct <span className="font-mono">.mp4/.webm/.mp3</span> links download instantly.
            YouTube, Vimeo and HLS need a server-side extractor because the browser cannot read their
            streams.
          </p>
          <div className="flex items-center gap-1.5 mt-1.5">
            <button
              type="button"
              onClick={() => setShowSetup((open) => !open)}
              className="px-1.5 py-0.5 rounded-md bg-[#FB542B] text-white text-[9px] font-semibold"
            >
              {showSetup ? 'Hide setup' : 'Bridge setup'}
            </button>
            <button
              type="button"
              onClick={() => window.open('https://github.com/imputnet/cobalt', '_blank', 'noopener,noreferrer')}
              className={cx('flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border text-[9px] font-medium', dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600')}
            >
              <ExternalLink className="w-2.5 h-2.5" /> cobalt
            </button>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyText(
                  `${EXTRACTOR_SETUP.env}=https://your-cobalt-instance.example\n# Then redeploy. /api/media forwards { url, quality, mode } to cobalt.`
                );
                brave.showToast(ok ? 'Setup snippet copied' : 'Clipboard blocked', ok ? 'success' : 'error');
              }}
              className={cx('px-1.5 py-0.5 rounded-md border text-[9px] font-medium', dark ? 'border-slate-700' : 'border-slate-300')}
            >
              Copy env
            </button>
          </div>
          {showSetup && (
            <ul className={cx('mt-1.5 space-y-1 text-[9px] list-disc pl-3.5', dark ? 'text-slate-400' : 'text-slate-600')}>
              {EXTRACTOR_SETUP.docs.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>

        {jobs.length === 0 ? (
          <EmptyState
            dark={dark}
            icon={<Download className="w-8 h-8" />}
            title="No downloads yet"
            detail="Open a video link in Brave and tap Download. Files are written to /sdcard/Movies or /sdcard/Music."
          />
        ) : (
          jobs.map((job) => {
            const meta = STATUS_META[job.status] ?? STATUS_META.queued;
            const percent = job.totalBytes > 0 ? (job.receivedBytes / job.totalBytes) * 100 : job.status === 'downloading' ? 12 : 0;
            const openUrl = job.directUrl || job.sourceUrl;
            return (
              <div key={job.id} className={cx('rounded-xl border p-2', dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200')}>
                <div className="flex items-start gap-2">
                  <div className={cx('w-7 h-7 rounded-lg flex items-center justify-center shrink-0', dark ? 'bg-slate-800' : 'bg-slate-100')}>
                    {job.kind === 'audio' ? (
                      <FileAudio className="w-3.5 h-3.5 text-amber-500" />
                    ) : (
                      <FileVideo className="w-3.5 h-3.5 text-sky-500" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-semibold truncate">{job.title}</div>
                    <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                      <Chip dark={dark} tone={meta.tone}>
                        {job.status === 'downloading' && <Loader2 className="w-2 h-2 animate-spin" />}
                        {meta.label}
                      </Chip>
                      <span className={cx('text-[9px]', dark ? 'text-slate-500' : 'text-slate-500')}>
                        {job.formatLabel} · {job.folder}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove download"
                    onClick={() => downloadManager.remove(job.id)}
                    className={cx('p-0.5 rounded', dark ? 'text-slate-500 hover:bg-slate-800' : 'text-slate-400 hover:bg-slate-100')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>

                {(job.status === 'downloading' || job.status === 'paused' || job.status === 'queued') && (
                  <div className="mt-1.5 space-y-1">
                    <ProgressBar
                      value={percent}
                      dark={dark}
                      accent={job.status === 'paused' ? '#F59E0B' : BRAVE_ORANGE}
                    />
                    <div className={cx('flex items-center justify-between text-[9px]', dark ? 'text-slate-400' : 'text-slate-500')}>
                      <span>
                        {formatBytes(job.receivedBytes)}
                        {job.totalBytes > 0 ? ` / ${formatBytes(job.totalBytes)}` : ''}
                      </span>
                      {job.status === 'downloading' && <span>{formatBytes(job.speedBps)}/s</span>}
                    </div>
                  </div>
                )}

                {job.status === 'completed' && (
                  <div className="mt-1 flex items-center gap-1">
                    <Chip dark={dark} tone="green">
                      <Check className="w-2 h-2" /> {formatBytes(job.receivedBytes)} in {job.folder}
                    </Chip>
                    <button
                      type="button"
                      onClick={() => (job.fileId ? void downloadVirtualFileToPc(job.fileId) : undefined)}
                      className="ml-auto flex items-center gap-0.5 text-[9px] font-semibold text-[#FB542B]"
                    >
                      <Save className="w-2.5 h-2.5" /> Save to PC
                    </button>
                  </div>
                )}

                {job.error && (job.status === 'failed' || job.status === 'needs-bridge' || job.status === 'paused') && (
                  <div className={cx('mt-1 text-[9px] leading-snug flex items-start gap-1', job.status === 'failed' ? 'text-red-500' : dark ? 'text-slate-400' : 'text-slate-500')}>
                    <Info className="w-2.5 h-2.5 mt-0.5 shrink-0" />
                    {job.error}
                  </div>
                )}

                <div className={cx('mt-1.5 pt-1.5 border-t flex items-center gap-1', dark ? 'border-slate-800' : 'border-slate-100')}>
                  {job.status === 'downloading' && (
                    <JobButton dark={dark} onClick={() => downloadManager.pause(job.id)} icon={<Pause className="w-2.5 h-2.5" />} label="Pause" />
                  )}
                  {(job.status === 'paused' || job.status === 'failed' || job.status === 'needs-bridge') && (
                    <JobButton dark={dark} onClick={() => downloadManager.retry(job.id)} icon={<RefreshCw className="w-2.5 h-2.5" />} label="Retry" />
                  )}
                  {job.status === 'paused' && (
                    <JobButton dark={dark} onClick={() => downloadManager.resume(job.id)} icon={<Play className="w-2.5 h-2.5" />} label="Resume" />
                  )}
                  <JobButton dark={dark} onClick={() => window.open(openUrl, '_blank', 'noopener,noreferrer')} icon={<ExternalLink className="w-2.5 h-2.5" />} label="Open source" />
                  <span className={cx('ml-auto text-[8px]', dark ? 'text-slate-600' : 'text-slate-400')}>{relativeTime(job.createdAt)}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

const JobButton: React.FC<{
  dark: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}> = ({ dark, onClick, icon, label }) => (
  <button
    type="button"
    onClick={onClick}
    className={cx(
      'flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-medium border',
      dark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
    )}
  >
    {icon}
    {label}
  </button>
);

/* -------------------------------------------------------------------------- */
/*  History                                                                   */
/* -------------------------------------------------------------------------- */

function dayLabel(key: string): string {
  const today = dayKey();
  const yesterday = dayKey(Date.now() - 86_400_000);
  if (key === today) return 'Today';
  if (key === yesterday) return 'Yesterday';
  return new Date(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export const HistoryPage: React.FC<PageProps> = ({ brave, dark }) => {
  const [query, setQuery] = useState('');
  const entries = brave.state.history.filter(
    (entry) =>
      !query.trim() ||
      entry.title.toLowerCase().includes(query.toLowerCase()) ||
      entry.url.toLowerCase().includes(query.toLowerCase())
  );
  const grouped = entries.reduce<Record<string, typeof entries>>((acc, entry) => {
    const key = new Date(entry.visitedAt).toISOString().slice(0, 10);
    acc[key] = acc[key] ?? [];
    acc[key].push(entry);
    return acc;
  }, {});

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader
        dark={dark}
        title="History"
        subtitle={`${brave.state.history.length} visits`}
        onBack={brave.backOrHome}
        action={
          brave.state.history.length > 0 ? (
            <button type="button" onClick={brave.clearHistory} className="text-[10px] font-semibold text-red-500 px-1">
              Clear all
            </button>
          ) : undefined
        }
      />
      <div className="p-2.5 space-y-2">
        <div className={cx('flex items-center gap-1 px-2 py-1 rounded-lg border', dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200')}>
          <Search className="w-3 h-3 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search history"
            className="flex-1 bg-transparent text-[11px] outline-none"
          />
        </div>

        {entries.length === 0 ? (
          <EmptyState dark={dark} icon={<HistoryIcon className="w-8 h-8" />} title="No history yet" detail="Pages you visit in normal tabs appear here. Private tabs never write history." />
        ) : (
          Object.entries(grouped).map(([key, dayEntries]) => (
            <div key={key}>
              <div className={cx('text-[9px] font-semibold uppercase tracking-wide mb-1', dark ? 'text-slate-500' : 'text-slate-400')}>
                {dayLabel(key)}
              </div>
              <div className={cx('rounded-xl border divide-y overflow-hidden', dark ? 'bg-slate-900 border-slate-800 divide-slate-800' : 'bg-white border-slate-200 divide-slate-100')}>
                {dayEntries.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 px-2 py-1.5">
                    <SiteAvatar url={entry.url} label={entry.title} size={18} color="#334155" />
                    <button type="button" onClick={() => brave.navigate(entry.url)} className="flex-1 min-w-0 text-left">
                      <div className="text-[10px] font-medium truncate">{entry.title}</div>
                      <div className="text-[9px] text-slate-500 truncate">{hostOf(entry.url)}</div>
                    </button>
                    <span className="text-[8px] text-slate-400 shrink-0">
                      {new Date(entry.visitedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <button
                      type="button"
                      aria-label="Delete entry"
                      onClick={() => brave.removeHistoryEntry(entry.id)}
                      className={cx('p-0.5 rounded shrink-0', dark ? 'text-slate-500 hover:bg-slate-800' : 'text-slate-400 hover:bg-slate-100')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Bookmarks                                                                 */
/* -------------------------------------------------------------------------- */

export const BookmarksPage: React.FC<PageProps> = ({ brave, dark }) => (
  <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
    <PageHeader dark={dark} title="Bookmarks" subtitle={`${brave.state.bookmarks.length} saved`} onBack={brave.backOrHome} />
    <div className="p-2.5 space-y-2">
      {brave.state.bookmarks.length === 0 ? (
        <EmptyState
          dark={dark}
          icon={<Bookmark className="w-8 h-8" />}
          title="No bookmarks"
          detail="Open a page and tap the bookmark icon in the menu — or tap the star in a site card."
        />
      ) : (
        <div className={cx('rounded-xl border divide-y overflow-hidden', dark ? 'bg-slate-900 border-slate-800 divide-slate-800' : 'bg-white border-slate-200 divide-slate-100')}>
          {brave.state.bookmarks.map((bookmark) => (
            <div key={bookmark.id} className="flex items-center gap-2 px-2 py-1.5">
              <SiteAvatar url={bookmark.url} label={bookmark.title} size={20} color="#FB542B" />
              <button type="button" onClick={() => brave.navigate(bookmark.url)} className="flex-1 min-w-0 text-left">
                <div className="text-[10px] font-medium truncate">{bookmark.title}</div>
                <div className="text-[9px] text-slate-500 truncate">{hostOf(bookmark.url)}</div>
              </button>
              <ChevronRight className="w-3 h-3 text-slate-400" />
              <button
                type="button"
                aria-label="Remove bookmark"
                onClick={() => brave.removeBookmark(bookmark.id)}
                className={cx('p-0.5 rounded shrink-0', dark ? 'text-slate-500 hover:bg-slate-800' : 'text-slate-400 hover:bg-slate-100')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
);

/* -------------------------------------------------------------------------- */
/*  Rewards                                                                   */
/* -------------------------------------------------------------------------- */

export const RewardsPage: React.FC<PageProps> = ({ brave, dark }) => {
  const rewards = brave.state.rewards;
  const currentHost = hostOf(brave.activeTab?.url ?? '') || 'brave.com';
  const monthLabel = new Date().toLocaleDateString(undefined, { month: 'long' });

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader
        dark={dark}
        title="Brave Rewards"
        subtitle="Sandbox BAT ledger"
        onBack={brave.backOrHome}
        action={<SwitchControl dark={dark} checked={rewards.enabled} onChange={brave.toggleRewards} label="Brave Rewards" />}
      />

      <div className="p-2.5 space-y-2">
        <div className="rounded-2xl p-3 bg-gradient-to-br from-[#FB542B] via-[#E8451C] to-[#B92E0A] text-white shadow-lg">
          <div className="flex items-center gap-1 text-[10px] font-medium opacity-90">
            <Coins className="w-3 h-3" /> BAT balance
          </div>
          <div className="text-2xl font-semibold tabular-nums leading-tight mt-0.5">{rewards.bat.toFixed(2)}</div>
          <div className="flex items-center gap-2 mt-1 text-[10px] opacity-90">
            <span>{rewards.adsThisMonth} ads this month</span>
            <span>·</span>
            <span>+{rewards.earnedThisMonth.toFixed(2)} BAT earned</span>
          </div>
          <button
            type="button"
            disabled={!rewards.enabled}
            onClick={brave.claimAdReward}
            className={cx(
              'mt-2 w-full py-1.5 rounded-lg bg-white/95 text-[11px] font-semibold flex items-center justify-center gap-1',
              rewards.enabled ? 'text-[#B92E0A]' : 'opacity-50 text-slate-500'
            )}
          >
            <Sparkles className="w-3 h-3" /> View a sample ad
          </button>
        </div>

        <SectionCard dark={dark} title={`Tip ${currentHost}`}>
          <div className="flex items-center gap-1.5">
            {[0.25, 1, 5].map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => brave.tipCreator(currentHost, amount)}
                className={cx('flex-1 py-1.5 rounded-lg border text-[11px] font-semibold', dark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-50')}
              >
                {amount} BAT
              </button>
            ))}
            <button
              type="button"
              aria-label="Send custom tip"
              onClick={() => brave.tipCreator(currentHost, 0.5)}
              className="py-1.5 px-2 rounded-lg bg-[#FB542B] text-white"
            >
              <Send className="w-3 h-3" />
            </button>
          </div>
          <p className={cx('text-[9px] mt-1.5', dark ? 'text-slate-500' : 'text-slate-400')}>
            Tips use the local sandbox ledger. No real BAT or wallets are involved.
          </p>
        </SectionCard>

        <SectionCard dark={dark}>
          <SwitchRow
            dark={dark}
            label="Auto-contribute"
            detail="Send a small monthly contribution to sites you use most."
            checked={rewards.autoContribute}
            onChange={brave.toggleAutoContribute}
          />
        </SectionCard>

        <SectionCard dark={dark} title={`${monthLabel} statement`}>
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <MiniStat dark={dark} label="Ads" value={String(rewards.adsThisMonth)} />
            <MiniStat dark={dark} label="Earned" value={`${rewards.earnedThisMonth.toFixed(2)}`} />
            <MiniStat dark={dark} label="Balance" value={rewards.bat.toFixed(2)} />
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Activity">
          {rewards.activity.length === 0 ? (
            <div className={cx('text-[10px] py-2 text-center', dark ? 'text-slate-500' : 'text-slate-400')}>
              No activity yet. Claim a sample ad to start the ledger.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
              {rewards.activity.slice(0, 12).map((item) => (
                <div key={item.id} className="flex items-center gap-2 py-1">
                  <div className={cx('w-5 h-5 rounded-full flex items-center justify-center shrink-0', item.amount > 0 ? 'bg-emerald-500/15' : 'bg-orange-500/15')}>
                    {item.amount > 0 ? <Plus className="w-2.5 h-2.5 text-emerald-500" /> : <Send className="w-2.5 h-2.5 text-orange-500" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-medium truncate">{item.label}</div>
                    <div className="text-[8px] text-slate-500">{relativeTime(item.at)}</div>
                  </div>
                  <span className={cx('text-[10px] font-semibold tabular-nums', item.amount > 0 ? 'text-emerald-500' : 'text-orange-500')}>
                    {item.amount > 0 ? '+' : ''}
                    {item.amount.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SandboxNote dark={dark}>
          Brave Rewards inside DroidPocket is an emulated ledger for UI testing. It never connects to
          Uphold, Gemini or a custodial wallet.
        </SandboxNote>
      </div>
    </div>
  );
};

const SwitchControl: React.FC<{ dark: boolean; checked: boolean; onChange: (next: boolean) => void; label: string }> = ({
  dark,
  checked,
  onChange,
  label,
}) => {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={cx('flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-semibold border', checked ? 'border-emerald-500/40 text-emerald-500' : dark ? 'border-slate-700 text-slate-400' : 'border-slate-200 text-slate-500')}
      aria-label={label}
    >
      <span className={cx('w-1.5 h-1.5 rounded-full', checked ? 'bg-emerald-500' : 'bg-slate-400')} />
      {checked ? 'On' : 'Off'}
    </button>
  );
};

function MiniStat({ dark, label, value }: { dark: boolean; label: string; value: string }) {
  return (
    <div className={cx('rounded-lg py-1.5', dark ? 'bg-slate-950' : 'bg-slate-50')}>
      <div className="text-[13px] font-semibold tabular-nums">{value}</div>
      <div className={cx('text-[8px] uppercase tracking-wide', dark ? 'text-slate-500' : 'text-slate-400')}>{label}</div>
    </div>
  );
}

export function SandboxNote({ dark, children }: { dark: boolean; children: React.ReactNode }) {
  return (
    <div className={cx('flex items-start gap-1.5 rounded-lg border p-2 text-[9px] leading-snug', dark ? 'border-slate-800 text-slate-500' : 'border-slate-200 text-slate-500')}>
      <Info className="w-3 h-3 shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Wallet                                                                    */
/* -------------------------------------------------------------------------- */

export const WalletPage: React.FC<PageProps> = ({ brave, dark }) => {
  const wallet = brave.state.wallet;
  const rewards = brave.state.rewards;
  const assets = [
    { symbol: 'BAT', name: 'Basic Attention Token', amount: rewards.bat.toFixed(2), color: '#FB542B' },
    { symbol: 'ETH', name: 'Ethereum', amount: '0.00', color: '#627EEA' },
    { symbol: 'USDC', name: 'USD Coin', amount: '0.00', color: '#2775CA' },
  ];

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader dark={dark} title="Brave Wallet" subtitle="Sandbox · watch-only" onBack={brave.backOrHome} />
      <div className="p-2.5 space-y-2">
        <SectionCard dark={dark}>
          <Segmented
            dark={dark}
            value={wallet.network}
            onChange={(value) => brave.setWalletNetwork(value)}
            options={[
              { id: 'Ethereum', label: 'Ethereum' },
              { id: 'Solana', label: 'Solana' },
              { id: 'Filecoin', label: 'Filecoin' },
            ]}
          />
          <div className={cx('mt-2 rounded-lg p-2 border', dark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200')}>
            <div className="text-[9px] uppercase tracking-wide text-slate-500 flex items-center gap-1">
              <Wallet className="w-2.5 h-2.5" /> {wallet.network} address
            </div>
            <div className="text-[11px] font-mono break-all mt-0.5">
              {wallet.address ?? 'No sandbox address generated yet'}
            </div>
            <div className="flex gap-1.5 mt-1.5">
              {wallet.address ? (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyText(wallet.address ?? '');
                      brave.showToast(ok ? 'Address copied' : 'Clipboard blocked', ok ? 'success' : 'error');
                    }}
                    className={cx('flex items-center gap-1 px-2 py-1 rounded-md border text-[9px] font-medium', dark ? 'border-slate-700' : 'border-slate-300')}
                  >
                    <Copy className="w-2.5 h-2.5" /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={brave.createSandboxWallet}
                    className="px-2 py-1 rounded-md bg-[#FB542B] text-white text-[9px] font-semibold"
                  >
                    Rotate address
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={brave.createSandboxWallet}
                  className="px-2 py-1 rounded-md bg-[#FB542B] text-white text-[9px] font-semibold"
                >
                  Create sandbox wallet
                </button>
              )}
            </div>
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Portfolio">
          <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
            {assets.map((asset) => (
              <div key={asset.symbol} className="flex items-center gap-2 py-1.5">
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[8px] font-semibold" style={{ background: asset.color }}>
                  {asset.symbol.slice(0, 1)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-medium">{asset.symbol}</div>
                  <div className="text-[8px] text-slate-500 truncate">{asset.name}</div>
                </div>
                <span className="text-[11px] font-semibold tabular-nums">{asset.amount}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        <SandboxNote dark={dark}>
          This wallet is a UI sandbox: the address is generated locally and no private keys, seed
          phrases or signing exist. Never send real funds to it.
        </SandboxNote>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  VPN                                                                       */
/* -------------------------------------------------------------------------- */

export const VpnPage: React.FC<PageProps> = ({ brave, dark }) => {
  const vpn = brave.state.vpn;
  const region = vpnRegionById(vpn.regionId);
  const ip = brave.effectiveVpnIp;
  const connected = vpn.status === 'connected';
  const busy = vpn.status === 'connecting' || vpn.status === 'disconnecting';
  const [splitInput, setSplitInput] = useState('');
  const [showServers, setShowServers] = useState(false);

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader dark={dark} title="VPN + Firewall" subtitle={connected ? 'Protected' : 'Not connected'} onBack={brave.backOrHome} />
      <div className="p-2.5 space-y-2">
        <div
          className={cx(
            'rounded-2xl p-3 border text-center',
            connected
              ? 'border-emerald-500/40 bg-gradient-to-br from-emerald-500/15 to-emerald-500/5'
              : dark
                ? 'border-slate-800 bg-slate-900'
                : 'border-slate-200 bg-white'
          )}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => (connected ? brave.disconnectVpn() : brave.connectVpn())}
            className={cx(
              'relative w-16 h-16 rounded-full flex items-center justify-center mx-auto transition-all',
              connected ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/30' : 'bg-[#FB542B] text-white shadow-lg shadow-[#FB542B]/30',
              busy && 'animate-pulse'
            )}
            aria-label={connected ? 'Disconnect VPN' : 'Connect VPN'}
          >
            {busy ? <RefreshCw className="w-7 h-7 animate-spin" /> : <Power className="w-7 h-7" />}
          </button>
          <div className="text-[13px] font-semibold mt-2">
            {connected ? 'VPN is on' : vpn.status === 'connecting' ? 'Connecting…' : vpn.status === 'disconnecting' ? 'Disconnecting…' : 'VPN is off'}
          </div>
          <div className={cx('text-[10px] mt-0.5 flex items-center justify-center gap-1', dark ? 'text-slate-400' : 'text-slate-500')}>
            <span>{region.flag} {region.country} · {region.city}</span>
            <span>·</span>
            <span>{region.latencyMs} ms</span>
          </div>
          {connected && (
            <div className={cx('mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono', dark ? 'bg-slate-950 text-slate-300' : 'bg-white text-slate-600')}>
              <Globe className="w-2.5 h-2.5" /> {ip} · WireGuard
            </div>
          )}
        </div>

        <SectionCard
          dark={dark}
          title="Location"
          action={
            <button type="button" onClick={() => setShowServers((open) => !open)} className="text-[9px] font-semibold text-[#FB542B]">
              {showServers ? 'Hide servers' : 'All servers'}
            </button>
          }
        >
          <div className="space-y-1.5">
            <SwitchRow
              dark={dark}
              label="Auto-select fastest server"
              detail="Brave measures latency and picks a region for you."
              checked={vpn.autoRegion}
              onChange={(next) => (next ? brave.setVpnRegion('auto') : brave.setVpnRegion('in-bom'))}
            />
            <button
              type="button"
              onClick={() => setShowServers((open) => !open)}
              className={cx('w-full flex items-center gap-2 p-1.5 rounded-lg border text-left', dark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50')}
            >
              <span className="text-base">{region.flag}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[10px] font-medium truncate">{region.country}</span>
                <span className="block text-[8px] text-slate-500">{region.city} · {region.latencyMs} ms</span>
              </span>
              <MapPin className="w-3 h-3 text-slate-400" />
            </button>
            {showServers && (
              <div className="max-h-44 overflow-y-auto thin-scrollbar space-y-0.5 pr-0.5">
                {VPN_REGIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => brave.setVpnRegion(item.id)}
                    className={cx(
                      'w-full flex items-center gap-1.5 px-1.5 py-1 rounded-md text-left text-[10px]',
                      vpn.regionId === item.id
                        ? 'bg-[#FB542B]/15 text-[#FB542B] font-semibold'
                        : dark
                          ? 'hover:bg-slate-800 text-slate-300'
                          : 'hover:bg-slate-100 text-slate-600'
                    )}
                  >
                    <span>{item.flag}</span>
                    <span className="flex-1 truncate">{item.country} · {item.city}</span>
                    <span className="text-[8px] text-slate-500">{item.latencyMs} ms</span>
                    {vpn.regionId === item.id && <Check className="w-3 h-3" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Protection">
          <SwitchRow
            dark={dark}
            label="Brave Firewall"
            detail="Blocks unwanted inbound connections while the tunnel is up."
            checked={vpn.firewall}
            onChange={(next) => brave.updateVpn({ firewall: next })}
          />
          <SwitchRow
            dark={dark}
            label="Kill switch"
            detail="Drops traffic if the tunnel fails instead of falling back to your ISP."
            checked={vpn.killSwitch}
            onChange={(next) => brave.updateVpn({ killSwitch: next })}
          />
        </SectionCard>

        <SectionCard dark={dark} title="Split tunneling">
          <div className="flex items-center gap-1">
            <input
              value={splitInput}
              onChange={(event) => setSplitInput(event.target.value)}
              placeholder="example.com"
              className={cx('flex-1 px-1.5 py-1 rounded-md border text-[10px] outline-none', dark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200')}
            />
            <button
              type="button"
              onClick={() => {
                if (!splitInput.trim()) return;
                brave.toggleSplitTunnel(splitInput);
                setSplitInput('');
              }}
              className="px-1.5 py-1 rounded-md bg-[#FB542B] text-white"
              aria-label="Add split tunnel host"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1 mt-1.5">
            {vpn.splitTunnel.length === 0 ? (
              <span className={cx('text-[9px]', dark ? 'text-slate-500' : 'text-slate-400')}>
                All sites use the tunnel. Add hosts to bypass it.
              </span>
            ) : (
              vpn.splitTunnel.map((host) => (
                <button
                  key={host}
                  type="button"
                  onClick={() => brave.toggleSplitTunnel(host)}
                  className={cx('inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono border', dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600')}
                >
                  {host}
                  <X className="w-2 h-2" />
                </button>
              ))
            )}
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Data">
          <div className="grid grid-cols-2 gap-1.5">
            <MiniStat dark={dark} label="This session" value={formatBytes(vpn.sessionBytes)} />
            <MiniStat dark={dark} label="This month" value={formatBytes(vpn.monthlyBytes)} />
          </div>
        </SectionCard>

        <SandboxNote dark={dark}>
          This is the emulated Android image, so the tunnel is a UI model: the indicator in the
          Android status bar and all counters are driven by this page. No traffic is actually
          re-routed. Direct file downloads use the host network.
        </SandboxNote>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Playlist                                                                  */
/* -------------------------------------------------------------------------- */

export const PlaylistPage: React.FC<PageProps> = ({ brave, dark }) => {
  const playlist = brave.state.playlist;
  const [active, setActive] = useState<PlaylistItem | null>(playlist[0] ?? null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!active) {
      setMediaUrl(null);
      return;
    }
    let revoked: string | null = null;
    let alive = true;
    setError('');
    getVirtualFileBlob(active.fileId)
      .then((record) => {
        if (!alive) return;
        if (!record) {
          setError('File is no longer in the virtual disk.');
          return;
        }
        const url = URL.createObjectURL(record.blob);
        revoked = url;
        setMediaUrl(url);
      })
      .catch(() => alive && setError('Could not read the file from IndexedDB.'));
    return () => {
      alive = false;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [active]);

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader dark={dark} title="Brave Playlist" subtitle={`${playlist.length} saved for later`} onBack={brave.backOrHome} />
      <div className="p-2.5 space-y-2">
        {playlist.length === 0 ? (
          <EmptyState dark={dark} icon={<ListVideo className="w-8 h-8" />} title="Playlist is empty" detail="Completed video and audio downloads are added here automatically. They play from /sdcard without a network connection." />
        ) : (
          <>
            {active && (
              <div className={cx('rounded-xl border overflow-hidden', dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200')}>
                {active.kind === 'video' ? (
                  mediaUrl ? (
                    <video src={mediaUrl} controls className="w-full aspect-video bg-black" />
                  ) : (
                    <div className="aspect-video bg-slate-900 flex items-center justify-center">
                      {error ? <AlertTriangle className="w-5 h-5 text-amber-500" /> : <Loader2 className="w-5 h-5 animate-spin text-white" />}
                    </div>
                  )
                ) : mediaUrl ? (
                  <div className="p-2">
                    <audio src={mediaUrl} controls className="w-full" />
                  </div>
                ) : (
                  <div className="p-3 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
                  </div>
                )}
                <div className="p-2">
                  <div className="text-[11px] font-semibold truncate">{active.title}</div>
                  <div className="text-[9px] text-slate-500 truncate">{active.folder} · offline copy</div>
                  {error && <div className="text-[9px] text-red-500 mt-1">{error}</div>}
                  <div className="flex gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => void downloadVirtualFileToPc(active.fileId)}
                      className="flex-1 flex items-center justify-center gap-1 py-1 rounded-lg bg-[#FB542B] text-white text-[10px] font-semibold"
                    >
                      <Save className="w-3 h-3" /> Save to PC
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        brave.removeFromPlaylist(active.id);
                        setActive(null);
                      }}
                      className={cx('px-2 py-1 rounded-lg border text-[10px] font-medium', dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className={cx('rounded-xl border divide-y overflow-hidden', dark ? 'bg-slate-900 border-slate-800 divide-slate-800' : 'bg-white border-slate-200 divide-slate-100')}>
              {playlist.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActive(item)}
                  className={cx('w-full flex items-center gap-2 px-2 py-1.5 text-left', active?.id === item.id ? 'bg-[#FB542B]/10' : '')}
                >
                  <div className={cx('w-6 h-6 rounded-md flex items-center justify-center shrink-0', dark ? 'bg-slate-800' : 'bg-slate-100')}>
                    {item.kind === 'video' ? <FileVideo className="w-3 h-3 text-sky-500" /> : <FileAudio className="w-3 h-3 text-amber-500" />}
                  </div>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[10px] font-medium truncate">{item.title}</span>
                    <span className="block text-[9px] text-slate-500 truncate">{hostOf(item.sourceUrl)}</span>
                  </span>
                  <Play className="w-3 h-3 text-[#FB542B]" />
                </button>
              ))}
            </div>
            <SandboxNote dark={dark}>
              Playlist items stream from the emulated <span className="font-mono">/sdcard</span> through
              IndexedDB, so they keep playing even when the source site is offline.
            </SandboxNote>
          </>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Shields stats                                                             */
/* -------------------------------------------------------------------------- */

export const ShieldStatsPage: React.FC<PageProps> = ({ brave, dark }) => {
  const stats = brave.state.shieldStats;
  const days = useMemo(() => {
    return Array.from({ length: 7 }).map((_, index) => {
      const date = new Date(Date.now() - (6 - index) * 86_400_000);
      const key = dayKey(date.getTime());
      return {
        key,
        label: date.toLocaleDateString(undefined, { weekday: 'narrow' }),
        count: stats.daily[key] ?? 0,
      };
    });
  }, [stats.daily]);
  const max = Math.max(1, ...days.map((day) => day.count));

  return (
    <div className={cx('h-full overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900')}>
      <PageHeader
        dark={dark}
        title="Brave Shields"
        subtitle="Global protection"
        onBack={brave.backOrHome}
        action={
          <button type="button" onClick={brave.resetShieldStats} className="text-[9px] font-semibold text-red-500 px-1">
            Reset
          </button>
        }
      />
      <div className="p-2.5 space-y-2">
        <div className="rounded-2xl p-3 bg-gradient-to-br from-[#FB542B] to-[#C0350F] text-white">
          <div className="text-[10px] font-medium opacity-90">Trackers &amp; ads blocked</div>
          <div className="text-2xl font-semibold tabular-nums">{stats.blockedTotal.toLocaleString()}</div>
          <div className="flex items-center gap-3 text-[10px] mt-1 opacity-90">
            <span>{formatBytes(stats.bandwidthSavedBytes)} saved</span>
            <span>{Math.round(stats.timeSavedMs / 60000)} min faster</span>
          </div>
        </div>

        <SectionCard dark={dark} title="Last 7 days">
          <div className="flex items-end justify-between gap-1 h-20">
            {days.map((day) => (
              <div key={day.key} className="flex-1 flex flex-col items-center gap-1">
                <div className="w-full flex-1 flex items-end">
                  <div
                    className="w-full rounded-t bg-[#FB542B]/80"
                    style={{ height: `${Math.max(4, (day.count / max) * 100)}%` }}
                    title={`${day.count} blocked`}
                  />
                </div>
                <span className={cx('text-[8px]', dark ? 'text-slate-500' : 'text-slate-400')}>{day.label}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Protections">
          <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
            {SHIELD_PREF_META.map((meta) => {
              const enabled = brave.settings[meta.key];
              return (
                <div key={meta.key} className="flex items-start gap-2 py-1.5">
                  {enabled ? <ShieldCheck className="w-3 h-3 text-emerald-500 mt-0.5" /> : <Ban className="w-3 h-3 text-slate-400 mt-0.5" />}
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-medium">{meta.label}</div>
                    <div className={cx('text-[9px] leading-snug', dark ? 'text-slate-500' : 'text-slate-500')}>{meta.detail}</div>
                  </div>
                  <Chip dark={dark} tone={enabled ? 'green' : 'neutral'}>
                    {enabled ? 'On' : 'Off'}
                  </Chip>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard dark={dark} title="Per-site overrides">
          {Object.keys(brave.state.siteOverrides).length === 0 ? (
            <div className={cx('text-[10px]', dark ? 'text-slate-500' : 'text-slate-400')}>
              No overrides. Open the shields panel on any site to loosen or tighten protection.
            </div>
          ) : (
            Object.entries(brave.state.siteOverrides).map(([host, prefs]) => (
              <div key={host} className="flex items-center gap-2 py-1">
                <Globe className="w-3 h-3 text-slate-400" />
                <span className="flex-1 text-[10px] font-mono truncate">{host}</span>
                <span className={cx('text-[9px]', dark ? 'text-slate-500' : 'text-slate-400')}>
                  {Object.keys(prefs).length} overrides
                </span>
                <button type="button" onClick={() => brave.resetSiteShield(host)} className="text-[9px] text-red-500 font-medium">
                  Reset
                </button>
              </div>
            ))
          )}
        </SectionCard>

        <SandboxNote dark={dark}>
          In this sandbox the request data is modelled per host: counts, blocked hostnames and
          bandwidth savings are deterministic from the domain, and per-site toggles persist locally.
        </SandboxNote>
      </div>
    </div>
  );
};

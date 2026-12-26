/**
 * Brave for DroidPocket — shared types, defaults and small helpers.
 *
 * Everything here runs inside the emulated Android shell, so network-facing
 * features are layered: real HTTP where the browser allows it, and clearly
 * labelled sandbox models (Shields counters, VPN tunnel, rewards ledger)
 * everywhere a web app cannot reach the OS.
 */

export type BraveInternalPage =
  | 'newtab'
  | 'settings'
  | 'downloads'
  | 'history'
  | 'bookmarks'
  | 'rewards'
  | 'wallet'
  | 'vpn'
  | 'playlist'
  | 'shields-stats'
  | 'about';

export const INTERNAL_PREFIX = 'brave://';

export const INTERNAL_PAGES: Record<Exclude<BraveInternalPage, 'newtab'>, { path: string; title: string }> = {
  settings: { path: 'brave://settings', title: 'Settings' },
  downloads: { path: 'brave://downloads', title: 'Downloads' },
  history: { path: 'brave://history', title: 'History' },
  bookmarks: { path: 'brave://bookmarks', title: 'Bookmarks' },
  rewards: { path: 'brave://rewards', title: 'Brave Rewards' },
  wallet: { path: 'brave://wallet', title: 'Brave Wallet' },
  vpn: { path: 'brave://vpn', title: 'Brave VPN + Firewall' },
  playlist: { path: 'brave://playlist', title: 'Brave Playlist' },
  'shields-stats': { path: 'brave://shields', title: 'Shields' },
  about: { path: 'brave://about', title: 'About Brave' },
};

export function internalPageFromUrl(url: string): BraveInternalPage | null {
  if (!url) return 'newtab';
  if (url === 'brave://newtab' || url === INTERNAL_PREFIX) return 'newtab';
  const match = Object.entries(INTERNAL_PAGES).find(([, meta]) => meta.path === url);
  return match ? (match[0] as BraveInternalPage) : null;
}

export type ShieldPrefKey =
  | 'blockAds'
  | 'blockTrackers'
  | 'blockScripts'
  | 'blockFingerprinting'
  | 'blockCookieNotices'
  | 'blockPhishing'
  | 'httpsUpgrade';

export type SearchEngineId = 'brave' | 'google' | 'duckduckgo' | 'startpage' | 'ecosia' | 'wikipedia';

export interface SearchEngine {
  id: SearchEngineId;
  label: string;
  short: string;
  color: string;
  searchUrl: (query: string) => string;
  homeUrl: string;
}

export const SEARCH_ENGINES: SearchEngine[] = [
  {
    id: 'brave',
    label: 'Brave Search',
    short: 'Brave',
    color: '#FB542B',
    searchUrl: (q) => `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
    homeUrl: 'https://search.brave.com',
  },
  {
    id: 'google',
    label: 'Google',
    short: 'Google',
    color: '#4285F4',
    searchUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
    homeUrl: 'https://www.google.com',
  },
  {
    id: 'duckduckgo',
    label: 'DuckDuckGo',
    short: 'DuckDuckGo',
    color: '#DE5833',
    searchUrl: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
    homeUrl: 'https://duckduckgo.com',
  },
  {
    id: 'startpage',
    label: 'Startpage',
    short: 'Startpage',
    color: '#6D6D6D',
    searchUrl: (q) => `https://www.startpage.com/sp/search?query=${encodeURIComponent(q)}`,
    homeUrl: 'https://www.startpage.com',
  },
  {
    id: 'ecosia',
    label: 'Ecosia',
    short: 'Ecosia',
    color: '#1B7B4B',
    searchUrl: (q) => `https://www.ecosia.org/search?q=${encodeURIComponent(q)}`,
    homeUrl: 'https://www.ecosia.org',
  },
  {
    id: 'wikipedia',
    label: 'Wikipedia',
    short: 'Wikipedia',
    color: '#334155',
    searchUrl: (q) => `https://en.m.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`,
    homeUrl: 'https://en.m.wikipedia.org',
  },
];

export function searchEngineById(id: SearchEngineId): SearchEngine {
  return SEARCH_ENGINES.find((engine) => engine.id === id) ?? SEARCH_ENGINES[0];
}

export interface BraveSettings {
  searchEngine: SearchEngineId;
  blockAds: boolean;
  blockTrackers: boolean;
  blockScripts: boolean;
  blockFingerprinting: boolean;
  blockCookieNotices: boolean;
  blockPhishing: boolean;
  httpsUpgrade: boolean;
  /** Opt-in reader mode: sends the URL to the public r.jina.ai text proxy. */
  readerProxy: boolean;
  videoFolder: string;
  audioFolder: string;
  preferredQuality: string;
  addToPlaylist: boolean;
  showNews: boolean;
  newTabStats: boolean;
  torInPrivate: boolean;
}

export const DEFAULT_SETTINGS: BraveSettings = {
  searchEngine: 'brave',
  blockAds: true,
  blockTrackers: true,
  blockScripts: false,
  blockFingerprinting: true,
  blockCookieNotices: true,
  blockPhishing: true,
  httpsUpgrade: true,
  readerProxy: false,
  videoFolder: '/sdcard/Movies',
  audioFolder: '/sdcard/Music',
  preferredQuality: '1080p',
  addToPlaylist: true,
  showNews: true,
  newTabStats: true,
  torInPrivate: true,
};

export interface BraveTab {
  id: string;
  url: string;
  title: string;
  private: boolean;
  history: string[];
  historyIndex: number;
  reader: boolean;
  createdAt: number;
}

export interface Bookmark {
  id: string;
  url: string;
  title: string;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  host: string;
  visitedAt: number;
  private: boolean;
}

export interface ShieldStats {
  blockedTotal: number;
  bandwidthSavedBytes: number;
  timeSavedMs: number;
  daily: Record<string, number>;
}

export interface VpnRegion {
  id: string;
  country: string;
  city: string;
  flag: string;
  latencyMs: number;
  ip: string;
}

export type VpnStatus = 'off' | 'connecting' | 'connected' | 'disconnecting';

export interface VpnState {
  status: VpnStatus;
  regionId: string;
  autoRegion: boolean;
  firewall: boolean;
  killSwitch: boolean;
  splitTunnel: string[];
  connectedAt: number | null;
  sessionBytes: number;
  monthlyBytes: number;
}

export type RewardsActivityKind = 'ad' | 'tip' | 'contribution';

export interface RewardsActivity {
  id: string;
  kind: RewardsActivityKind;
  label: string;
  amount: number;
  at: number;
}

export interface RewardsState {
  enabled: boolean;
  bat: number;
  adsThisMonth: number;
  earnedThisMonth: number;
  autoContribute: boolean;
  activity: RewardsActivity[];
}

export interface WalletState {
  address: string | null;
  createdAt: number | null;
  network: 'Ethereum' | 'Solana' | 'Filecoin';
}

export interface PlaylistItem {
  id: string;
  title: string;
  fileId: string;
  kind: 'video' | 'audio';
  folder: string;
  addedAt: number;
  sourceUrl: string;
}

export interface SiteShieldOverrides {
  [host: string]: Partial<Record<ShieldPrefKey, boolean>>;
}

export interface BraveState {
  settings: BraveSettings;
  tabs: BraveTab[];
  activeTabId: string;
  bookmarks: Bookmark[];
  history: HistoryEntry[];
  shieldStats: ShieldStats;
  siteOverrides: SiteShieldOverrides;
  vpn: VpnState;
  rewards: RewardsState;
  wallet: WalletState;
  playlist: PlaylistItem[];
  closedTabs: { url: string; title: string; closedAt: number }[];
}

export const VPN_REGIONS: VpnRegion[] = [
  { id: 'auto', country: 'Fastest', city: 'Auto-select', flag: '⚡', latencyMs: 8, ip: '' },
  { id: 'us-ny', country: 'United States', city: 'New York', flag: '🇺🇸', latencyMs: 24, ip: '104.28.14.61' },
  { id: 'us-la', country: 'United States', city: 'Los Angeles', flag: '🇺🇸', latencyMs: 38, ip: '104.28.22.117' },
  { id: 'ca-tor', country: 'Canada', city: 'Toronto', flag: '🇨🇦', latencyMs: 31, ip: '142.44.208.19' },
  { id: 'uk-lon', country: 'United Kingdom', city: 'London', flag: '🇬🇧', latencyMs: 19, ip: '51.89.44.203' },
  { id: 'de-fra', country: 'Germany', city: 'Frankfurt', flag: '🇩🇪', latencyMs: 16, ip: '49.12.88.140' },
  { id: 'nl-ams', country: 'Netherlands', city: 'Amsterdam', flag: '🇳🇱', latencyMs: 17, ip: '185.104.112.6' },
  { id: 'fr-par', country: 'France', city: 'Paris', flag: '🇫🇷', latencyMs: 21, ip: '51.158.72.94' },
  { id: 'ch-zur', country: 'Switzerland', city: 'Zurich', flag: '🇨🇭', latencyMs: 22, ip: '185.125.190.3' },
  { id: 'se-sto', country: 'Sweden', city: 'Stockholm', flag: '🇸🇪', latencyMs: 25, ip: '46.246.31.118' },
  { id: 'in-bom', country: 'India', city: 'Mumbai', flag: '🇮🇳', latencyMs: 12, ip: '103.87.20.44' },
  { id: 'in-del', country: 'India', city: 'New Delhi', flag: '🇮🇳', latencyMs: 14, ip: '103.87.24.71' },
  { id: 'np-ktm', country: 'Nepal', city: 'Kathmandu', flag: '🇳🇵', latencyMs: 11, ip: '202.70.72.18' },
  { id: 'sg-sin', country: 'Singapore', city: 'Singapore', flag: '🇸🇬', latencyMs: 33, ip: '128.199.94.20' },
  { id: 'jp-tyo', country: 'Japan', city: 'Tokyo', flag: '🇯🇵', latencyMs: 41, ip: '160.16.68.14' },
  { id: 'kr-sel', country: 'South Korea', city: 'Seoul', flag: '🇰🇷', latencyMs: 44, ip: '175.126.73.9' },
  { id: 'au-syd', country: 'Australia', city: 'Sydney', flag: '🇦🇺', latencyMs: 58, ip: '103.14.226.30' },
  { id: 'br-sao', country: 'Brazil', city: 'São Paulo', flag: '🇧🇷', latencyMs: 49, ip: '177.54.144.11' },
  { id: 'za-jnb', country: 'South Africa', city: 'Johannesburg', flag: '🇿🇦', latencyMs: 52, ip: '41.185.20.7' },
  { id: 'ae-dxb', country: 'UAE', city: 'Dubai', flag: '🇦🇪', latencyMs: 29, ip: '185.93.2.45' },
];

export function vpnRegionById(id: string): VpnRegion {
  return VPN_REGIONS.find((region) => region.id === id) ?? VPN_REGIONS[0];
}

export interface TopSite {
  title: string;
  url: string;
  color: string;
  glyph: string;
}

export const TOP_SITES: TopSite[] = [
  { title: 'YouTube', url: 'https://www.youtube.com', color: '#FF0033', glyph: '▶' },
  { title: 'Brave', url: 'https://brave.com', color: '#FB542B', glyph: 'B' },
  { title: 'Wikipedia', url: 'https://en.m.wikipedia.org', color: '#334155', glyph: 'W' },
  { title: 'GitHub', url: 'https://github.com', color: '#111827', glyph: 'G' },
  { title: 'DuckDuckGo', url: 'https://duckduckgo.com', color: '#DE5833', glyph: 'D' },
  { title: 'Reddit', url: 'https://www.reddit.com', color: '#FF4500', glyph: 'R' },
  { title: 'Vimeo', url: 'https://vimeo.com', color: '#1AB7EA', glyph: 'V' },
  { title: 'MDN', url: 'https://developer.mozilla.org', color: '#1F2937', glyph: 'M' },
];

/** Curated sample feed — labelled in the UI; no fabricated live headlines. */
export interface NewsCard {
  source: string;
  title: string;
  blurb: string;
  minutes: number;
  color: string;
  query: string;
}

export const NEWS_SAMPLES: NewsCard[] = [
  {
    source: 'Brave Blog',
    title: 'How Shields block ads and trackers before they load',
    blurb: 'A walk through the request-blocking pipeline that sits inside the browser engine.',
    minutes: 6,
    color: '#FB542B',
    query: 'how Brave Shields block ads and trackers',
  },
  {
    source: 'Privacy Guides',
    title: 'Fingerprinting protection, explained without the math',
    blurb: 'Why randomised canvas and audio noise makes you look like everyone and no one.',
    minutes: 8,
    color: '#0D9488',
    query: 'browser fingerprinting protection explained',
  },
  {
    source: 'Web.dev',
    title: 'HTTPS by default: what changed for mixed content',
    blurb: 'Automatic upgrades, fallbacks, and what breaks when a site still ships http://.',
    minutes: 5,
    color: '#2563EB',
    query: 'https upgrade mixed content browser',
  },
];

export interface DownloadFolderOption {
  path: string;
  label: string;
}

export const DOWNLOAD_FOLDERS: DownloadFolderOption[] = [
  { path: '/sdcard/Movies', label: 'Movies' },
  { path: '/sdcard/Music', label: 'Music' },
  { path: '/sdcard/Download', label: 'Downloads' },
  { path: '/sdcard/Documents', label: 'Documents' },
];

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function dayKey(ts = Date.now()): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function createTab(url = '', isPrivate = false): BraveTab {
  return {
    id: uid('tab'),
    url,
    title: titleForUrl(url, isPrivate),
    private: isPrivate,
    history: url ? [url] : [],
    historyIndex: url ? 0 : -1,
    reader: false,
    createdAt: Date.now(),
  };
}

export function isInternalUrl(url: string): boolean {
  return url.startsWith(INTERNAL_PREFIX) || url === '';
}

export function prettyHost(url: string): string {
  if (!url) return 'New Tab';
  if (url.startsWith(INTERNAL_PREFIX)) {
    const page = internalPageFromUrl(url);
    return page ? `brave://${page === 'newtab' ? 'newtab' : page}` : 'brave://';
  }
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
    return `${parsed.hostname.replace(/^www\./, '')}${path}`;
  } catch {
    return url;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export function prettySiteName(url: string): string {
  const host = hostOf(url);
  if (!host) return 'New Tab';
  const base = host.split('.').slice(0, host.split('.').length > 2 ? -1 : undefined).join('.');
  const label = base || host;
  return label
    .split(/[.-]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function titleForUrl(url: string, isPrivate = false): string {
  if (!url) return isPrivate ? 'Private Tab' : 'New Tab';
  if (url.startsWith(INTERNAL_PREFIX)) {
    const page = internalPageFromUrl(url);
    if (!page) return 'Brave';
    if (page === 'newtab') return 'New Tab';
    return INTERNAL_PAGES[page].title;
  }
  return prettySiteName(url);
}

export function resolveInput(input: string, engine: SearchEngineId): string {
  const raw = input.trim();
  if (!raw) return 'brave://newtab';
  if (/^brave:\/\//i.test(raw)) {
    const slug = raw.replace(/^brave:\/\//i, '').replace(/\/+$/, '');
    if (!slug || slug === 'newtab' || slug === 'start') return 'brave://newtab';
    const direct = Object.entries(INTERNAL_PAGES).find(
      ([key, meta]) => key === slug || meta.path === `brave://${slug}`
    );
    return direct ? direct[1].path : 'brave://newtab';
  }
  if (/^(https?|file|data|blob):/i.test(raw)) return raw;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(raw) && !/\s/.test(raw)) {
    return `https://${raw}`;
  }
  if (/^localhost(:\d+)?(\/.*)?$/i.test(raw)) return `http://${raw}`;
  if (raw.startsWith('!') && raw.length > 2) {
    // Brave-flavoured bang shortcut: !w cats -> Wikipedia
    const [bang, ...rest] = raw.split(/\s+/);
    const query = rest.join(' ');
    const bangMap: Record<string, SearchEngineId> = {
      '!w': 'wikipedia',
      '!g': 'google',
      '!d': 'duckduckgo',
      '!b': 'brave',
      '!s': 'startpage',
      '!e': 'ecosia',
    };
    const target = bangMap[bang.toLowerCase()];
    if (target) return searchEngineById(target).searchUrl(query);
  }
  return searchEngineById(engine).searchUrl(raw);
}

export function relativeTime(ts: number): string {
  const delta = Date.now() - ts;
  if (delta < 60_000) return 'just now';
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
  if (delta < 7 * 86_400_000) return `${Math.floor(delta / 86_400_000)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return '0s';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function hostIsYoutube(url: string): boolean {
  return /(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$/.test(hostOf(url));
}

export function hostIsVimeo(url: string): boolean {
  return /(^|\.)vimeo\.com$/.test(hostOf(url));
}

export function extensionOf(path: string): string {
  const clean = path.split(/[?#]/)[0];
  const match = clean.match(/\.([a-z0-9]{2,5})$/i);
  return match ? match[1].toLowerCase() : '';
}

export const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mkv', 'mov', 'm4v', 'ogv'];
export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'flac'];
export const STREAM_EXTENSIONS = ['m3u8', 'mpd'];

export function isDirectMediaUrl(url: string): boolean {
  const ext = extensionOf(url);
  return (
    VIDEO_EXTENSIONS.includes(ext) || AUDIO_EXTENSIONS.includes(ext) || STREAM_EXTENSIONS.includes(ext)
  );
}

export function isPrivateHost(host: string): boolean {
  return (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    /^(127\.|10\.|192\.168\.|0\.0\.0\.0)/.test(host) ||
    host.startsWith('brave://')
  );
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Vela Browser's own product data — deliberately independent of the Android
 * Vela demo app, so the desktop build has its own identity and defaults.
 */

export const INTERNAL_PREFIX = 'vela://';

export type SearchEngineId = 'duckduckgo' | 'google' | 'startpage' | 'ecosia' | 'wikipedia';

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
    id: 'duckduckgo',
    label: 'DuckDuckGo',
    short: 'DuckDuckGo',
    color: '#DE5833',
    searchUrl: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
    homeUrl: 'https://duckduckgo.com',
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
    searchUrl: (q) => `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`,
    homeUrl: 'https://en.wikipedia.org',
  },
];

export function searchEngineById(id: SearchEngineId): SearchEngine {
  return SEARCH_ENGINES.find((engine) => engine.id === id) ?? SEARCH_ENGINES[0];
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
  if (!host) return 'New tab';
  const parts = host.split('.');
  const base = parts.length > 2 ? parts.slice(-2).join('.') : host;
  return base
    .split(/[.-]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .replace(/\.(Com|Org|Net|Io|Dev|Co)$/i, '');
}

export function titleForUrl(url: string, isPrivate = false): string {
  if (!url) return isPrivate ? 'New private tab' : 'New tab';
  return prettySiteName(url) || (isPrivate ? 'Private tab' : 'New tab');
}

export function resolveInput(input: string, engine: SearchEngineId): string {
  const raw = input.trim();
  if (!raw) return `${INTERNAL_PREFIX}newtab`;
  if (/^vela:\/\//i.test(raw)) {
    const slug = raw.replace(/^vela:\/\//i, '').replace(/\/+$/, '').toLowerCase();
    if (!slug || slug === 'newtab' || slug === 'start') return `${INTERNAL_PREFIX}newtab`;
    return `${INTERNAL_PREFIX}${slug}`;
  }
  if (/^(https?|file|data|blob):/i.test(raw)) return raw;
  if (/^localhost(:\d+)?(\/.*)?$/i.test(raw)) return `http://${raw}`;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+((:\d+)?(\/.*)?)?$/i.test(raw) && !/\s/.test(raw)) {
    return `https://${raw}`;
  }
  if (raw.startsWith('!') && raw.length > 2) {
    const [bang, ...rest] = raw.split(/\s+/);
    const query = rest.join(' ');
    const bangMap: Record<string, SearchEngineId> = {
      '!w': 'wikipedia',
      '!g': 'google',
      '!d': 'duckduckgo',
      '!s': 'startpage',
      '!e': 'ecosia',
    };
    const target = bangMap[bang.toLowerCase()];
    if (target) return searchEngineById(target).searchUrl(query);
  }
  return searchEngineById(engine).searchUrl(raw);
}

export interface VpnRegion {
  id: string;
  country: string;
  city: string;
  flag: string;
  latencyMs: number;
}

export const VPN_REGIONS: VpnRegion[] = [
  { id: 'auto', country: 'Fastest', city: 'Auto-select', flag: '⚡', latencyMs: 8 },
  { id: 'us-ny', country: 'United States', city: 'New York', flag: '🇺🇸', latencyMs: 24 },
  { id: 'us-la', country: 'United States', city: 'Los Angeles', flag: '🇺🇸', latencyMs: 38 },
  { id: 'ca-tor', country: 'Canada', city: 'Toronto', flag: '🇨🇦', latencyMs: 31 },
  { id: 'uk-lon', country: 'United Kingdom', city: 'London', flag: '🇬🇧', latencyMs: 19 },
  { id: 'de-fra', country: 'Germany', city: 'Frankfurt', flag: '🇩🇪', latencyMs: 16 },
  { id: 'nl-ams', country: 'Netherlands', city: 'Amsterdam', flag: '🇳🇱', latencyMs: 17 },
  { id: 'fr-par', country: 'France', city: 'Paris', flag: '🇫🇷', latencyMs: 21 },
  { id: 'ch-zur', country: 'Switzerland', city: 'Zurich', flag: '🇨🇭', latencyMs: 22 },
  { id: 'se-sto', country: 'Sweden', city: 'Stockholm', flag: '🇸🇪', latencyMs: 25 },
  { id: 'in-bom', country: 'India', city: 'Mumbai', flag: '🇮🇳', latencyMs: 12 },
  { id: 'in-del', country: 'India', city: 'New Delhi', flag: '🇮🇳', latencyMs: 14 },
  { id: 'np-ktm', country: 'Nepal', city: 'Kathmandu', flag: '🇳🇵', latencyMs: 11 },
  { id: 'sg-sin', country: 'Singapore', city: 'Singapore', flag: '🇸🇬', latencyMs: 33 },
  { id: 'jp-tyo', country: 'Japan', city: 'Tokyo', flag: '🇯🇵', latencyMs: 41 },
  { id: 'kr-sel', country: 'South Korea', city: 'Seoul', flag: '🇰🇷', latencyMs: 44 },
  { id: 'au-syd', country: 'Australia', city: 'Sydney', flag: '🇦🇺', latencyMs: 58 },
  { id: 'br-sao', country: 'Brazil', city: 'São Paulo', flag: '🇧🇷', latencyMs: 49 },
  { id: 'za-jnb', country: 'South Africa', city: 'Johannesburg', flag: '🇿🇦', latencyMs: 52 },
  { id: 'ae-dxb', country: 'UAE', city: 'Dubai', flag: '🇦🇪', latencyMs: 29 },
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
  { title: 'Wikipedia', url: 'https://en.wikipedia.org', color: '#334155', glyph: 'W' },
  { title: 'GitHub', url: 'https://github.com', color: '#111827', glyph: 'G' },
  { title: 'DuckDuckGo', url: 'https://duckduckgo.com', color: '#DE5833', glyph: 'D' },
  { title: 'Reddit', url: 'https://www.reddit.com', color: '#FF4500', glyph: 'R' },
  { title: 'Vimeo', url: 'https://vimeo.com', color: '#1AB7EA', glyph: 'V' },
  { title: 'MDN', url: 'https://developer.mozilla.org', color: '#1F2937', glyph: 'M' },
  { title: 'Ecosia', url: 'https://www.ecosia.org', color: '#1B7B4B', glyph: 'E' },
];

export interface NewsCard {
  source: string;
  title: string;
  blurb: string;
  minutes: number;
  color: string;
  query: string;
}

/** Curated, clearly-labelled reading suggestions — not a live feed. */
export const NEWS_SAMPLES: NewsCard[] = [
  {
    source: 'Privacy Guides',
    title: 'Fingerprinting protection, explained without the math',
    blurb: 'Why randomised canvas and audio noise makes you look like everyone and no one.',
    minutes: 8,
    color: '#2DD4BF',
    query: 'browser fingerprinting protection explained',
  },
  {
    source: 'Web.dev',
    title: 'HTTPS by default: what changed for mixed content',
    blurb: 'Automatic upgrades, fallbacks, and what breaks when a site still ships http://.',
    minutes: 5,
    color: '#60A5FA',
    query: 'https upgrade mixed content browser',
  },
  {
    source: 'MDN',
    title: 'How browsers decide what counts as a third-party request',
    blurb: 'Origins, site boundaries and why some trackers slip past simple blocklists.',
    minutes: 7,
    color: '#A78BFA',
    query: 'third-party requests browser tracking MDN',
  },
];

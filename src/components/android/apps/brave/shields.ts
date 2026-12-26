import {
  type BraveSettings,
  type ShieldPrefKey,
  type SiteShieldOverrides,
  hostOf,
  isInternalUrl,
} from './model';

export type BlockCategory = 'Ads' | 'Trackers' | 'Fingerprinting' | 'Cookie notices' | 'Phishing';

export interface BlockedItem {
  host: string;
  category: BlockCategory;
}

export interface ShieldProtection {
  key: ShieldPrefKey;
  label: string;
  detail: string;
  enabled: boolean;
  blocked: number;
}

export interface SiteShield {
  host: string;
  isInternal: boolean;
  isSecure: boolean;
  httpsUpgraded: boolean;
  items: BlockedItem[];
  counts: Record<BlockCategory, number>;
  total: number;
  bandwidthSavedBytes: number;
  timeSavedMs: number;
  protections: ShieldProtection[];
  active: boolean;
}

const AVG_REQUEST_BYTES = 38_400;
const AVG_REQUEST_MS = 96;

const TRACKER_POOL: Record<BlockCategory, string[]> = {
  Ads: [
    'doubleclick.net',
    'googlesyndication.com',
    'adservice.google.com',
    'amazon-adsystem.com',
    'adsrvr.org',
    'criteo.com',
    'taboola.com',
    'outbrain.com',
    'pubmatic.com',
    'rubiconproject.com',
    'openx.net',
    'smartadserver.com',
  ],
  Trackers: [
    'google-analytics.com',
    'googletagmanager.com',
    'facebook.net',
    'connect.facebook.net',
    'bat.bing.com',
    'hotjar.com',
    'segment.io',
    'mixpanel.com',
    'scorecardresearch.com',
    'quantserve.com',
    'chartbeat.com',
    'clarity.ms',
    'newrelic.com',
    'sentry.io',
  ],
  Fingerprinting: [
    'fingerprintjs.com',
    'fpjs.io',
    'deviceatlas.com',
    'iovation.com',
    'threatmetrix.com',
    'maxmind.com',
  ],
  'Cookie notices': ['cookiebot.com', 'onetrust.com', 'quantcast.mgr.consensu.org', 'trustarc.com'],
  Phishing: ['phish-trap.brave.com', 'malware-list.brave.com'],
};

const CATEGORY_ORDER: BlockCategory[] = [
  'Ads',
  'Trackers',
  'Fingerprinting',
  'Cookie notices',
  'Phishing',
];

/**
 * A handful of well-known hosts get hand-tuned counts so the new-tab counter
 * tells a believable story instead of pure noise. Everything else is derived
 * deterministically from the hostname.
 */
const KNOWN_HOST_COUNTS: Record<string, Partial<Record<BlockCategory, number>>> = {
  'youtube.com': { Ads: 6, Trackers: 7, Fingerprinting: 1, 'Cookie notices': 1 },
  'search.brave.com': { Ads: 0, Trackers: 0 },
  'brave.com': { Ads: 1, Trackers: 2, Fingerprinting: 0 },
  'github.com': { Ads: 0, Trackers: 2, Fingerprinting: 1 },
  'reddit.com': { Ads: 9, Trackers: 11, Fingerprinting: 2, 'Cookie notices': 1 },
  'x.com': { Ads: 4, Trackers: 8, Fingerprinting: 3 },
  'facebook.com': { Ads: 3, Trackers: 9, Fingerprinting: 3, 'Cookie notices': 1 },
  'instagram.com': { Ads: 7, Trackers: 12, Fingerprinting: 2, 'Cookie notices': 1 },
  'wikipedia.org': { Ads: 0, Trackers: 0, Fingerprinting: 0 },
  'vimeo.com': { Ads: 5, Trackers: 6, Fingerprinting: 1 },
  'nytimes.com': { Ads: 14, Trackers: 18, Fingerprinting: 3, 'Cookie notices': 2 },
  'dailymail.co.uk': { Ads: 18, Trackers: 22, Fingerprinting: 4, 'Cookie notices': 2 },
  'stackoverflow.com': { Ads: 4, Trackers: 3, Fingerprinting: 1, 'Cookie notices': 1 },
  'developer.mozilla.org': { Ads: 0, Trackers: 1 },
  'example.org': { Ads: 0, Trackers: 0 },
  'duckduckgo.com': { Ads: 0, Trackers: 0 },
};

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRandom(seed: number): () => number {
  let state = seed || 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function pick<T>(list: T[], random: () => number): T {
  return list[Math.floor(random() * list.length) % list.length];
}

export function baseDomain(host: string): string {
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  return parts.slice(-2).join('.');
}

export function effectiveShieldPrefs(
  settings: BraveSettings,
  overrides: SiteShieldOverrides,
  host: string
): Record<ShieldPrefKey, boolean> {
  const override = overrides[host] ?? overrides[baseDomain(host)] ?? {};
  return {
    blockAds: override.blockAds ?? settings.blockAds,
    blockTrackers: override.blockTrackers ?? settings.blockTrackers,
    blockScripts: override.blockScripts ?? settings.blockScripts,
    blockFingerprinting: override.blockFingerprinting ?? settings.blockFingerprinting,
    blockCookieNotices: override.blockCookieNotices ?? settings.blockCookieNotices,
    blockPhishing: override.blockPhishing ?? settings.blockPhishing,
    httpsUpgrade: override.httpsUpgrade ?? settings.httpsUpgrade,
  };
}

export const SHIELD_PREF_META: { key: ShieldPrefKey; label: string; detail: string }[] = [
  {
    key: 'blockAds',
    label: 'Block ads',
    detail: 'Strips ad frames, interstitials and pre-roll slots at the request layer.',
  },
  {
    key: 'blockTrackers',
    label: 'Block trackers & cross-site cookies',
    detail: 'Drops analytics beacons and third-party pixels before they run.',
  },
  {
    key: 'blockFingerprinting',
    label: 'Block fingerprinting',
    detail: 'Randomises canvas, audio and font signals to break device IDs.',
  },
  {
    key: 'blockCookieNotices',
    label: 'Block cookie consent notices',
    detail: 'Hides the consent wall and answers “reject all” for you.',
  },
  {
    key: 'blockScripts',
    label: 'Block scripts',
    detail: 'Hard mode: page renders without JavaScript. Some sites will break.',
  },
  {
    key: 'blockPhishing',
    label: 'Block phishing & malware',
    detail: 'Checks requests against the Safe Browsing list.',
  },
  {
    key: 'httpsUpgrade',
    label: 'Upgrade connections to HTTPS',
    detail: 'Rewrites http:// navigations and mixed content to HTTPS where supported.',
  },
];

export function buildSiteShield(
  url: string,
  settings: BraveSettings,
  overrides: SiteShieldOverrides
): SiteShield {
  const isInternal = isInternalUrl(url);
  const host = isInternal ? '' : hostOf(url);
  const prefs = effectiveShieldPrefs(settings, overrides, host);
  const secure =
    isInternal || /^https:/i.test(url) || (prefs.httpsUpgrade && /^http:/i.test(url));
  const httpsUpgraded = !isInternal && /^http:/i.test(url) && prefs.httpsUpgrade;

  if (isInternal || !host) {
    return {
      host,
      isInternal,
      isSecure: true,
      httpsUpgraded: false,
      items: [],
      counts: { Ads: 0, Trackers: 0, Fingerprinting: 0, 'Cookie notices': 0, Phishing: 0 },
      total: 0,
      bandwidthSavedBytes: 0,
      timeSavedMs: 0,
      protections: SHIELD_PREF_META.filter((meta) => meta.key !== 'httpsUpgrade').map((meta) => ({
        key: meta.key,
        label: meta.label,
        detail: meta.detail,
        enabled: prefs[meta.key],
        blocked: 0,
      })),
      active: prefs.blockAds || prefs.blockTrackers || prefs.blockFingerprinting,
    };
  }

  const random = makeRandom(hashString(host));
  const known = KNOWN_HOST_COUNTS[host] ?? KNOWN_HOST_COUNTS[baseDomain(host)];
  const counts: Record<BlockCategory, number> = {
    Ads: known?.Ads ?? (random() > 0.22 ? 2 + Math.floor(random() * 11) : 0),
    Trackers: known?.Trackers ?? (random() > 0.15 ? 3 + Math.floor(random() * 16) : 0),
    Fingerprinting:
      known?.Fingerprinting ?? (settings.blockFingerprinting && random() > 0.45 ? 1 + Math.floor(random() * 3) : 0),
    'Cookie notices':
      known?.['Cookie notices'] ?? (settings.blockCookieNotices && random() > 0.6 ? 1 : 0),
    Phishing: known?.Phishing ?? 0,
  };

  if (!prefs.blockAds) counts.Ads = 0;
  if (!prefs.blockTrackers) counts.Trackers = 0;
  if (!prefs.blockFingerprinting) counts.Fingerprinting = 0;
  if (!prefs.blockCookieNotices) counts['Cookie notices'] = 0;
  if (!prefs.blockPhishing) counts.Phishing = 0;

  const items: BlockedItem[] = [];
  const domain = baseDomain(host);
  CATEGORY_ORDER.forEach((category) => {
    const pool = TRACKER_POOL[category];
    for (let index = 0; index < counts[category]; index += 1) {
      const tracker = pick(pool, random);
      items.push({
        host: index === 0 && category === 'Ads' ? `ads.${domain}` : tracker,
        category,
      });
    }
  });

  const total = items.length;
  const bandwidthSavedBytes = total * AVG_REQUEST_BYTES;
  const timeSavedMs = total * AVG_REQUEST_MS;

  return {
    host,
    isInternal,
    isSecure: secure,
    httpsUpgraded,
    items,
    counts,
    total,
    bandwidthSavedBytes,
    timeSavedMs,
    protections: SHIELD_PREF_META.filter((meta) => meta.key !== 'httpsUpgrade').map((meta) => ({
      key: meta.key,
      label: meta.label,
      detail: meta.detail,
      enabled: prefs[meta.key],
      blocked:
        meta.key === 'blockAds'
          ? counts.Ads
          : meta.key === 'blockTrackers'
            ? counts.Trackers
            : meta.key === 'blockFingerprinting'
              ? counts.Fingerprinting
              : meta.key === 'blockCookieNotices'
                ? counts['Cookie notices']
                : meta.key === 'blockPhishing'
                  ? counts.Phishing
                  : 0,
    })),
    active: prefs.blockAds || prefs.blockTrackers || prefs.blockFingerprinting || prefs.blockScripts,
  };
}

export function groupBlockedItems(items: BlockedItem[]): { category: BlockCategory; hosts: string[] }[] {
  return CATEGORY_ORDER.map((category) => ({
    category,
    hosts: items.filter((item) => item.category === category).map((item) => item.host),
  })).filter((group) => group.hosts.length > 0);
}

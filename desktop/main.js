'use strict';

/**
 * Vela Browser — Electron main process.
 *
 * Deliberately dependency-free: shields, downloads, the yt-dlp media bridge and
 * proxy routing all live here, while the renderer stays an ordinary React app.
 */

const {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  ipcMain,
  net,
  protocol,
  session,
  shell,
  webContents,
} = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const APP_ID = 'com.vela.browser';
const PRIVATE_PARTITION = 'vela-private';
const SMOKE_TEST = process.argv.includes('--smoke');
const isDev = !app.isPackaged;

if (SMOKE_TEST) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
}

let mainWindow = null;

/* -------------------------------------------------------------------------- */
/*  Shields                                                                   */
/* -------------------------------------------------------------------------- */

/** Third-party hosts blocked before they load (curated, not a full EasyList). */
const TRACKER_DOMAINS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'googletagservices.com',
  'googletagmanager.com',
  'google-analytics.com',
  'analytics.google.com',
  'region1.google-analytics.com',
  'facebook.net',
  'connect.facebook.net',
  'facebook.com/tr',
  'scorecardresearch.com',
  'quantserve.com',
  'criteo.com',
  'criteo.net',
  'taboola.com',
  'outbrain.com',
  'adnxs.com',
  'adsrvr.org',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'casalemedia.com',
  'serving-sys.com',
  'smartadserver.com',
  'moatads.com',
  'amazon-adsystem.com',
  'media.net',
  'bidswitch.net',
  'yieldmo.com',
  '3lift.com',
  'indexww.com',
  'mathtag.com',
  'bluekai.com',
  'krxd.net',
  'demdex.net',
  'everesttech.net',
  'omtrdc.net',
  'adobedtm.com',
  'chartbeat.com',
  'newrelic.com',
  'hotjar.com',
  'mixpanel.com',
  'segment.io',
  'segment.com',
  'fullstory.com',
  'mouseflow.com',
  'clarity.ms',
  'bat.bing.com',
  'optimizely.com',
  'vwo.com',
  'crazyegg.com',
  'heapanalytics.com',
  'amplitude.com',
  'branch.io',
  'appsflyer.com',
  'adjust.com',
  'kochava.com',
  'bugsnag.com',
  'rollbar.com',
  'sentry-cdn.com',
  'pinterest.com/ct',
  'sc-static.net',
  'snapchat.com/p',
  'tiktok.com/i18n/pixel',
  'ads-twitter.com',
  'static.ads-twitter.com',
  'analytics.tiktok.com',
  'tr.snapchat.com',
  'px.ads.linkedin.com',
  'ads.linkedin.com',
  'rubiconproject.net',
];

const shieldState = {
  enabled: true,
  httpsUpgrade: true,
  youtubeAds: true,
  disabledHosts: new Set(),
};

/** webContentsId -> { blocked: number, hosts: Set<string> } */
const shieldCounts = new Map();

function safeHostname(value) {
  try {
    return new URL(value).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function hostMatches(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

function isTrackerHost(host) {
  return TRACKER_DOMAINS.some((domain) => hostMatches(host, domain));
}

function isSiteDisabled(initiator) {
  if (shieldState.disabledHosts.size === 0) return false;
  const host = safeHostname(initiator);
  if (!host) return false;
  for (const disabled of shieldState.disabledHosts) {
    if (hostMatches(host, disabled)) return true;
  }
  return false;
}

function countBlock(webContentsId, host) {
  if (!webContentsId) return;
  let entry = shieldCounts.get(webContentsId);
  if (!entry) {
    entry = { blocked: 0, hosts: new Set() };
    shieldCounts.set(webContentsId, entry);
  }
  entry.blocked += 1;
  if (host && entry.hosts.size < 80) entry.hosts.add(host);
}

/**
 * YouTube's ads are mostly first-party, so a host list alone cannot stop them.
 * These are the paths the player uses to request and report ad breaks; the
 * cosmetic layer below skips the rest.
 */
function isYoutubeAdUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();
    if (
      host !== 'youtube.com' &&
      !host.endsWith('.youtube.com') &&
      host !== 'youtube-nocookie.com' &&
      !host.endsWith('.youtube-nocookie.com')
    ) {
      return false;
    }
    const pathname = url.pathname.toLowerCase();
    return (
      pathname.startsWith('/api/stats/ads') ||
      pathname.startsWith('/api/stats/atr') ||
      pathname.startsWith('/pagead/') ||
      pathname.startsWith('/ptracking') ||
      pathname.startsWith('/get_midroll_info')
    );
  } catch {
    return false;
  }
}

function attachShields(ses, label) {
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    try {
      if (!shieldState.enabled) return callback({});
      if (details.resourceType === 'mainFrame') return callback({});
      if (isSiteDisabled(details.initiator || details.referrer || '')) return callback({});

      if (shieldState.youtubeAds && isYoutubeAdUrl(details.url)) {
        countBlock(details.webContentsId, 'youtube.com (ads)');
        return callback({ cancel: true });
      }

      const host = safeHostname(details.url);
      if (host && isTrackerHost(host)) {
        countBlock(details.webContentsId, host);
        return callback({ cancel: true });
      }
    } catch {
      /* never break web requests because of a shield bug */
    }
    return callback({});
  });
  // eslint-disable-next-line no-console
  console.log(`[shields] attached to ${label}`);
}

/* -------------------------------------------------------------------------- */
/*  YouTube ad skipping (cosmetic layer)                                      */
/* -------------------------------------------------------------------------- */

const YOUTUBE_AD_SELECTORS = [
  '#player-ads',
  '#masthead-ad',
  'ytd-ad-slot-renderer',
  'ytd-display-ad-renderer',
  'ytd-promoted-sparkles-web-renderer',
  'ytd-promoted-video-renderer',
  'ytd-compact-promoted-video-renderer',
  'ytd-banner-promo-renderer',
  'ytd-statement-banner-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-video-masthead-ad-v3-renderer',
  'ytd-player-legacy-desktop-watch-ads-renderer',
  'ytmusic-mealbar-promo-renderer',
  'ytmusic-statement-banner-renderer',
  '.ytp-ad-overlay-slot',
  '.ytp-ad-overlay-container',
  '.ytp-ad-image-overlay',
  '.ytp-ad-text-overlay',
  '.ytp-ad-progress-list',
];

const YOUTUBE_AD_CSS = `${YOUTUBE_AD_SELECTORS.join(',')}{display:none!important}`;

/** webContentsId -> key returned by insertCSS */
const youtubeAdCssKeys = new Map();

function isYoutubePage(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
    return (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com')
    );
  } catch {
    return false;
  }
}

function youtubeAdScript() {
  return `(() => {
  const selectors = ${JSON.stringify(YOUTUBE_AD_SELECTORS)};
  const styleId = 'vela-youtube-ad-style';
  const existing = window.__velaYoutubeAds;
  if (existing && typeof existing.start === 'function') { existing.start(); return; }

  const hideAds = () => {
    for (const selector of selectors) {
      let nodes = [];
      try { nodes = document.querySelectorAll(selector); } catch (error) { nodes = []; }
      for (const node of nodes) {
        if (node && node.style) node.style.setProperty('display', 'none', 'important');
      }
    }
  };

  const skipAds = () => {
    const player = document.querySelector('#movie_player');
    if (!player || !player.classList.contains('ad-showing')) return;
    for (const selector of ['.ytp-ad-skip-button', '.ytp-ad-skip-button-modern', '.ytp-skip-ad-button', 'button.ytp-ad-skip-button-container']) {
      const button = document.querySelector(selector);
      if (button && typeof button.click === 'function') {
        try { button.click(); } catch (error) { /* button not ready */ }
      }
    }
    const video = player.querySelector('video');
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      try { video.currentTime = video.duration; } catch (error) { /* seek refused */ }
    }
  };

  const api = { timer: null, observer: null };
  const stop = () => {
    if (api.timer) clearInterval(api.timer);
    if (api.observer) api.observer.disconnect();
    api.timer = null;
    api.observer = null;
    const style = document.getElementById(styleId);
    if (style) style.remove();
    for (const selector of selectors) {
      let nodes = [];
      try { nodes = document.querySelectorAll(selector); } catch (error) { nodes = []; }
      for (const node of nodes) {
        if (node && node.style && node.style.getPropertyPriority('display') === 'important') {
          node.style.removeProperty('display');
        }
      }
    }
  };
  const tick = () => { hideAds(); skipAds(); };
  const start = () => {
    stop();
    tick();
    api.timer = setInterval(tick, 800);
    api.observer = new MutationObserver(tick);
    api.observer.observe(document.documentElement, { childList: true, subtree: true });
  };

  api.start = start;
  api.stop = stop;
  window.__velaYoutubeAds = api;
  window.__velaYoutubeAdsStop = stop;
  start();
})();`;
}

async function applyYoutubeAds(contents) {
  if (!contents || (typeof contents.isDestroyed === 'function' && contents.isDestroyed())) return;
  let pageUrl = '';
  try {
    pageUrl = contents.getURL();
  } catch {
    pageUrl = '';
  }
  const enabled =
    shieldState.enabled && shieldState.youtubeAds && isYoutubePage(pageUrl) && !isSiteDisabled(pageUrl);

  if (!enabled) {
    const key = youtubeAdCssKeys.get(contents.id);
    if (key) {
      youtubeAdCssKeys.delete(contents.id);
      try {
        contents.removeInsertedCSS(key);
      } catch {
        /* tab already navigated away */
      }
    }
    try {
      await contents.executeJavaScript('window.__velaYoutubeAdsStop && window.__velaYoutubeAdsStop();', true);
    } catch {
      /* no page yet */
    }
    return;
  }

  if (!youtubeAdCssKeys.has(contents.id)) {
    try {
      const key = await contents.insertCSS(YOUTUBE_AD_CSS);
      youtubeAdCssKeys.set(contents.id, key);
    } catch {
      /* page not ready; the script still hides slots */
    }
  }
  try {
    await contents.executeJavaScript(youtubeAdScript(), true);
  } catch {
    /* page not ready */
  }
}

function refreshYoutubeAds() {
  for (const contents of webContents.getAllWebContents()) {
    if (contents.getType() === 'webview') void applyYoutubeAds(contents);
  }
}

/* -------------------------------------------------------------------------- */
/*  Downloads (Chromium-managed)                                              */
/* -------------------------------------------------------------------------- */

const DOWNLOAD_DIR = path.join(app.getPath('downloads'), 'Vela Browser');

/** id -> { item, record } */
const downloads = new Map();
const downloadHistory = [];

function broadcast(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function uniquePath(dir, fileName) {
  fs.mkdirSync(dir, { recursive: true });
  const clean = fileName.replace(/[\\/:*?"<>|]/g, '_').slice(0, 160) || 'download';
  const ext = path.extname(clean);
  const base = path.basename(clean, ext);
  let candidate = path.join(dir, clean);
  let index = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${index})${ext}`);
    index += 1;
  }
  return candidate;
}

function publicDownload(record) {
  return {
    id: record.id,
    kind: record.kind,
    fileName: record.fileName,
    url: record.url,
    state: record.state,
    received: record.received,
    total: record.total,
    savePath: record.savePath,
    startedAt: record.startedAt,
  };
}

function attachDownloads(ses, label) {
  ses.on('will-download', (_event, item) => {
    const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const fileName = item.getFilename();
    const savePath = uniquePath(DOWNLOAD_DIR, fileName);
    item.setSavePath(savePath);

    const record = {
      id,
      kind: 'file',
      fileName,
      url: item.getURL(),
      state: 'progressing',
      received: 0,
      total: item.getTotalBytes(),
      savePath,
      startedAt: Date.now(),
    };
    downloads.set(id, { item, record });
    downloadHistory.unshift(publicDownload(record));
    broadcast('downloads:update', publicDownload(record));

    const emit = () => {
      record.received = item.getReceivedBytes();
      record.total = item.getTotalBytes();
      const index = downloadHistory.findIndex((entry) => entry.id === id);
      if (index >= 0) downloadHistory[index] = publicDownload(record);
      broadcast('downloads:update', publicDownload(record));
    };

    item.on('updated', (_e, state) => {
      record.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      emit();
    });
    item.once('done', (_e, state) => {
      record.state = state;
      emit();
    });
    // eslint-disable-next-line no-console
    console.log(`[downloads ${label}] ${fileName} -> ${savePath}`);
  });
}

function downloadAction(id, action) {
  const entry = downloads.get(id);
  if (!entry) {
    const record = downloadHistory.find((item) => item.id === id);
    if (!record) return false;
    if (action === 'open') {
      shell.openPath(record.savePath);
      return true;
    }
    if (action === 'reveal') {
      shell.showItemInFolder(record.savePath);
      return true;
    }
    return false;
  }
  const { item, record } = entry;
  switch (action) {
    case 'pause':
      if (item.canResume()) item.pause();
      return true;
    case 'resume':
      if (item.canResume()) item.resume();
      return true;
    case 'cancel':
      item.cancel();
      return true;
    case 'open':
      shell.openPath(record.savePath);
      return true;
    case 'reveal':
      shell.showItemInFolder(record.savePath);
      return true;
    default:
      return false;
  }
}

/* -------------------------------------------------------------------------- */
/*  yt-dlp media bridge (YouTube / Vimeo / generic)                           */
/* -------------------------------------------------------------------------- */

const MEDIA_DIR = path.join(app.getPath('userData'), 'bin');
const MEDIA_ENGINE = path.join(MEDIA_DIR, 'media-engine.exe');
const mediaEngineCache = { path: '', source: '', checkedAt: 0 };

/**
 * The media engine ships twice: as `yt-dlp.exe` (fast path) and as
 * `media-engine.bin` (a renamed copy). Windows Defender sometimes quarantines a
 * raw yt-dlp.exe inside portable bundles, so we can always copy the .bin into
 * the app's user-data folder and run it from there. If both are gone, the UI
 * offers a one-click repair that downloads the official binary.
 */
function bundledEngineCandidates() {
  const resources = process.resourcesPath || '';
  const here = __dirname;
  return [
    { path: path.join(resources, 'yt-dlp.exe'), source: 'bundled' },
    { path: path.join(here, 'bin', 'yt-dlp.exe'), source: 'bundled-dev' },
    { path: path.join(here, '..', 'desktop', 'bin', 'yt-dlp.exe'), source: 'bundled-dev' },
    { path: MEDIA_ENGINE, source: 'managed' },
  ];
}

function bundledPayloadCandidates() {
  const resources = process.resourcesPath || '';
  const here = __dirname;
  return [
    path.join(resources, 'media-engine.bin'),
    path.join(here, 'bin', 'media-engine.bin'),
    path.join(here, '..', 'desktop', 'bin', 'media-engine.bin'),
  ];
}

function validateMediaEngine(binary) {
  if (!binary || !fs.existsSync(binary)) return false;
  try {
    const result = spawnSync(binary, ['--version'], {
      windowsHide: true,
      timeout: 8_000,
      encoding: 'utf8',
    });
    const version = String(result.stdout || '').trim();
    return result.status === 0 && /^\d{4}\.\d{2}\.\d{2}/.test(version);
  } catch {
    return false;
  }
}

function extractBundledEngine() {
  const payload = bundledPayloadCandidates().find((candidate) => fs.existsSync(candidate));
  if (!payload) return false;
  try {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    const temp = path.join(MEDIA_DIR, 'media-engine.staging.exe');
    fs.copyFileSync(payload, temp);
    if (!validateMediaEngine(temp)) {
      try {
        fs.unlinkSync(temp);
      } catch {
        /* ignore */
      }
      return false;
    }
    try {
      fs.rmSync(MEDIA_ENGINE, { force: true });
    } catch {
      /* ignore */
    }
    fs.renameSync(temp, MEDIA_ENGINE);
    return true;
  } catch {
    return false;
  }
}

function mediaEnginePath(force = false) {
  const now = Date.now();
  if (!force && mediaEngineCache.path && now - mediaEngineCache.checkedAt < 60_000) {
    return mediaEngineCache.path;
  }
  const forceBundledCopy = process.env.VELA_FORCE_MEDIA_FALLBACK === '1';
  if (!forceBundledCopy) {
    for (const candidate of bundledEngineCandidates()) {
      if (validateMediaEngine(candidate.path)) {
        mediaEngineCache.path = candidate.path;
        mediaEngineCache.source = candidate.source;
        mediaEngineCache.checkedAt = now;
        return candidate.path;
      }
    }
  }
  if (extractBundledEngine() && validateMediaEngine(MEDIA_ENGINE)) {
    mediaEngineCache.path = MEDIA_ENGINE;
    mediaEngineCache.source = 'bundled-copy';
    mediaEngineCache.checkedAt = now;
    return MEDIA_ENGINE;
  }
  mediaEngineCache.path = '';
  mediaEngineCache.source = '';
  mediaEngineCache.checkedAt = now;
  return '';
}

function mediaEngineStatus() {
  const engine = mediaEnginePath();
  return {
    ytDlp: Boolean(engine),
    ffmpeg: ffmpegAvailable(),
    downloadDir: DOWNLOAD_DIR,
    enginePath: engine,
    source: mediaEngineCache.source,
  };
}

async function repairMediaEngine(event) {
  const send = (stage, percent, message) => {
    try {
      event.sender.send('media:repair-progress', { stage, percent, message });
    } catch {
      /* window closed */
    }
  };

  send('checking', 6, 'Checking the bundled media engine…');
  const direct = bundledEngineCandidates().find((candidate) => validateMediaEngine(candidate.path));
  if (direct) {
    mediaEngineCache.path = direct.path;
    mediaEngineCache.source = direct.source;
    mediaEngineCache.checkedAt = Date.now();
    send('ready', 100, 'Media engine is ready.');
    return { ok: true, path: direct.path, source: direct.source };
  }

  send('extracting', 18, 'Extracting the bundled media engine…');
  if (extractBundledEngine() && validateMediaEngine(MEDIA_ENGINE)) {
    mediaEngineCache.path = MEDIA_ENGINE;
    mediaEngineCache.source = 'bundled-copy';
    mediaEngineCache.checkedAt = Date.now();
    send('ready', 100, 'Media engine is ready.');
    return { ok: true, path: MEDIA_ENGINE, source: 'bundled-copy' };
  }

  send('downloading', 30, 'Downloading the media engine…');
  const downloadUrl = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
  let lastError = 'The media engine could not be installed.';
  try {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    const temp = path.join(MEDIA_DIR, 'media-engine.download.exe');
    const response = await net.fetch(downloadUrl, { redirect: 'follow' });
    if (!response.ok || !response.body) throw new Error(`Download failed (HTTP ${response.status}).`);
    const total = Number(response.headers.get('content-length') || 0);
    const reader = response.body.getReader();
    const fd = fs.openSync(temp, 'w');
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        fs.writeSync(fd, Buffer.from(value));
        received += value.length;
        if (total > 0) {
          const percent = 30 + Math.round((received / total) * 55);
          send('downloading', Math.min(85, percent), `Downloading the media engine… ${Math.round((received / total) * 100)}%`);
        }
      }
    }
    fs.closeSync(fd);
    if (received < 5_000_000) throw new Error('The downloaded engine looks incomplete.');
    send('verifying', 90, 'Verifying the media engine…');
    if (!validateMediaEngine(temp)) throw new Error('The downloaded engine did not start correctly.');
    try {
      fs.rmSync(MEDIA_ENGINE, { force: true });
    } catch {
      /* ignore */
    }
    fs.renameSync(temp, MEDIA_ENGINE);
    mediaEngineCache.path = MEDIA_ENGINE;
    mediaEngineCache.source = 'download';
    mediaEngineCache.checkedAt = Date.now();
    send('ready', 100, 'Media engine installed.');
    return { ok: true, path: MEDIA_ENGINE, source: 'download' };
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    send('failed', 100, lastError);
    return { ok: false, error: lastError };
  }
}

let ffmpegChecked = null;
function ffmpegAvailable() {
  if (ffmpegChecked !== null) return ffmpegChecked;
  try {
    const result = spawnSync('ffmpeg', ['-version'], { windowsHide: true, timeout: 5000 });
    ffmpegChecked = result.status === 0;
  } catch {
    ffmpegChecked = false;
  }
  return ffmpegChecked;
}

const mediaJobs = new Map();

/**
 * yt-dlp can read cookies from the browser the person is already signed in to.
 * This is the reliable way through YouTube's "confirm you're not a bot" wall.
 */
const MEDIA_COOKIE_SOURCES = new Set([
  'chrome',
  'edge',
  'firefox',
  'brave',
  'chromium',
  'opera',
  'vivaldi',
  'safari',
]);

function cookieSourceArgs(value) {
  const source = String(value || '').trim().toLowerCase();
  if (!MEDIA_COOKIE_SOURCES.has(source)) return [];
  return ['--cookies-from-browser', source];
}

const TEMP_COOKIE_FILES = new Set();

function cleanupTempCookieFile(file) {
  if (!file) return;
  TEMP_COOKIE_FILES.delete(file);
  try {
    fs.unlinkSync(file);
  } catch {
    /* already removed */
  }
}

function netscapeCookieLine(cookie) {
  const domain = String(cookie.domain || '').trim();
  if (!domain) return '';
  const name = String(cookie.name || '').replace(/[\t\r\n]/g, '');
  if (!name) return '';
  const value = String(cookie.value || '').replace(/[\t\r\n]/g, '');
  const includeSubdomains = domain.startsWith('.') ? 'TRUE' : 'FALSE';
  const secure = cookie.secure ? 'TRUE' : 'FALSE';
  const expires =
    Number.isFinite(cookie.expirationDate) && cookie.expirationDate > 0
      ? Math.floor(cookie.expirationDate)
      : 0;
  const domainField = `${cookie.httpOnly ? '#HttpOnly_' : ''}${domain}`;
  return [domainField, includeSubdomains, cookie.path || '/', secure, expires, name, value].join('\t');
}

/**
 * “Vela Browser” means the session of this very app: the cookies of every tab
 * are exported to a short-lived Netscape file, handed to yt-dlp, then removed.
 * That is why signing in inside Vela is enough — no second browser required.
 */
function cookieDomain(host) {
  const parts = String(host || '').toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

/** Keep the export small: only cookies that can apply to this target site. */
function cookieRelevantToTarget(cookie, targetUrl) {
  let host = '';
  if (!targetUrl) return true;
  try {
    host = new URL(targetUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return false;
  }
  if (!host) return false;
  const domain = String(cookie.domain || '').replace(/^\./, '').toLowerCase();
  if (!domain) return false;
  if (host === domain || host.endsWith(`.${domain}`)) return true;

  const base = cookieDomain(host);
  if (base && (domain === base || domain.endsWith(`.${base}`))) return true;

  // YouTube sign-in and its CDN live beside youtube.com on google.com.
  if (base === 'youtube.com' || host === 'youtu.be') {
    return (
      domain === 'google.com' ||
      domain.endsWith('.google.com') ||
      domain === 'youtube.com' ||
      domain.endsWith('.youtube.com') ||
      domain === 'googlevideo.com' ||
      domain.endsWith('.googlevideo.com')
    );
  }
  return false;
}

async function prepareMediaCookies(value, targetUrl) {
  const source = String(value || '').trim().toLowerCase();
  if (source !== 'vela') {
    return { args: cookieSourceArgs(source), cleanup: null, usedVela: false };
  }

  let cookies = [];
  try {
    cookies = await session.defaultSession.cookies.get({});
  } catch (error) {
    return {
      args: [],
      cleanup: null,
      usedVela: true,
      error: `Could not read Vela’s cookies: ${error.message}`,
    };
  }

  const lines = cookies
    .filter((cookie) => cookieRelevantToTarget(cookie, targetUrl))
    .map(netscapeCookieLine)
    .filter(Boolean)
    .slice(0, 4_000);
  if (lines.length === 0) {
    return { args: [], cleanup: null, usedVela: true, empty: true };
  }

  const file = path.join(
    app.getPath('temp'),
    `vela-cookies-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.txt`
  );
  try {
    fs.writeFileSync(file, `# Netscape HTTP Cookie File\n${lines.join('\n')}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch (error) {
    return {
      args: [],
      cleanup: null,
      usedVela: true,
      error: `Could not prepare Vela’s cookies: ${error.message}`,
    };
  }
  TEMP_COOKIE_FILES.add(file);
  return {
    args: ['--cookies', file],
    cleanup: () => cleanupTempCookieFile(file),
    usedVela: true,
  };
}

app.on('will-quit', () => {
  for (const file of Array.from(TEMP_COOKIE_FILES)) cleanupTempCookieFile(file);
});

/**
 * Turn yt-dlp's output into something a person can act on, while keeping the
 * raw tail for the "Error details" section.
 */
function describeMediaFailure(rawOutput, code) {
  const text = String(rawOutput || '');
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const details = lines.slice(-16).join('\n').slice(0, 8_000);
  const lower = text.toLowerCase();
  let message;

  if (/sign in to confirm|not a bot|confirm you.{0,4}re not a bot|cookies-from-browser/.test(lower)) {
    message =
      'The site asked for a sign-in check. Sign in to it in a Vela tab, then choose “Vela Browser” under “Use cookies from” and try again.';
  } else if (/ffmpeg (is )?not (installed|found)|ffmpeg.*not found|postprocessing: ffmpeg/.test(lower)) {
    message =
      'This quality needs ffmpeg to merge audio and video. Choose a single-file quality instead.';
  } else if (/requested format is not available|no video formats found/.test(lower)) {
    message = 'That quality is not available for this video. Try another quality.';
  } else if (/unsupported url|no suitable extractor|is not a valid url/.test(lower)) {
    message = 'The media engine does not support this page. Paste the direct video page URL.';
  } else if (/private video|video unavailable|removed by the uploader|not available in your country/.test(lower)) {
    message = 'This video cannot be downloaded (private, removed or region-locked).';
  } else if (/http error 403|forbidden/.test(lower)) {
    message =
      'The site refused the download (HTTP 403). Sign in to it in a Vela tab and choose “Vela Browser” under “Use cookies from”, then try again.';
  } else if (/unable to extract|player response|nsig|signature|javascript runtime/.test(lower)) {
    message =
      'The site changed its player. Press Install media engine in Media to update yt-dlp, then retry.';
  } else {
    const lastLine = lines[lines.length - 1];
    message = lastLine
      ? lastLine.length > 260
        ? `${lastLine.slice(0, 257)}…`
        : lastLine
      : `yt-dlp exited with code ${code}.`;
  }

  return { message, details: details || message };
}

function mediaSelectorAttempts(selector, hasFfmpeg) {
  const attempts = [
    selector,
    'b[ext=mp4]/b',
    'b[acodec!=none][vcodec!=none]/b',
    hasFfmpeg ? 'bv*+ba/b' : 'worst[ext=mp4]/worst',
    'worst',
  ];
  return [...new Set(attempts.map((value) => String(value || '').trim()).filter(Boolean))];
}

function shouldRetryMedia(rawOutput, attemptIndex, attempts) {
  if (attemptIndex >= attempts.length - 1) return false;
  const lower = String(rawOutput || '').toLowerCase();
  if (
    /sign in|not a bot|confirm you.{0,4}re not a bot|private video|video unavailable|removed by|not available in your country|unsupported url|no suitable extractor/.test(
      lower
    )
  ) {
    return false;
  }
  return /requested format|no video formats|ffmpeg|merge|postprocessing|unable to download video data/.test(
    lower
  );
}

function buildMediaOptions(info, hasFfmpeg) {
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const progressiveHeights = Array.from(
    new Set(
      formats
        .filter(
          (format) =>
            format.vcodec &&
            format.vcodec !== 'none' &&
            format.acodec &&
            format.acodec !== 'none' &&
            Number.isFinite(format.height)
        )
        .map((format) => format.height)
    )
  ).sort((a, b) => b - a);

  const options = [
    {
      id: 'best',
      label: 'Best single file (MP4)',
      selector: 'b[ext=mp4]/b',
      kind: 'video',
      note: 'No re-encode, plays everywhere',
    },
  ];

  for (const height of progressiveHeights.slice(0, 4)) {
    if (height < 360) continue;
    options.push({
      id: `p${height}`,
      label: `${height}p · single file`,
      selector: `b[height<=${height}][ext=mp4]/b[height<=${height}]/b`,
      kind: 'video',
      note: 'No re-encode',
    });
  }

  if (hasFfmpeg) {
    const maxHeight = Math.max(0, ...formats.map((format) => format.height || 0));
    for (const height of [2160, 1440, 1080, 720]) {
      if (height > maxHeight || progressiveHeights.includes(height)) continue;
      options.push({
        id: `m${height}`,
        label: `${height}p · merge best streams`,
        selector: `bv*[height<=${height}]+ba/b[height<=${height}]`,
        kind: 'video',
        note: 'Uses your installed ffmpeg',
      });
    }
  }

  options.push({
    id: 'audio-m4a',
    label: 'Audio only · M4A',
    selector: 'ba[ext=m4a]/ba/b',
    kind: 'audio',
    note: 'Original audio stream, no re-encode',
  });

  return options;
}

async function probeMedia(rawUrl, cookiesFromBrowser) {
  const prepared = await prepareMediaCookies(cookiesFromBrowser, rawUrl);
  if (prepared.error) {
    return {
      ok: false,
      error: prepared.error,
      options: [],
      ffmpeg: ffmpegAvailable(),
    };
  }

  return new Promise((resolve) => {
    const finish = (payload) => {
      if (prepared.cleanup) prepared.cleanup();
      resolve(payload);
    };
    const binary = mediaEnginePath();
    if (!binary) {
      finish({
        ok: false,
        error:
          'The media engine is not installed yet. Open Media and press Install media engine.',
        options: [],
        ffmpeg: ffmpegAvailable(),
      });
      return;
    }

    const args = [
      '-J',
      '--no-warnings',
      '--no-playlist',
      '--no-cache-dir',
      ...prepared.args,
      rawUrl,
    ];
    const child = spawn(binary, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        finish({ ok: false, error: 'yt-dlp timed out after 90 seconds.', options: [] });
      }
    }, 90_000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finish({ ok: false, error: `Could not start yt-dlp: ${error.message}`, options: [] });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const failure = describeMediaFailure(stderr || stdout, code);
        finish({
          ok: false,
          error: failure.message,
          details: failure.details,
          options: [],
          ffmpeg: ffmpegAvailable(),
        });
        return;
      }
      try {
        const info = JSON.parse(stdout);
        const hasFfmpeg = ffmpegAvailable();
        finish({
          ok: true,
          title: info.title || 'Untitled media',
          uploader: info.uploader || info.channel || info.creator || '',
          duration: info.duration || 0,
          thumbnail: info.thumbnail || '',
          webpageUrl: info.webpage_url || rawUrl,
          extractor: info.extractor_key || info.extractor || '',
          options: buildMediaOptions(info, hasFfmpeg),
          ffmpeg: hasFfmpeg,
        });
      } catch (error) {
        finish({ ok: false, error: `Could not read yt-dlp output: ${error.message}`, options: [] });
      }
    });
  });
}

function startMediaDownload(payload, preparedCookies) {
  const prepared = preparedCookies || { args: [], cleanup: null };
  const binary = mediaEnginePath();
  if (!binary) {
    return { ok: false, error: 'The media engine is not installed yet. Open Media and press Install media engine.' };
  }
  const url = String(payload.url || '');
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Only http(s) URLs can be downloaded.' };

  try {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
  } catch (error) {
    return { ok: false, error: `Could not open the downloads folder: ${error.message}` };
  }

  const id = `yt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const selector = payload.selector || 'b[ext=mp4]/b';
  const title = payload.title || 'Media';
  const outputTemplate = path.join(DOWNLOAD_DIR, '%(title).120B [%(id)s].%(ext)s');
  const cookieArgs = prepared.args;
  const attempts = mediaSelectorAttempts(selector, ffmpegAvailable());

  const job = {
    id,
    title,
    sourceUrl: url,
    percent: 0,
    status: 'downloading',
    filePath: null,
    error: null,
    details: null,
    note: null,
    attempt: 1,
    kind: 'media',
  };
  const entry = {
    child: null,
    job,
    lastEmit: 0,
    attempts,
    cookieArgs,
    cookieCleanup: prepared.cleanup,
    stderrText: '',
    stderrLines: [],
    stdoutBuffer: '',
    stdoutTail: [],
    retryTimer: null,
  };
  mediaJobs.set(id, entry);
  broadcast('media:progress', { ...job });

  const emit = (force = false) => {
    const now = Date.now();
    if (!force && now - entry.lastEmit < 120) return;
    entry.lastEmit = now;
    broadcast('media:progress', { ...job });
  };

  const handleLine = (line) => {
    const percentMatch = line.match(/\[download\]\s+([\d.]+)%/);
    if (percentMatch) {
      job.percent = Math.min(100, Number(percentMatch[1]));
      emit();
      return;
    }
    if (line.trim()) {
      entry.stdoutTail.push(line.trim());
      if (entry.stdoutTail.length > 40) entry.stdoutTail.shift();
    }
    const destinationMatch = line.match(/\[download\]\s+Destination:\s*(.+)$/);
    if (destinationMatch) {
      job.filePath = destinationMatch[1].trim();
    }
    const alreadyMatch = line.match(/\[download\]\s+(.+?) has already been downloaded/);
    if (alreadyMatch) {
      job.filePath = alreadyMatch[1].trim();
      job.percent = 100;
    }
  };

  const releaseCookies = () => {
    if (!entry.cookieCleanup) return;
    const cleanup = entry.cookieCleanup;
    entry.cookieCleanup = null;
    try {
      cleanup();
    } catch {
      /* temp file already gone */
    }
  };

  const finishFailure = (rawOutput, code) => {
    const failure = describeMediaFailure(rawOutput, code);
    job.status = 'failed';
    job.error = failure.message;
    job.details = failure.details;
    job.note = null;
    releaseCookies();
    emit(true);
    mediaJobs.delete(id);
  };

  const launch = (index) => {
    if (mediaJobs.get(id) !== entry || job.status === 'cancelled') return;
    entry.stderrText = '';
    entry.stderrLines = [];
    entry.stdoutBuffer = '';
    entry.stdoutTail = [];
    job.attempt = index + 1;
    if (index > 0) {
      job.status = 'downloading';
      job.percent = 0;
      job.filePath = null;
      job.error = null;
      job.details = null;
      job.note = `Retry ${index + 1} of ${attempts.length}…`;
    }

    const args = [
      '--no-playlist',
      '--newline',
      '--windows-filenames',
      '--no-mtime',
      '--no-cache-dir',
      '--no-color',
      '--socket-timeout',
      '20',
      '--retries',
      '3',
      '--fragment-retries',
      '3',
      ...cookieArgs,
      '-f',
      attempts[index],
      '-o',
      outputTemplate,
      url,
    ];

    const child = spawn(binary, args, { windowsHide: true });
    entry.child = child;
    broadcast('media:progress', { ...job });

    child.stdout.on('data', (chunk) => {
      entry.stdoutBuffer += chunk.toString();
      const lines = entry.stdoutBuffer.split(/\r?\n/);
      entry.stdoutBuffer = lines.pop() || '';
      lines.forEach(handleLine);
    });
    child.stderr.on('data', (chunk) => {
      entry.stderrText += chunk.toString();
      const lines = entry.stderrText.split(/\r?\n/);
      entry.stderrText = lines.pop() || '';
      lines.forEach((line) => {
        if (line.trim()) {
          entry.stderrLines.push(line.trim());
          if (entry.stderrLines.length > 40) entry.stderrLines.shift();
        }
        handleLine(line);
      });
    });
    child.on('error', (error) => {
      if (job.status === 'cancelled') return;
      job.status = 'failed';
      job.error = `Could not start yt-dlp: ${error.message}`;
      job.details = null;
      job.note = null;
      releaseCookies();
      emit(true);
      mediaJobs.delete(id);
    });
    child.on('close', (code) => {
      if (job.status === 'cancelled') {
        emit(true);
        mediaJobs.delete(id);
        return;
      }
      if (code === 0) {
        job.status = 'completed';
        job.percent = 100;
        job.note = null;
        job.details = null;
        if (!job.filePath) {
          // Find the newest finished file in the download folder as a fallback.
          try {
            const files = fs
              .readdirSync(DOWNLOAD_DIR)
              .filter((name) => !/\.(part|ytdl|temp)$/i.test(name))
              .map((name) => ({ name, mtime: fs.statSync(path.join(DOWNLOAD_DIR, name)).mtimeMs }))
              .sort((a, b) => b.mtime - a.mtime);
            if (files[0]) job.filePath = path.join(DOWNLOAD_DIR, files[0].name);
          } catch {
            /* ignore */
          }
        }
        releaseCookies();
        emit(true);
        mediaJobs.delete(id);
        return;
      }

      const raw = [...entry.stderrLines, entry.stderrText].join('\n').trim() || entry.stdoutTail.join('\n');
      if (shouldRetryMedia(raw, index, attempts)) {
        job.status = 'downloading';
        job.error = null;
        job.details = null;
        job.note = `Retrying with another quality (${index + 2} of ${attempts.length})…`;
        job.percent = 0;
        job.filePath = null;
        entry.child = null;
        emit(true);
        entry.retryTimer = setTimeout(() => {
          entry.retryTimer = null;
          launch(index + 1);
        }, 450);
        return;
      }
      finishFailure(raw, code);
    });
  };

  launch(0);
  return { ok: true, id };
}

/* -------------------------------------------------------------------------- */
/*  Proxy routing (real, user-supplied)                                       */
/* -------------------------------------------------------------------------- */

async function setProxy(payload) {
  const enabled = Boolean(payload && payload.enabled);
  const rules = String((payload && payload.rules) || '').trim();
  if (enabled && !rules) return { ok: false, error: 'Enter a proxy like socks5://127.0.0.1:1080' };
  const config = enabled ? { mode: 'fixed_servers', proxyRules: rules } : { mode: 'direct' };
  try {
    await session.defaultSession.setProxy(config);
    await session.fromPartition(PRIVATE_PARTITION).setProxy(config);
    return { ok: true, enabled, rules: enabled ? rules : '' };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/* -------------------------------------------------------------------------- */
/*  Window                                                                    */
/* -------------------------------------------------------------------------- */

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#0f1115',
    title: 'Vela Browser',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      spellcheck: true,
      safeDialogs: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!SMOKE_TEST) mainWindow.show();
  });

  if (SMOKE_TEST) {
    let guestAttached = false;
    let guestFinished = false;
    const smokeConsole = [];
    mainWindow.webContents.on('console-message', (_event, level, message) => {
      if (smokeConsole.length < 30) smokeConsole.push(`${level}: ${String(message).slice(0, 300)}`);
    });
    mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
      guestAttached = true;
      smokeConsole.push('guest:attached');
      guest.on('did-finish-load', () => {
        guestFinished = true;
        smokeConsole.push(`guest:finish:${guest.getURL()}`);
      });
      guest.on('did-fail-load', (_event2, code, description, url) => {
        smokeConsole.push(`guest:fail:${code}:${description}:${url}`);
      });
    });
    mainWindow.webContents.once('did-finish-load', () => {
      const smokeUrl = process.env.VELA_SMOKE_URL || '';
      if (smokeUrl) {
        setTimeout(() => broadcast('open-url', smokeUrl), 2500);
      }
      setTimeout(async () => {
        try {
          const result = await mainWindow.webContents.executeJavaScript(
            `(async () => {
              const view = document.querySelector('webview');
              let guestUrl = '';
              let guestTitle = '';
              if (view && typeof view.getURL === 'function') {
                try {
                  guestUrl = view.getURL() || '';
                  guestTitle = view.getTitle() || '';
                } catch (error) {
                  guestUrl = '';
                }
              }
              const info = await window.vela.info().catch(() => null);
              const mediaInfo = await window.vela.media.available().catch(() => null);
              return {
                mounted: (document.getElementById('root')?.children.length || 0) > 0,
                bridge: typeof window.vela === 'object' && typeof window.vela.media?.probe === 'function',
                webview: Boolean(view),
                guestUrl,
                guestTitle,
                infoVersion: info?.version || '',
                mediaReady: Boolean(mediaInfo?.ytDlp),
                mediaSource: mediaInfo?.source || '',
                tabCount: document.querySelectorAll('[role="tab"]').length,
                text: (document.body.innerText || '').slice(0, 200),
                title: document.title
              };
            })()`
          );
          const expectGuest = Boolean(smokeUrl);
          const guestOk =
            !expectGuest ||
            Boolean(result && result.webview && result.guestUrl && result.guestTitle);
          const brandOk = Boolean(
            result && (/Vela Browser/.test(result.text) || /Vela Browser/.test(result.title))
          );
          const mediaOk =
            process.env.VELA_REQUIRE_MEDIA !== '1' || Boolean(result && result.mediaReady);
          const ok = Boolean(
            result &&
              result.mounted &&
              result.bridge &&
              result.infoVersion &&
              brandOk &&
              guestOk &&
              mediaOk
          );
          const payload = {
            ok,
            mounted: Boolean(result?.mounted),
            bridge: Boolean(result?.bridge),
            webview: Boolean(result?.webview),
            guestAttached,
            guestFinished,
            guestUrl: result?.guestUrl || '',
            guestTitle: result?.guestTitle || '',
            tabCount: result?.tabCount || 0,
            infoVersion: result?.infoVersion || '',
            console: smokeConsole.slice(-15),
            ytDlp: Boolean(mediaEnginePath(true)),
            mediaReady: Boolean(result?.mediaReady),
            mediaSource: result?.mediaSource || '',
            packaged: app.isPackaged,
            title: result?.title || '',
            appPath: __dirname,
            platform: process.platform,
            at: new Date().toISOString(),
          };
          // eslint-disable-next-line no-console
          console.log(`[smoke] ${JSON.stringify(payload)}`);
          if (process.env.VELA_SMOKE_FILE) {
            try {
              fs.writeFileSync(process.env.VELA_SMOKE_FILE, JSON.stringify(payload, null, 2));
            } catch (error) {
              // eslint-disable-next-line no-console
              console.error('[smoke] could not write result file', error);
            }
          }
          app.exit(ok ? 0 : 1);
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error('[smoke] renderer evaluation failed', error);
          app.exit(1);
        }
      }, smokeUrl ? 9000 : 1500);
    });
    setTimeout(() => {
      // eslint-disable-next-line no-console
      console.error('[smoke] timed out before the renderer mounted');
      app.exit(1);
    }, 45_000);
  }

  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    // Only allow our two known partitions (persistent default + private).
    if (params.partition && params.partition !== PRIVATE_PARTITION) {
      params.partition = PRIVATE_PARTITION;
    }
  });

  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    const refresh = () => {
      void applyYoutubeAds(guest);
    };
    guest.on('did-finish-load', refresh);
    guest.on('did-navigate', () => {
      // A full navigation drops CSS inserted into the previous document.
      youtubeAdCssKeys.delete(guest.id);
      refresh();
    });
    guest.on('did-navigate-in-page', refresh);
    guest.on('destroyed', () => {
      youtubeAdCssKeys.delete(guest.id);
    });
  });

  // Keep the shell itself on the local renderer; anything else opens externally.
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  if (isDev && process.env.VELA_DEV_URL) {
    mainWindow.loadURL(process.env.VELA_DEV_URL);
  } else {
    // A privileged app:// origin keeps ES modules, CSP and the preload bridge
    // working exactly like a normal site (file:// trips Chromium's CORS rules).
    mainWindow.loadURL('app://vela/desktop.html');
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.enableSandbox();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

function registerAppProtocol() {
  const root = path.join(__dirname, 'app');
  protocol.handle('app', async (request) => {
    try {
      const parsed = new URL(request.url);
      let relative = decodeURIComponent(parsed.pathname);
      if (!relative || relative === '/') relative = '/desktop.html';
      const resolved = path.normalize(path.join(root, relative));
      if (!resolved.startsWith(root + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      const data = await fs.promises.readFile(resolved);
      return new Response(data, {
        headers: { 'content-type': MIME_TYPES[path.extname(resolved).toLowerCase()] || 'application/octet-stream' },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId(APP_ID);
  registerAppProtocol();

  const privateSession = session.fromPartition(PRIVATE_PARTITION);
  attachShields(session.defaultSession, 'default');
  attachShields(privateSession, 'private');
  attachDownloads(session.defaultSession, 'default');
  attachDownloads(privateSession, 'private');

  const allow = new Set(['media', 'fullscreen', 'notifications', 'clipboard-sanitized-write']);
  const permissionHandler = (contents, permission, callback) => callback(allow.has(permission));
  session.defaultSession.setPermissionRequestHandler(permissionHandler);
  privateSession.setPermissionRequestHandler(permissionHandler);

  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return;

    contents.setWindowOpenHandler(({ url }) => {
      broadcast('open-url', url);
      return { action: 'deny' };
    });

    contents.on('destroyed', () => {
      shieldCounts.delete(contents.id);
    });

    contents.on('context-menu', (_e, params) => {
      const template = [
        { label: 'Back', enabled: contents.canGoBack(), click: () => contents.goBack() },
        { label: 'Forward', enabled: contents.canGoForward(), click: () => contents.goForward() },
        { label: 'Reload', click: () => contents.reload() },
        { type: 'separator' },
      ];
      if (params.linkURL) {
        template.push(
          {
            label: 'Open link in new tab',
            click: () => broadcast('open-url', params.linkURL),
          },
          {
            label: 'Copy link address',
            click: () => clipboard.writeText(params.linkURL),
          },
          { type: 'separator' }
        );
      }
      if (params.selectionText) {
        template.push({ role: 'copy', label: 'Copy' }, { type: 'separator' });
      }
      template.push({
        label: 'Inspect element',
        click: () => contents.inspectElement(params.x, params.y),
      });
      Menu.buildFromTemplate(template).popup();
    });
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

/* -------------------------------------------------------------------------- */
/*  IPC                                                                       */
/* -------------------------------------------------------------------------- */

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  platform: process.platform,
  downloadDir: DOWNLOAD_DIR,
  ytDlp: Boolean(mediaEnginePath()),
  mediaEnginePath: mediaEnginePath(),
  ffmpeg: ffmpegAvailable(),
  privatePartition: PRIVATE_PARTITION,
  userData: app.getPath('userData'),
}));

ipcMain.handle('app:openExternal', (_event, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
    return true;
  }
  return false;
});

ipcMain.handle('app:openPath', (_event, target) => {
  const value = String(target || '');
  if (!value) return false;
  shell.openPath(value);
  return true;
});

ipcMain.handle('app:showItem', (_event, target) => {
  if (target) shell.showItemInFolder(String(target));
  return true;
});

ipcMain.handle('shield:set', (_event, payload) => {
  if (typeof payload.enabled === 'boolean') shieldState.enabled = payload.enabled;
  if (typeof payload.httpsUpgrade === 'boolean') shieldState.httpsUpgrade = payload.httpsUpgrade;
  if (typeof payload.youtubeAds === 'boolean') shieldState.youtubeAds = payload.youtubeAds;
  if (Array.isArray(payload.disabledHosts)) {
    shieldState.disabledHosts = new Set(
      payload.disabledHosts.map((host) => String(host).toLowerCase()).filter(Boolean)
    );
  }
  refreshYoutubeAds();
  return {
    enabled: shieldState.enabled,
    httpsUpgrade: shieldState.httpsUpgrade,
    youtubeAds: shieldState.youtubeAds,
    disabledHosts: Array.from(shieldState.disabledHosts),
  };
});

ipcMain.handle('shield:stats', (_event, webContentsId) => {
  const entry = shieldCounts.get(Number(webContentsId));
  return entry
    ? { blocked: entry.blocked, hosts: Array.from(entry.hosts).slice(0, 40) }
    : { blocked: 0, hosts: [] };
});

ipcMain.handle('shield:resetStats', (_event, webContentsId) => {
  shieldCounts.delete(Number(webContentsId));
  return true;
});

ipcMain.handle('downloads:list', () => downloadHistory.slice(0, 80));

ipcMain.handle('downloads:action', (_event, payload) => {
  const { id, action } = payload || {};
  return downloadAction(String(id), String(action));
});

ipcMain.handle('downloads:clear', () => {
  downloadHistory.length = 0;
  broadcast('downloads:update', { clear: true });
  return true;
});

ipcMain.handle('media:available', () => mediaEngineStatus());

ipcMain.handle('media:repair', (event) => repairMediaEngine(event));

ipcMain.handle('media:probe', (_event, payload) => {
  const url = typeof payload === 'string' ? payload : payload && payload.url;
  const cookies = payload && typeof payload === 'object' ? payload.cookiesFromBrowser : '';
  return probeMedia(String(url || ''), cookies);
});

ipcMain.handle('media:download', async (_event, payload) => {
  const request = payload || {};
  const prepared = await prepareMediaCookies(request.cookiesFromBrowser, request.url);
  if (prepared.error) return { ok: false, error: prepared.error };
  return startMediaDownload(request, prepared);
});

ipcMain.handle('media:cancel', (_event, id) => {
  const key = String(id);
  const entry = mediaJobs.get(key);
  if (!entry) return false;
  entry.job.status = 'cancelled';
  entry.job.note = null;
  if (entry.retryTimer) {
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
  }
  try {
    if (entry.child) entry.child.kill();
  } catch {
    /* already gone */
  }
  if (entry.cookieCleanup) {
    try {
      entry.cookieCleanup();
    } catch {
      /* temp file already gone */
    }
    entry.cookieCleanup = null;
  }
  broadcast('media:progress', { ...entry.job });
  mediaJobs.delete(key);
  return true;
});

ipcMain.handle('proxy:set', (_event, payload) => setProxy(payload));

ipcMain.handle('window:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.handle('window:maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});
ipcMain.handle('window:close', () => mainWindow && mainWindow.close());

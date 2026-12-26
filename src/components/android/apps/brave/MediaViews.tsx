import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  Play,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { formatBytes } from '../../../../utils/virtualFs';
import {
  type MediaProbe,
  describeFormatSize,
  isExtractorConfigured,
} from './media';
import { hostOf, prettyHost, vpnRegionById } from './model';
import { estimateReadMinutes, stripMarkdown, summarizeText } from './text';
import type { BraveController } from './useBrave';
import { useMediaProbe } from './useMediaProbe';
import { Chip, ProgressBar, SiteAvatar, cx } from './ui';

interface BaseProps {
  dark: boolean;
  brave: BraveController;
  url: string;
  onDownload: (url: string) => void;
}

const FRAME_BLOCKERS = [
  'google.com',
  'youtube.com',
  'facebook.com',
  'instagram.com',
  'x.com',
  'twitter.com',
  'amazon.com',
  'netflix.com',
  'linkedin.com',
  'reddit.com',
  'tiktok.com',
  'whatsapp.com',
  'search.brave.com',
  'duckduckgo.com',
  'startpage.com',
  'ecosia.org',
];

function isKnownFrameBlocker(url: string): boolean {
  const host = hostOf(url);
  return FRAME_BLOCKERS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

/* -------------------------------------------------------------------------- */
/*  Shared site action bar                                                     */
/* -------------------------------------------------------------------------- */

const SiteBar: React.FC<{
  dark: boolean;
  url: string;
  brave: BraveController;
  secure: boolean;
  onShields: () => void;
  onReader?: () => void;
  readerActive?: boolean;
}> = ({ dark, url, brave, secure, onShields, onReader, readerActive }) => {
  const shield = brave.activeShield;
  return (
    <div
      className={cx(
        'flex items-center gap-1.5 px-2 py-1 border-b text-[10px] shrink-0',
        dark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
      )}
    >
      {secure ? (
        <Lock className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
      ) : (
        <AlertTriangle className="w-2.5 h-2.5 text-amber-500 shrink-0" />
      )}
      <span className="flex-1 truncate font-mono text-slate-500">{prettyHost(url)}</span>
      {brave.state.vpn.status === 'connected' && (
        <Chip dark={dark} tone="green">
          <Wifi className="w-2 h-2" /> VPN
        </Chip>
      )}
      <button
        type="button"
        onClick={onShields}
        className={cx('flex items-center gap-0.5 px-1 py-0.5 rounded font-semibold', shield.total ? 'text-[#FB542B]' : 'text-slate-400')}
      >
        <ShieldCheck className="w-2.5 h-2.5" />
        {shield.total}
      </button>
      {onReader && (
        <button
          type="button"
          onClick={onReader}
          className={cx(
            'px-1 py-0.5 rounded font-medium',
            readerActive ? 'bg-[#FB542B] text-white' : dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
          )}
        >
          Reader
        </button>
      )}
      <button
        type="button"
        aria-label="Open in a real browser tab"
        onClick={() => openExternal(url)}
        className={cx('p-0.5 rounded', dark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-100')}
      >
        <ExternalLink className="w-3 h-3" />
      </button>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Generic web viewport                                                      */
/* -------------------------------------------------------------------------- */

export const WebFrame: React.FC<
  BaseProps & {
    reloadTick: number;
    onLoaded: () => void;
    onReader: () => void;
    onShields: () => void;
    readerActive: boolean;
  }
> = ({ dark, brave, url, reloadTick, onLoaded, onReader, onShields, readerActive }) => {
  const [forceLoad, setForceLoad] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const blocked = isKnownFrameBlocker(url);
  const secure = /^https:/i.test(url) || brave.activeShield.isSecure;

  useEffect(() => {
    setForceLoad(false);
    setHintOpen(false);
  }, [url]);

  if (blocked && !forceLoad) {
    return (
      <div className={cx('h-full flex flex-col', dark ? 'bg-slate-950' : 'bg-white')}>
        <SiteBar dark={dark} url={url} brave={brave} secure={secure} onShields={onShields} onReader={onReader} readerActive={readerActive} />
        <div className="flex-1 flex flex-col items-center justify-center text-center px-5 gap-2">
          <SiteAvatar url={url} label={hostOf(url)} size={40} color="#1F2937" />
          <div className="text-[12px] font-semibold">{prettyHost(url).split('/')[0]} blocks embedding</div>
          <p className={cx('text-[10px] leading-snug max-w-[240px]', dark ? 'text-slate-400' : 'text-slate-500')}>
            This site sends <span className="font-mono">X-Frame-Options: DENY</span>, so no in-app browser
            can render it. Use reader mode for the text, or open it in the real Brave tab.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-1.5 mt-1">
            <button
              type="button"
              onClick={onReader}
              className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-[#FB542B] text-white"
            >
              Reader mode
            </button>
            <button
              type="button"
              onClick={() => openExternal(url)}
              className={cx('px-2 py-1 rounded-lg text-[10px] font-medium border', dark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-700')}
            >
              Open in tab
            </button>
            <button
              type="button"
              onClick={() => setForceLoad(true)}
              className={cx('px-2 py-1 rounded-lg text-[10px] font-medium border', dark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500')}
            >
              Try anyway
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cx('h-full flex flex-col', dark ? 'bg-slate-950' : 'bg-white')}>
      <SiteBar dark={dark} url={url} brave={brave} secure={secure} onShields={onShields} onReader={onReader} readerActive={readerActive} />
      <div className="flex-1 relative bg-white min-h-0">
        <iframe
          key={`${url}-${reloadTick}-${forceLoad ? 'forced' : 'normal'}`}
          src={url}
          title="Brave WebView"
          onLoad={onLoaded}
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
          allow="fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-read; clipboard-write"
          referrerPolicy="no-referrer"
          className="w-full h-full border-0 bg-white"
        />
        {hintOpen && (
          <div className={cx('absolute inset-x-2 bottom-2 rounded-xl border p-2 text-[10px] shadow-lg', dark ? 'bg-slate-900 border-slate-700 text-slate-300' : 'bg-white border-slate-200 text-slate-600')}>
            <div className="font-semibold mb-0.5">Blank page?</div>
            Many sites (Google, YouTube, X) refuse to be embedded. Reader mode renders the article
            text instead.
            <div className="flex gap-1.5 mt-1.5">
              <button type="button" onClick={onReader} className="px-2 py-0.5 rounded bg-[#FB542B] text-white font-semibold">
                Reader
              </button>
              <button type="button" onClick={() => openExternal(url)} className="px-2 py-0.5 rounded border border-current/30 font-medium">
                Open tab
              </button>
              <button type="button" onClick={() => setHintOpen(false)} className="px-2 py-0.5 rounded font-medium">
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => setHintOpen((open) => !open)}
        className={cx('text-[9px] py-0.5 border-t shrink-0', dark ? 'border-slate-800 text-slate-500' : 'border-slate-100 text-slate-400')}
      >
        Page blank? Site embedding help
      </button>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  YouTube / Vimeo                                                           */
/* -------------------------------------------------------------------------- */

export const VideoSiteView: React.FC<BaseProps & { onShields: () => void }> = ({
  dark,
  brave,
  url,
  onDownload,
  onShields,
}) => {
  const { probe, loading } = useMediaProbe(url);
  const [playing, setPlaying] = useState(false);
  const [bridgeReady, setBridgeReady] = useState<boolean | null>(null);
  const bookmarked = brave.isBookmarked(url);
  const shield = brave.activeShield;
  const vpn = brave.state.vpn;
  const region = vpnRegionById(vpn.regionId);

  useEffect(() => {
    setPlaying(false);
    isExtractorConfigured().then(setBridgeReady);
  }, [url]);

  const videoFormats = probe?.formats.filter((format) => format.kind === 'video') ?? [];
  const bestFormat = videoFormats[0];

  return (
    <div className={cx('h-full flex flex-col overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900')}>
      <SiteBar
        dark={dark}
        url={url}
        brave={brave}
        secure
        onShields={onShields}
        onReader={() => brave.toggleReader(true)}
      />

      <div className="p-2.5 space-y-2.5">
        <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-video">
          {playing && probe?.embedUrl ? (
            <iframe
              src={`${probe.embedUrl}&autoplay=1`}
              title={probe.title}
              className="w-full h-full border-0"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
              allowFullScreen
            />
          ) : (
            <button
              type="button"
              onClick={() => setPlaying(true)}
              className="group w-full h-full relative flex items-center justify-center"
            >
              {probe?.thumbnail ? (
                <img
                  src={probe.thumbnail}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover opacity-90"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-slate-800 to-slate-900" />
              )}
              <span className="relative w-11 h-11 rounded-full bg-[#FB542B] flex items-center justify-center shadow-lg">
                <Play className="w-5 h-5 text-white ml-0.5" fill="currentColor" />
              </span>
              {loading && (
                <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[9px] text-white/80">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" /> reading page metadata
                </span>
              )}
            </button>
          )}
        </div>

        <div>
          <h2 className="text-[12px] font-semibold leading-snug line-clamp-2">
            {probe?.title ?? (loading ? 'Loading video…' : 'Video')}
          </h2>
          <div className="flex items-center gap-1.5 mt-1">
            <span className={cx('text-[10px] truncate', dark ? 'text-slate-400' : 'text-slate-500')}>
              {probe?.author ?? hostOf(url)}
            </span>
            {probe?.durationLabel && <Chip dark={dark}>{probe.durationLabel}</Chip>}
            <Chip dark={dark} tone="orange">
              <ShieldCheck className="w-2 h-2" /> {shield.total} blocked
            </Chip>
            {vpn.status === 'connected' && (
              <Chip dark={dark} tone="green">
                {region.flag} {region.city}
              </Chip>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onDownload(probe?.sourceUrl ?? url)}
            className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#FB542B] text-white text-[11px] font-semibold"
          >
            <Download className="w-3 h-3" />
            Download
          </button>
          <button
            type="button"
            onClick={() => openExternal(probe?.sourceUrl ?? url)}
            className={cx(
              'flex items-center justify-center gap-1 py-1.5 rounded-lg border text-[11px] font-medium',
              dark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-700'
            )}
          >
            <ExternalLink className="w-3 h-3" />
            Open in tab
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => brave.toggleBookmark(probe?.sourceUrl ?? url, probe?.title ?? 'Video')}
            className={cx(
              'flex-1 flex items-center justify-center gap-1 py-1 rounded-lg border text-[10px] font-medium',
              dark ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-600'
            )}
          >
            {bookmarked ? <BookmarkCheck className="w-3 h-3 text-[#FB542B]" /> : <Bookmark className="w-3 h-3" />}
            {bookmarked ? 'Saved' : 'Bookmark'}
          </button>
          <button
            type="button"
            onClick={() => brave.openInternal('vpn')}
            className={cx(
              'flex-1 flex items-center justify-center gap-1 py-1 rounded-lg border text-[10px] font-medium',
              dark ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-600'
            )}
          >
            <Wifi className="w-3 h-3" /> {vpn.status === 'connected' ? 'VPN on' : 'VPN off'}
          </button>
        </div>

        {probe && probe.formats.length > 0 && (
          <div className={cx('rounded-xl border p-2', dark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200 bg-slate-50')}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold flex items-center gap-1">
                <Download className="w-3 h-3 text-[#FB542B]" /> Download options
              </span>
              <span className={cx('text-[9px]', dark ? 'text-slate-500' : 'text-slate-400')}>
                {bestFormat ? describeFormatSize(bestFormat) : ''}
              </span>
            </div>
            <div className="flex flex-wrap gap-1 mt-1">
              {probe.formats.slice(0, 5).map((format) => (
                <button
                  key={format.id}
                  type="button"
                  onClick={() => onDownload(probe.sourceUrl)}
                  className={cx(
                    'px-1.5 py-0.5 rounded text-[9px] font-medium border',
                    dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'
                  )}
                >
                  {format.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {bridgeReady === false && (
          <div
            className={cx(
              'rounded-xl border p-2 text-[9px] leading-snug',
              dark ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-800'
            )}
          >
            <div className="flex items-center gap-1 font-semibold text-[10px] mb-0.5">
              <AlertTriangle className="w-3 h-3" /> Extractor bridge offline
            </div>
            Playback works through the embedded player. Saving a YouTube stream needs a server-side
            extractor: set <span className="font-mono">MEDIA_EXTRACTOR_URL</span> in Vercel. Direct
            video/audio links download immediately without it.
          </div>
        )}

        <div className={cx('text-[9px] flex items-center gap-1', dark ? 'text-slate-500' : 'text-slate-400')}>
          <Globe className="w-2.5 h-2.5" /> Player: youtube-nocookie · metadata via oEmbed
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Direct media file                                                         */
/* -------------------------------------------------------------------------- */

export const DirectMediaView: React.FC<BaseProps & { probe: MediaProbe; onShields: () => void }> = ({
  dark,
  brave,
  url,
  probe,
  onDownload,
  onShields,
}) => {
  const isAudio = probe.formats[0]?.kind === 'audio';
  const size = probe.formats[0]?.approxBytes;

  return (
    <div className={cx('h-full flex flex-col overflow-y-auto thin-scrollbar', dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900')}>
      <SiteBar
        dark={dark}
        url={url}
        brave={brave}
        secure={/^https:/i.test(url)}
        onShields={onShields}
        onReader={() => brave.toggleReader(true)}
      />
      <div className="p-3 space-y-2.5">
        <div className={cx('rounded-xl border overflow-hidden', dark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50')}>
          {isAudio ? (
            <div className="p-3">
              <div className="w-full flex justify-center mb-2">
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 to-[#FB542B] flex items-center justify-center">
                  <Play className="w-5 h-5 text-white ml-0.5" fill="currentColor" />
                </div>
              </div>
              <audio src={url} controls className="w-full" preload="metadata" />
            </div>
          ) : (
            <video src={url} controls playsInline preload="metadata" className="w-full aspect-video bg-black" />
          )}
        </div>
        <div>
          <h2 className="text-[12px] font-semibold leading-snug line-clamp-2">{probe.title}</h2>
          <div className={cx('text-[10px] mt-0.5', dark ? 'text-slate-400' : 'text-slate-500')}>
            {hostOf(url)} · {probe.formats[0]?.container.toUpperCase()}
            {size ? ` · ${formatBytes(size)}` : ''}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onDownload(url)}
            className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#FB542B] text-white text-[11px] font-semibold"
          >
            <Download className="w-3 h-3" /> Save to /sdcard
          </button>
          <button
            type="button"
            onClick={() => openExternal(url)}
            className={cx('flex items-center justify-center gap-1 py-1.5 rounded-lg border text-[11px] font-medium', dark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-700')}
          >
            <ExternalLink className="w-3 h-3" /> Open source
          </button>
        </div>
        <div className={cx('rounded-lg border p-2 text-[9px] leading-snug', dark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500')}>
          Playback streams straight from the source. Saving re-downloads the file byte-for-byte; some
          CDNs block cross-origin reads — if that happens, use “Open source”.
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Reader mode                                                               */
/* -------------------------------------------------------------------------- */

export const ReaderView: React.FC<{
  dark: boolean;
  brave: BraveController;
  url: string;
}> = ({ dark, brave, url }) => {
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [text, setText] = useState('');
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const enabled = brave.settings.readerProxy;

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setState('loading');
    setError('');
    setSummary(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    fetch(`https://r.jina.ai/${url}`, {
      signal: controller.signal,
      headers: { Accept: 'text/plain' },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Reader proxy returned ${response.status}`);
        const body = await response.text();
        if (!alive) return;
        const clean = stripMarkdown(body).slice(0, 40_000);
        if (clean.length < 80) throw new Error('The proxy returned an empty page.');
        setText(clean);
        setState('ready');
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(cause instanceof Error ? cause.message : 'Reader mode failed');
        setState('error');
      })
      .finally(() => clearTimeout(timer));
    return () => {
      alive = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, enabled, nonce]);

  const title = useMemo(() => prettyHost(url).split('/')[0], [url]);

  const summarize = () => {
    const result = summarizeText(text, 5);
    setSummary(result || 'Not enough prose to summarise.');
  };

  return (
    <div className={cx('h-full flex flex-col overflow-hidden', dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900')}>
      <div className={cx('flex items-center gap-1.5 px-2 py-1 border-b shrink-0', dark ? 'border-slate-800' : 'border-slate-200')}>
        <span className="text-[10px] font-semibold text-[#FB542B]">Reader</span>
        <span className={cx('flex-1 truncate text-[10px]', dark ? 'text-slate-400' : 'text-slate-500')}>{title}</span>
        <button
          type="button"
          onClick={() => setNonce((value) => value + 1)}
          className={cx('p-0.5 rounded', dark ? 'hover:bg-slate-800' : 'hover:bg-slate-100')}
          aria-label="Reload reader"
        >
          <RotateCw className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => brave.toggleReader(false)}
          className="px-1 py-0.5 rounded text-[9px] font-semibold bg-[#FB542B] text-white"
        >
          Exit
        </button>
      </div>

      <div className="flex-1 overflow-y-auto thin-scrollbar px-3 py-2">
        {!enabled ? (
          <div className="py-6 text-center space-y-2">
            <Sparkles className="w-6 h-6 mx-auto text-[#FB542B]" />
            <div className="text-[12px] font-semibold">Reader mode is a Labs feature</div>
            <p className={cx('text-[10px] leading-snug max-w-[250px] mx-auto', dark ? 'text-slate-400' : 'text-slate-500')}>
              It fetches the article text through the public <span className="font-mono">r.jina.ai</span>{' '}
              proxy, so the URL leaves this device. Turn it on only for pages you trust.
            </p>
            <button
              type="button"
              onClick={() => brave.updateSettingsValue('readerProxy', true)}
              className="px-2.5 py-1 rounded-lg bg-[#FB542B] text-white text-[10px] font-semibold"
            >
              Enable reader proxy
            </button>
            <button
              type="button"
              onClick={() => openExternal(url)}
              className={cx('block mx-auto text-[10px] font-medium underline', dark ? 'text-slate-400' : 'text-slate-500')}
            >
              Open original instead
            </button>
          </div>
        ) : state === 'loading' ? (
          <div className="space-y-2 py-3">
            <div className="flex items-center gap-1 text-[10px] text-slate-500">
              <Loader2 className="w-3 h-3 animate-spin" /> Fetching readable text…
            </div>
            <ProgressBar value={55} dark={dark} />
            {[90, 100, 80, 96, 70].map((width, index) => (
              <div
                key={index}
                className={cx('h-2 rounded', dark ? 'bg-slate-800' : 'bg-slate-100')}
                style={{ width: `${width}%` }}
              />
            ))}
          </div>
        ) : state === 'error' ? (
          <div className="py-6 text-center space-y-2">
            <AlertTriangle className="w-6 h-6 mx-auto text-amber-500" />
            <div className="text-[12px] font-semibold">Reader could not fetch this page</div>
            <p className={cx('text-[10px]', dark ? 'text-slate-400' : 'text-slate-500')}>{error}</p>
            <div className="flex justify-center gap-1.5">
              <button type="button" onClick={() => setNonce((value) => value + 1)} className="px-2 py-1 rounded bg-[#FB542B] text-white text-[10px] font-semibold">
                Retry
              </button>
              <button type="button" onClick={() => openExternal(url)} className={cx('px-2 py-1 rounded border text-[10px] font-medium', dark ? 'border-slate-700' : 'border-slate-300')}>
                Open original
              </button>
            </div>
          </div>
        ) : (
          <article className="space-y-2 pb-4">
            <h1 className="text-[14px] font-semibold leading-snug">{text.split('\n')[0]?.slice(0, 120) || probeFallbackTitle(url)}</h1>
            <div className={cx('flex items-center gap-2 text-[9px]', dark ? 'text-slate-500' : 'text-slate-400')}>
              <span>{estimateReadMinutes(text)} min read</span>
              <span>·</span>
              <span>{text.split(/\s+/).length.toLocaleString()} words</span>
              <button type="button" onClick={summarize} className="ml-auto flex items-center gap-0.5 text-[#FB542B] font-semibold">
                <Sparkles className="w-2.5 h-2.5" /> Leo summary
              </button>
            </div>
            {summary && (
              <div className={cx('rounded-lg border p-2 text-[10px] leading-snug', dark ? 'border-[#FB542B]/40 bg-[#FB542B]/10' : 'border-orange-200 bg-orange-50')}>
                <div className="font-semibold text-[#FB542B] mb-0.5 text-[9px] uppercase tracking-wide">Leo summary · on-device</div>
                {summary}
              </div>
            )}
            <div className={cx('text-[11px] leading-relaxed whitespace-pre-wrap', dark ? 'text-slate-300' : 'text-slate-700')}>
              {text}
            </div>
            <button
              type="button"
              onClick={() => openExternal(url)}
              className={cx('w-full py-1.5 rounded-lg border text-[10px] font-medium', dark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600')}
            >
              Read on the original site
            </button>
          </article>
        )}
      </div>
    </div>
  );
};

function probeFallbackTitle(url: string): string {
  return prettyHost(url);
}

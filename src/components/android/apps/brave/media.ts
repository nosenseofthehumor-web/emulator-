import { formatBytes, saveFileToVirtualFs } from '../../../../utils/virtualFs';
import type { VirtualFileMeta } from '../../../../types/emulator';
import {
  AUDIO_EXTENSIONS,
  STREAM_EXTENSIONS,
  VIDEO_EXTENSIONS,
  extensionOf,
  hostIsVimeo,
  hostIsYoutube,
  hostOf,
  isDirectMediaUrl,
  uid,
} from './model';

/* -------------------------------------------------------------------------- */
/*  Probing                                                                   */
/* -------------------------------------------------------------------------- */

export type MediaSourceKind = 'youtube' | 'vimeo' | 'direct' | 'hls' | 'page' | 'internal';

export interface MediaFormat {
  id: string;
  label: string;
  quality: string;
  container: string;
  kind: 'video' | 'audio';
  requiresBridge: boolean;
  approxBytes?: number;
  note?: string;
  directUrl?: string;
}

export interface MediaProbe {
  kind: MediaSourceKind;
  sourceUrl: string;
  host: string;
  title: string;
  author?: string;
  thumbnail?: string;
  durationLabel?: string;
  formats: MediaFormat[];
  requiresBridge: boolean;
  bridgeConfigured: boolean;
  embedUrl?: string;
  playableUrl?: string;
  message?: string;
  mediaId?: string;
}

const EXTRACTOR_HTTP = '/api/media';

let bridgeStatus: Promise<boolean> | null = null;

export function resetExtractorStatus(): void {
  bridgeStatus = null;
}

export async function isExtractorConfigured(): Promise<boolean> {
  if (!bridgeStatus) {
    bridgeStatus = (async () => {
      try {
        const res = await fetch(EXTRACTOR_HTTP, { headers: { Accept: 'application/json' } });
        if (!res.ok) return false;
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) return false;
        const data = (await res.json()) as { configured?: boolean };
        return Boolean(data.configured);
      } catch {
        return false;
      }
    })();
  }
  return bridgeStatus;
}

export const EXTRACTOR_SETUP = {
  env: 'MEDIA_EXTRACTOR_URL',
  docs: [
    'YouTube, Vimeo and HLS streams cannot be extracted from browser JavaScript (CORS + signature checks).',
    'Brave for DroidPocket ships a serverless bridge at /api/media that forwards to a cobalt-compatible extractor.',
    'Set MEDIA_EXTRACTOR_URL on Vercel to a self-hosted cobalt instance, then redeploy.',
    'Direct .mp4/.webm/.mp3 links download immediately without any bridge.',
  ],
};

async function fetchJson<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function youtubeIdOf(url: string): string | null {
  const patterns = [
    /youtu\.be\/([\w-]{6,})/i,
    /youtube\.com\/watch\?(?:.*&)?v=([\w-]{6,})/i,
    /youtube\.com\/(?:embed|shorts|live|v)\/([\w-]{6,})/i,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

export function vimeoIdOf(url: string): string | null {
  const match = url.match(/vimeo\.com\/(?:video\/)?(\d{5,})/i);
  return match ? match[1] : null;
}

export function canonicalYoutubeUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

function estimateBytes(quality: string, kind: 'video' | 'audio'): number | undefined {
  const videoKbps: Record<string, number> = {
    '2160p': 22_000,
    '1440p': 11_000,
    '1080p': 5_400,
    '720p': 3_100,
    '480p': 1_500,
    '360p': 800,
    '240p': 420,
  };
  if (kind === 'audio') {
    const kbps = quality.includes('320') ? 320 : quality.includes('256') ? 256 : 128;
    return Math.round((kbps * 1000 * 60) / 8);
  }
  const kbps = videoKbps[quality] ?? 3_000;
  return Math.round((kbps * 1000 * 60) / 8);
}

function youtubeFormats(): MediaFormat[] {
  const video: MediaFormat[] = [
    { id: 'v2160', label: 'MP4 · 2160p', quality: '2160p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('2160p', 'video'), note: '4K · HDR if available' },
    { id: 'v1440', label: 'MP4 · 1440p', quality: '1440p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('1440p', 'video') },
    { id: 'v1080', label: 'MP4 · 1080p', quality: '1080p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('1080p', 'video'), note: '60 fps if available' },
    { id: 'v720', label: 'MP4 · 720p', quality: '720p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('720p', 'video') },
    { id: 'v480', label: 'MP4 · 480p', quality: '480p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('480p', 'video') },
    { id: 'v360', label: 'MP4 · 360p', quality: '360p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('360p', 'video') },
  ];
  const audio: MediaFormat[] = [
    { id: 'a128', label: 'M4A · 128 kbps', quality: '128kbps', container: 'm4a', kind: 'audio', requiresBridge: true, approxBytes: estimateBytes('128kbps', 'audio'), note: 'Original audio, no re-encode' },
    { id: 'a320', label: 'MP3 · 320 kbps', quality: '320kbps', container: 'mp3', kind: 'audio', requiresBridge: true, approxBytes: estimateBytes('320kbps', 'audio') },
  ];
  return [...video, ...audio];
}

function hlsFormats(): MediaFormat[] {
  return [
    { id: 'v1080', label: 'MP4 · 1080p', quality: '1080p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('1080p', 'video') },
    { id: 'v720', label: 'MP4 · 720p', quality: '720p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('720p', 'video') },
    { id: 'v480', label: 'MP4 · 480p', quality: '480p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('480p', 'video') },
    { id: 'a128', label: 'M4A · 128 kbps', quality: '128kbps', container: 'm4a', kind: 'audio', requiresBridge: true },
  ];
}

function directFormatFor(url: string): MediaFormat {
  const ext = extensionOf(url) || 'mp4';
  const lower = ext.toLowerCase();
  const kind = AUDIO_EXTENSIONS.includes(lower) ? 'audio' : 'video';
  return {
    id: 'original',
    label: `Original · ${ext.toUpperCase()}`,
    quality: 'source',
    container: ext,
    kind,
    requiresBridge: false,
    directUrl: url,
    note: 'Direct file — downloaded byte-for-byte',
  };
}

function fallbackTitle(url: string): string {
  try {
    const parsed = new URL(url);
    const segment = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '');
    if (segment) return segment.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_+]/g, ' ').slice(0, 90);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'Untitled media';
  }
}

interface OEmbedPayload {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
  duration?: number;
}

export async function probeMedia(url: string): Promise<MediaProbe> {
  const host = hostOf(url);
  const bridgeConfigured = await isExtractorConfigured();

  if (url.startsWith('brave://')) {
    return {
      kind: 'internal',
      sourceUrl: url,
      host: 'brave.com',
      title: 'Brave internal page',
      formats: [],
      requiresBridge: false,
      bridgeConfigured,
      message: 'Internal Brave pages cannot be downloaded.',
    };
  }

  if (hostIsYoutube(url)) {
    const id = youtubeIdOf(url);
    if (!id) {
      return {
        kind: 'youtube',
        sourceUrl: url,
        host,
        title: 'YouTube',
        formats: [],
        requiresBridge: true,
        bridgeConfigured,
        message: 'Open a specific video (youtube.com/watch?v=…, /shorts/… or youtu.be/…) to download it.',
      };
    }
    const canonical = canonicalYoutubeUrl(id);
    const oembed = await fetchJson<OEmbedPayload>(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`
    );
    return {
      kind: 'youtube',
      sourceUrl: canonical,
      host,
      title: oembed?.title ?? 'YouTube video',
      author: oembed?.author_name,
      thumbnail: oembed?.thumbnail_url ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      durationLabel: oembed?.duration ? `${Math.round(oembed.duration / 60)} min` : undefined,
      formats: youtubeFormats(),
      requiresBridge: true,
      bridgeConfigured,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0&modestbranding=1`,
      mediaId: id,
    };
  }

  if (hostIsVimeo(url)) {
    const id = vimeoIdOf(url);
    const oembed = id
      ? await fetchJson<OEmbedPayload>(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`)
      : null;
    return {
      kind: 'vimeo',
      sourceUrl: url,
      host,
      title: oembed?.title ?? 'Vimeo video',
      author: oembed?.author_name,
      thumbnail: oembed?.thumbnail_url,
      durationLabel: oembed?.duration ? `${Math.round(oembed.duration / 60)} min` : undefined,
      formats: [
        { id: 'v1080', label: 'MP4 · 1080p', quality: '1080p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('1080p', 'video') },
        { id: 'v720', label: 'MP4 · 720p', quality: '720p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('720p', 'video') },
        { id: 'v480', label: 'MP4 · 480p', quality: '480p', container: 'mp4', kind: 'video', requiresBridge: true, approxBytes: estimateBytes('480p', 'video') },
        { id: 'a128', label: 'M4A · 128 kbps', quality: '128kbps', container: 'm4a', kind: 'audio', requiresBridge: true },
      ],
      requiresBridge: true,
      bridgeConfigured,
      embedUrl: id ? `https://player.vimeo.com/video/${id}` : undefined,
      mediaId: id ?? undefined,
    };
  }

  if (isDirectMediaUrl(url)) {
    const ext = extensionOf(url);
    const isStream = STREAM_EXTENSIONS.includes(ext);
    let totalBytes: number | undefined;
    if (!isStream) {
      try {
        const head = await fetch(url, { method: 'HEAD' });
        const length = Number(head.headers.get('content-length'));
        if (Number.isFinite(length) && length > 0) totalBytes = length;
      } catch {
        totalBytes = undefined;
      }
    }
    const direct = directFormatFor(url);
    return {
      kind: isStream ? 'hls' : 'direct',
      sourceUrl: url,
      host,
      title: fallbackTitle(url),
      formats: isStream
        ? hlsFormats()
        : [
            { ...direct, approxBytes: totalBytes },
            {
              id: 'audio-extract',
              label: 'M4A · audio only',
              quality: '128kbps',
              container: 'm4a',
              kind: 'audio',
              requiresBridge: true,
              note: 'Needs the extractor bridge to remux',
            },
          ],
      requiresBridge: isStream,
      bridgeConfigured,
      playableUrl: isStream ? undefined : url,
      message: isStream
        ? 'HLS/DASH playlists need the extractor bridge to finish as a single file.'
        : 'Direct media file. Download writes the real bytes into /sdcard.',
    };
  }

  return {
    kind: 'page',
    sourceUrl: url,
    host,
    title: fallbackTitle(url),
    formats: [
      { id: 'best', label: 'Best available', quality: '1080p', container: 'mp4', kind: 'video', requiresBridge: true },
      { id: '720', label: 'MP4 · 720p', quality: '720p', container: 'mp4', kind: 'video', requiresBridge: true },
      { id: 'audio', label: 'M4A · audio only', quality: '128kbps', container: 'm4a', kind: 'audio', requiresBridge: true },
    ],
    requiresBridge: true,
    bridgeConfigured,
    message: 'Brave asks the extractor bridge to sniff media on this page.',
  };
}

/* -------------------------------------------------------------------------- */
/*  Bridge (cobalt-compatible)                                                */
/* -------------------------------------------------------------------------- */

class ExtractorUnavailableError extends Error {}

async function resolveThroughBridge(
  sourceUrl: string,
  format: MediaFormat
): Promise<{ downloadUrl: string; filename?: string }> {
  let res: Response;
  try {
    res = await fetch(EXTRACTOR_HTTP, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        url: sourceUrl,
        quality: format.quality,
        mode: format.kind === 'audio' ? 'audio' : 'video',
        container: format.container,
      }),
    });
  } catch {
    throw new ExtractorUnavailableError('Extractor bridge is not reachable from this build.');
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new ExtractorUnavailableError('Extractor bridge is not configured (no /api/media endpoint).');
  }
  const payload = (await res.json()) as {
    downloadUrl?: string;
    url?: string;
    filename?: string;
    error?: string;
    configured?: boolean;
  };
  if (!res.ok || payload.error) {
    throw new ExtractorUnavailableError(payload.error ?? `Extractor returned HTTP ${res.status}.`);
  }
  const downloadUrl = payload.downloadUrl ?? payload.url;
  if (!downloadUrl) throw new ExtractorUnavailableError('Extractor returned no download URL.');
  return { downloadUrl, filename: payload.filename };
}

/* -------------------------------------------------------------------------- */
/*  Download manager                                                          */
/* -------------------------------------------------------------------------- */

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'needs-bridge';

export interface DownloadJob {
  id: string;
  title: string;
  filename: string;
  sourceUrl: string;
  quality: string;
  formatLabel: string;
  kind: 'video' | 'audio';
  status: DownloadStatus;
  receivedBytes: number;
  totalBytes: number;
  speedBps: number;
  folder: string;
  thumbnail?: string;
  error?: string;
  fileId?: string;
  directUrl?: string;
  createdAt: number;
  updatedAt: number;
  bridgeRequired: boolean;
}

export interface EnqueueOptions {
  folder: string;
  title: string;
  thumbnail?: string;
}

type Listener = () => void;

const STORAGE_KEY = 'droidpocket_brave_downloads_v1';
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;

function sanitizeFilename(value: string, fallback = 'brave-download'): string {
  return (
    value
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || fallback
  );
}

function extensionForContentType(contentType: string): string {
  if (contentType.includes('webm')) return 'webm';
  if (contentType.includes('mp4')) return 'mp4';
  if (contentType.includes('mpeg')) return 'mp3';
  if (contentType.includes('audio')) return 'm4a';
  return 'bin';
}

class BraveDownloadManager {
  private jobs: DownloadJob[] = [];
  private listeners = new Set<Listener>();
  private controllers = new Map<string, AbortController>();
  private fileSink: ((job: DownloadJob, meta: VirtualFileMeta) => void) | null = null;
  private lastPersist = 0;

  constructor() {
    this.hydrate();
  }

  attachFileSink(sink: (job: DownloadJob, meta: VirtualFileMeta) => void): () => void {
    this.fileSink = sink;
    return () => {
      if (this.fileSink === sink) this.fileSink = null;
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getJobs(): DownloadJob[] {
    return this.jobs.map((job) => ({ ...job }));
  }

  getJob(id: string): DownloadJob | undefined {
    const job = this.jobs.find((item) => item.id === id);
    return job ? { ...job } : undefined;
  }

  activeCount(): number {
    return this.jobs.filter((job) => job.status === 'downloading' || job.status === 'queued').length;
  }

  enqueue(probe: MediaProbe, format: MediaFormat, options: EnqueueOptions): DownloadJob {
    const job: DownloadJob = {
      id: uid('dl'),
      title: options.title || probe.title,
      filename: `${sanitizeFilename(options.title || probe.title)} - ${format.quality}.${format.container}`,
      sourceUrl: probe.sourceUrl,
      quality: format.quality,
      formatLabel: format.label,
      kind: format.kind,
      status: 'queued',
      receivedBytes: 0,
      totalBytes: format.approxBytes ?? 0,
      speedBps: 0,
      folder: options.folder,
      thumbnail: options.thumbnail ?? probe.thumbnail,
      directUrl: format.directUrl,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      bridgeRequired: format.requiresBridge,
    };
    this.jobs = [job, ...this.jobs].slice(0, 40);
    this.emit(true);
    void this.run(job.id);
    return job;
  }

  retry(id: string): void {
    const job = this.jobs.find((item) => item.id === id);
    if (!job) return;
    if (job.status === 'downloading') return;
    this.patch(id, { status: 'queued', error: undefined, receivedBytes: 0, speedBps: 0 });
    void this.run(id);
  }

  pause(id: string): void {
    const job = this.jobs.find((item) => item.id === id);
    if (!job) return;
    if (job.status !== 'downloading' && job.status !== 'queued') return;
    this.controllers.get(id)?.abort();
    this.controllers.delete(id);
    this.patch(id, { status: 'paused', speedBps: 0 });
  }

  resume(id: string): void {
    const job = this.jobs.find((item) => item.id === id);
    if (!job || job.status !== 'paused') return;
    this.patch(id, { status: 'queued', error: undefined, receivedBytes: 0, speedBps: 0 });
    void this.run(id);
  }

  remove(id: string): void {
    this.controllers.get(id)?.abort();
    this.controllers.delete(id);
    this.jobs = this.jobs.filter((job) => job.id !== id);
    this.emit(true);
  }

  clearFinished(): void {
    this.jobs = this.jobs.filter(
      (job) => job.status === 'downloading' || job.status === 'queued' || job.status === 'paused'
    );
    this.emit(true);
  }

  private hydrate(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as DownloadJob[];
      if (!Array.isArray(parsed)) return;
      this.jobs = parsed.map((job) => ({
        ...job,
        status:
          job.status === 'downloading' || job.status === 'queued'
            ? 'paused'
            : job.status,
        speedBps: 0,
        error:
          job.status === 'downloading' || job.status === 'queued'
            ? 'Interrupted when Brave was suspended. Tap resume.'
            : job.error,
      }));
    } catch {
      this.jobs = [];
    }
  }

  private persist(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastPersist < 900) return;
    this.lastPersist = now;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.jobs));
    } catch {
      /* storage may be unavailable in opaque-origin frames */
    }
  }

  private emit(persistImmediately = false): void {
    this.persist(persistImmediately);
    this.listeners.forEach((listener) => listener());
  }

  private patch(id: string, patch: Partial<DownloadJob>, persistImmediately = false): void {
    let changed = false;
    this.jobs = this.jobs.map((job) => {
      if (job.id !== id) return job;
      changed = true;
      return { ...job, ...patch, updatedAt: Date.now() };
    });
    if (changed) this.emit(persistImmediately);
  }

  private async run(id: string): Promise<void> {
    const job = this.jobs.find((item) => item.id === id);
    if (!job) return;
    if (this.controllers.has(id)) return;

    const controller = new AbortController();
    this.controllers.set(id, controller);
    this.patch(id, {
      status: 'downloading',
      error: undefined,
      receivedBytes: 0,
      speedBps: 0,
      totalBytes: job.totalBytes || 0,
    });

    try {
      let directUrl = job.directUrl;
      if (!directUrl) {
        const resolved = await resolveThroughBridge(job.sourceUrl, {
          id: job.id,
          label: job.formatLabel,
          quality: job.quality,
          container: job.filename.split('.').pop() ?? 'mp4',
          kind: job.kind,
          requiresBridge: true,
        });
        directUrl = resolved.downloadUrl;
        this.patch(id, { directUrl, error: undefined }, true);
      }

      const response = await fetch(directUrl, { signal: controller.signal });
      if (!response.ok) throw new Error(`Server responded ${response.status}`);
      const contentType = response.headers.get('content-type') ?? '';
      const announced = Number(response.headers.get('content-length'));
      let totalBytes = Number.isFinite(announced) && announced > 0 ? announced : job.totalBytes;
      if (totalBytes > MAX_DOWNLOAD_BYTES) {
        throw new Error(`${formatBytes(totalBytes)} exceeds the 512 MB sandbox download cap.`);
      }

      if (!response.body) {
        const blob = await response.blob();
        if (blob.size > MAX_DOWNLOAD_BYTES) {
          throw new Error(`${formatBytes(blob.size)} exceeds the 512 MB sandbox download cap.`);
        }
        await this.finish(job, blob, contentType);
        return;
      }

      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let received = 0;
      let lastTick = performance.now();
      let lastBytes = 0;

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        received += value.byteLength;
        if (received > MAX_DOWNLOAD_BYTES) {
          controller.abort();
          throw new Error('Download exceeded the 512 MB sandbox cap.');
        }
        chunks.push(value as unknown as BlobPart);
        const now = performance.now();
        if (now - lastTick > 160) {
          const speed = ((received - lastBytes) / (now - lastTick)) * 1000;
          this.patch(id, {
            receivedBytes: received,
            totalBytes,
            speedBps: Math.max(0, Math.round(speed)),
          });
          lastTick = now;
          lastBytes = received;
        }
      }

      const blob = new Blob(chunks, { type: contentType || 'application/octet-stream' });
      await this.finish(job, blob, contentType);
    } catch (error) {
      if (controller.signal.aborted) {
        // pause()/cancel() already set the status.
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof ExtractorUnavailableError) {
        this.patch(
          id,
          {
            status: 'needs-bridge',
            error: 'YouTube / stream extraction needs the media bridge.',
            speedBps: 0,
          },
          true
        );
      } else {
        const corsHint =
          /failed to fetch|networkerror|load failed/i.test(message)
            ? 'Blocked by CORS or the network. Tap “Open source” to fetch it in a real tab.'
            : message;
        this.patch(id, { status: 'failed', error: corsHint, speedBps: 0 }, true);
      }
    } finally {
      this.controllers.delete(id);
    }
  }

  private async finish(job: DownloadJob, blob: Blob, contentType: string): Promise<void> {
    const declared = job.filename.split('.').pop() ?? '';
    const ext = declared && declared.length <= 5 ? declared : extensionForContentType(contentType);
    const name = job.filename.endsWith(`.${ext}`) ? job.filename : `${job.filename}.${ext}`;
    const meta = await saveFileToVirtualFs(blob, name, job.folder);
    this.patch(
      job.id,
      {
        status: 'completed',
        receivedBytes: blob.size,
        totalBytes: blob.size,
        speedBps: 0,
        fileId: meta.id,
        error: undefined,
      },
      true
    );
    this.fileSink?.(this.getJob(job.id) ?? job, meta);
  }
}

export const downloadManager = new BraveDownloadManager();

export function describeFormatSize(format: MediaFormat): string {
  if (!format.approxBytes) return format.note ?? 'Size varies';
  return `≈ ${formatBytes(format.approxBytes)} / min`;
}

export function formatCountLabel(formats: MediaFormat[]): string {
  const video = formats.filter((format) => format.kind === 'video').length;
  const audio = formats.filter((format) => format.kind === 'audio').length;
  return `${video} video · ${audio} audio`;
}

export function isAudioExtension(ext: string): boolean {
  return AUDIO_EXTENSIONS.includes(ext.toLowerCase());
}

export function isVideoExtension(ext: string): boolean {
  return VIDEO_EXTENSIONS.includes(ext.toLowerCase());
}

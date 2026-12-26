// Media extractor bridge for Brave inside DroidPocket (GET/POST /api/media).
//
// Why this exists: a browser cannot read YouTube / Vimeo / HLS streams. The
// player response is CORS-protected and stream URLs are signature-bound to the
// client that requested them. Direct .mp4/.webm/.mp3 files need no bridge.
//
// Configure a cobalt-compatible extractor (https://github.com/imputnet/cobalt)
// that you host yourself:
//
//   MEDIA_EXTRACTOR_URL="https://cobalt.internal.example"
//   MEDIA_EXTRACTOR_TOKEN=""            # optional Bearer token
//
// The frontend sends { url, quality, mode, container }; this handler forwards a
// cobalt /  request and returns { downloadUrl, filename }.
//
// No extractor configured -> { configured: false } with HTTP 503 so the UI can
// show setup instructions instead of failing silently.

const EXTRACTOR_URL = (process.env.MEDIA_EXTRACTOR_URL || '').replace(/\/+$/, '');
const EXTRACTOR_TOKEN = process.env.MEDIA_EXTRACTOR_TOKEN || '';
const ALLOWED_ORIGIN = (process.env.ALLOWED_ORIGIN || '').replace(/\/+$/, '');
const MAX_URL_LENGTH = 2048;

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function cobaltQuality(quality) {
  const value = String(quality || '').toLowerCase();
  if (value.includes('2160')) return '2160';
  if (value.includes('1440')) return '1440';
  if (value.includes('1080')) return '1080';
  if (value.includes('720')) return '720';
  if (value.includes('480')) return '480';
  if (value.includes('360')) return '360';
  return '1080';
}

function audioBitrate(quality) {
  return String(quality || '').includes('320') ? '320' : '128';
}

async function resolveWithCobalt({ url, quality, mode }) {
  if (!EXTRACTOR_URL) {
    const error = new Error('MEDIA_EXTRACTOR_URL is not configured.');
    error.statusCode = 503;
    throw error;
  }

  const audioOnly = mode === 'audio';
  const payload = {
    url,
    videoQuality: audioOnly ? '1080' : cobaltQuality(quality),
    audioBitrate: audioBitrate(quality),
    downloadMode: audioOnly ? 'audio' : 'auto',
    filenameStyle: 'basic',
    disableMetadata: false,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  let response;
  try {
    response = await fetch(EXTRACTOR_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(EXTRACTOR_TOKEN ? { Authorization: `Bearer ${EXTRACTOR_TOKEN}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch (cause) {
    const error = new Error(
      cause && cause.name === 'AbortError'
        ? 'Extractor timed out after 45s.'
        : 'Could not reach the extractor service.'
    );
    error.statusCode = 502;
    throw error;
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    const error = new Error('Extractor returned a non-JSON response.');
    error.statusCode = 502;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(body.error?.code || body.text || `Extractor returned ${response.status}.`);
    error.statusCode = response.status === 401 ? 502 : response.status;
    throw error;
  }

  const status = body.status || 'redirect';
  if (status === 'error') {
    const error = new Error(body.error?.code || 'Extractor could not resolve this URL.');
    error.statusCode = 422;
    throw error;
  }

  if (status === 'picker') {
    const first = Array.isArray(body.picker) ? body.picker[0] : null;
    if (!first || !first.url) {
      const error = new Error('Extractor returned an empty picker.');
      error.statusCode = 422;
      throw error;
    }
    return { downloadUrl: first.url, filename: body.filename || undefined };
  }

  if (!body.url) {
    const error = new Error('Extractor returned no download URL.');
    error.statusCode = 422;
    throw error;
  }

  return { downloadUrl: body.url, filename: body.filename || undefined };
}

export default async function handler(req, res) {
  if (ALLOWED_ORIGIN && req.headers.origin && req.headers.origin !== ALLOWED_ORIGIN) {
    json(res, 403, { error: 'Origin is not allowed to use the media bridge.' });
    return;
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method === 'GET') {
    json(res, 200, {
      configured: Boolean(EXTRACTOR_URL),
      provider: EXTRACTOR_URL ? 'cobalt' : null,
      note: EXTRACTOR_URL
        ? 'Bridge ready. YouTube/Vimeo/HLS jobs resolve through cobalt.'
        : 'Set MEDIA_EXTRACTOR_URL to a self-hosted cobalt instance.',
    });
    return;
  }

  if (req.method !== 'POST') {
    json(res, 405, { error: 'Use GET for status or POST to resolve a media URL.' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      json(res, 400, { error: 'Body must be JSON.' });
      return;
    }
  }
  if (!body || typeof body !== 'object') {
    json(res, 400, { error: 'Body must be JSON.' });
    return;
  }

  const url = typeof body.url === 'string' ? body.url.trim() : '';
  if (!url || url.length > MAX_URL_LENGTH || !/^https?:\/\//i.test(url)) {
    json(res, 400, { error: 'Provide an absolute http(s) media URL.' });
    return;
  }

  if (!EXTRACTOR_URL) {
    json(res, 503, {
      configured: false,
      error: 'Media bridge is offline: set MEDIA_EXTRACTOR_URL on Vercel.',
    });
    return;
  }

  try {
    const result = await resolveWithCobalt({
      url,
      quality: body.quality,
      mode: body.mode === 'audio' ? 'audio' : 'video',
    });
    json(res, 200, { configured: true, ...result });
  } catch (error) {
    json(res, error.statusCode || 500, {
      error: error.message || 'Extractor failed.',
      configured: true,
    });
  }
}

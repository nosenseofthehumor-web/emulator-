import { getActiveCode } from './sessionCode';
export type AutoStopPolicy = 'warm' | 'smart' | 'instant' | 'manual';
export type CloudBackendMode = 'auto' | 'actions' | 'codespaces';

export interface CodespaceStatusPayload {
  session?: string;
  ok: boolean;
  configured?: boolean;
  requiresKey?: boolean;
  backend?: 'actions' | 'codespaces';
  /** Set when Vercel pins BACKEND_MODE and overrode the request. */
  backendOverride?: 'actions' | 'codespaces';
  /** Live workflow step while booting, so the UI can show what is happening. */
  progress?: { step: string; label: string; done: number; total: number };
  action?: string;
  state?: string;
  runId?: number;
  retryAfterSec?: number;
  codespaceName?: string;
  defaultBridgeUrl?: string;
  stopToken?: string;
  machine?: string;
  message?: string;
}

const TAB_STORAGE_KEY = 'droidpocket_open_tabs_v1';
const AUTO_STOP_POLICY_KEY = 'droidpocket_autostop_policy_v1';
const CLOUD_BACKEND_MODE_KEY = 'droidpocket_cloud_backend_v1';
const STOP_TOKEN_KEY = 'droidpocket_stop_token_v1';
const TAB_TTL_MS = 18_000;

function getSavedStopToken(): string {
  try {
    return sessionStorage.getItem(STOP_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveStopToken(tok?: string): void {
  if (!tok) return;
  try {
    sessionStorage.setItem(STOP_TOKEN_KEY, tok);
  } catch {
    // Ignore
  }
}

export function loadCloudBackendMode(): CloudBackendMode {
  try {
    const raw = localStorage.getItem(CLOUD_BACKEND_MODE_KEY);
    if (raw === 'auto' || raw === 'actions' || raw === 'codespaces') return raw;
  } catch {
    // Ignore
  }
  return 'auto';
}

export function saveCloudBackendMode(mode: CloudBackendMode): void {
  try {
    localStorage.setItem(CLOUD_BACKEND_MODE_KEY, mode);
  } catch {
    // Ignore
  }
}

export function loadAutoStopPolicy(): AutoStopPolicy {
  try {
    const raw = localStorage.getItem(AUTO_STOP_POLICY_KEY);
    if (raw === 'warm' || raw === 'smart' || raw === 'instant' || raw === 'manual') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'warm';
}

export function saveAutoStopPolicy(policy: AutoStopPolicy): void {
  try {
    localStorage.setItem(AUTO_STOP_POLICY_KEY, policy);
  } catch {
    // Ignore storage errors
  }
}

const SESSION_ID_KEY = 'droidpocket_session_id_v1';

/** Session id returned by the API (a hash of the code) — safe to keep around. */
export function getSavedSessionId(): string {
  try {
    return (localStorage.getItem(SESSION_ID_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveSessionId(id: string): void {
  if (!id) return;
  try {
    localStorage.setItem(SESSION_ID_KEY, id);
  } catch {
    // Ignore
  }
}

function lifecycleUrl(
  action: 'status' | 'start' | 'stop',
  wakeKey: string,
  backend: CloudBackendMode = 'auto'
): string {
  const params = new URLSearchParams({ action, format: 'json', backend });
  const trimmed = wakeKey.trim();
  if (trimmed) params.set('key', trimmed);
  const stopTok = getSavedStopToken();
  if (action === 'stop' && stopTok) params.set('stop_sig', stopTok);
  // The code itself travels in an X-Session-Code header (never the URL, which
  // ends up in server logs). Only the *session id* — a hash it cannot be
  // reversed from — is passed here, and only so a stop can target one runner.
  const sessionId = getSavedSessionId();
  if (sessionId && (action === 'stop' || action === 'status')) params.set('session', sessionId);
  return `/api/codespace?${params.toString()}`;
}

export function buildStopWebhookUrl(
  wakeKey: string,
  backend: CloudBackendMode = 'auto'
): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  if (!origin.startsWith('https://')) return '';
  const params = new URLSearchParams({ format: 'json', backend });
  const trimmed = wakeKey.trim();
  if (trimmed) params.set('key', trimmed);
  const stopTok = getSavedStopToken();
  if (stopTok) params.set('stop_sig', stopTok);
  return `${origin}/api/stop?${params.toString()}`;
}

export async function callCodespaceApi(
  action: 'status' | 'start' | 'stop',
  wakeKey: string,
  backend: CloudBackendMode = 'auto'
): Promise<{ httpStatus: number; data: CodespaceStatusPayload }> {
  const res = await fetch(lifecycleUrl(action, wakeKey, backend), {
    method: action === 'status' ? 'GET' : 'POST',
    headers: {
      Accept: 'application/json',
      ...(wakeKey.trim() ? { 'X-Wake-Key': wakeKey.trim() } : {}),
      ...(getActiveCode() ? { 'X-Session-Code': getActiveCode() } : {}),
    },
    cache: 'no-store',
  });
  const text = await res.text().catch(() => '');
  let data: CodespaceStatusPayload = { ok: res.ok, message: text.slice(0, 240) };
  try {
    data = JSON.parse(text) as CodespaceStatusPayload;
  } catch {
    // Plain text fallback (e.g. static dev server without serverless API)
    if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html') || text.includes('import crypto')) {
      return {
        httpStatus: 404,
        data: { ok: false, configured: false, message: 'Serverless /api/codespace endpoint is only active when deployed to Vercel.' },
      };
    }
  }
  if (data.stopToken) saveStopToken(data.stopToken);
  if (data.session) saveSessionId(data.session);
  return { httpStatus: res.status, data };
}

/** Fires an unload-safe stop signal directly to Vercel when the browser tab closes. */
export function sendCodespaceStopBeacon(
  wakeKey: string,
  backend: CloudBackendMode = 'auto'
): void {
  const url = lifecycleUrl('stop', wakeKey, backend);
  const payload = JSON.stringify({
    action: 'stop',
    key: wakeKey.trim(),
    stop_sig: getSavedStopToken(),
    backend,
    session: getSavedSessionId(),
    code: getActiveCode(),
  });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon(url, blob)) return;
    }
  } catch {
    // Fall back to keepalive fetch
  }
  try {
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: payload,
      keepalive: true,
    });
  } catch {
    // Ignore unload errors
  }
}

function bridgeHttpBase(rawWsUrl: string): { baseUrl: string; token: string } | null {
  const trimmed = rawWsUrl.trim();
  if (!trimmed) return null;
  let httpStr = trimmed;
  if (httpStr.startsWith('wss://')) httpStr = `https://${httpStr.slice(6)}`;
  else if (httpStr.startsWith('ws://')) httpStr = `http://${httpStr.slice(5)}`;
  else if (!/^https?:\/\//i.test(httpStr)) httpStr = `https://${httpStr}`;
  try {
    const u = new URL(httpStr);
    const token = u.searchParams.get('token') || '';
    return { baseUrl: `${u.protocol}//${u.host}`, token };
  } catch {
    return null;
  }
}

/** Configures bridge.mjs inside the Codespace with the user's auto-stop policy & Vercel stop webhook. */
export async function syncBridgeLifecycle(
  rawWsUrl: string,
  wakeKey: string,
  policy: AutoStopPolicy,
  extra?: {
    action?: 'stop-now' | 'client-closing' | 'cancel-stop';
    graceSec?: number;
    backend?: CloudBackendMode;
  }
): Promise<void> {
  const parsed = bridgeHttpBase(rawWsUrl);
  if (!parsed) return;
  const target = new URL('/lifecycle', parsed.baseUrl);
  if (parsed.token) target.searchParams.set('token', parsed.token);

  const idleSec =
    policy === 'instant' ? 15 : policy === 'smart' ? 45 : 1800;
  const body = JSON.stringify({
    autoStopEnabled: policy !== 'manual',
    idleStopSec: idleSec,
    stopWebhookUrl: buildStopWebhookUrl(wakeKey, extra?.backend || loadCloudBackendMode()),
    ...extra,
  });

  if (extra?.action === 'client-closing' || extra?.action === 'stop-now') {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'application/json' });
        if (navigator.sendBeacon(target.toString(), blob)) return;
      }
    } catch {
      // Fall back to keepalive fetch
    }
  }

  try {
    await fetch(target.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: Boolean(extra?.action),
    });
  } catch {
    // Bridge may still be starting or already stopped
  }
}

function readOpenTabMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(TAB_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    const fresh: Record<string, number> = {};
    for (const [id, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && now - ts < TAB_TTL_MS) {
        fresh[id] = ts;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function writeOpenTabMap(map: Record<string, number>): void {
  try {
    localStorage.setItem(TAB_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Tracks sibling DroidPocket tabs + keyboard reload shortcuts synchronously so closing
 * the LAST tab triggers auto-stop while multi-tab browsing & F5/Ctrl+R reloads do not.
 */
export function mountTabLifecycleTracker(onLastTabClosed: () => void): () => void {
  const tabId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const siblings = new Set<string>();
  let reloadKeyPressedAt = 0;
  let disposed = false;

  const heartbeat = () => {
    const map = readOpenTabMap();
    map[tabId] = Date.now();
    writeOpenTabMap(map);
  };

  heartbeat();
  const hbTimer = setInterval(heartbeat, 6_000);

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('droidpocket_tabs_v1');
      bc.onmessage = (ev) => {
        const msg = ev.data as { type?: string; id?: string } | null;
        if (!msg || !msg.id || msg.id === tabId) return;
        if (msg.type === 'hello' || msg.type === 'alive') {
          siblings.add(msg.id);
          if (msg.type === 'hello') {
            bc?.postMessage({ type: 'alive', id: tabId });
          }
        } else if (msg.type === 'bye') {
          siblings.delete(msg.id);
        }
      };
      bc.postMessage({ type: 'hello', id: tabId });
    }
  } catch {
    bc = null;
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (
      e.key === 'F5' ||
      ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R'))
    ) {
      reloadKeyPressedAt = Date.now();
    }
  };

  const hasActiveSiblingTab = (): boolean => {
    if (siblings.size > 0) return true;
    const map = readOpenTabMap();
    return Object.keys(map).some((id) => id !== tabId);
  };

  let handledClose = false;
  const handlePageClose = () => {
    if (disposed || handledClose) return;
    handledClose = true;

    const map = readOpenTabMap();
    delete map[tabId];
    writeOpenTabMap(map);
    try {
      bc?.postMessage({ type: 'bye', id: tabId });
    } catch {
      // Ignore
    }

    // Skip auto-stop if user just hit F5 / Ctrl+R / Cmd+R
    if (Date.now() - reloadKeyPressedAt < 2500) return;
    // Skip auto-stop if another DroidPocket tab is still open
    if (hasActiveSiblingTab()) return;

    onLastTabClosed();
  };

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pagehide', handlePageClose);
  window.addEventListener('beforeunload', handlePageClose);

  return () => {
    disposed = true;
    clearInterval(hbTimer);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('pagehide', handlePageClose);
    window.removeEventListener('beforeunload', handlePageClose);
    const map = readOpenTabMap();
    delete map[tabId];
    writeOpenTabMap(map);
    try {
      bc?.postMessage({ type: 'bye', id: tabId });
      bc?.close();
    } catch {
      // Ignore
    }
  };
}

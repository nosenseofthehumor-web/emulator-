export function bridgeConnectionError(rawUrl: string, kind: 'timeout' | 'unreachable' | 'upgrade' | 'http', status?: number): string {
  let host = '';
  try { host = new URL(rawUrl).hostname.toLowerCase(); } catch { /* no URL in error */ }
  const codespaces = host.endsWith('.app.github.dev');
  const tailscale = host.endsWith('.ts.net');
  const prefix = kind === 'http' ? `Bridge check returned HTTP ${status}.`
    : kind === 'timeout' ? 'WebSocket connection timed out.'
    : kind === 'upgrade' ? 'HTTP responded, but the WebSocket connection failed.'
    : 'WebSocket failed and the browser could not complete the HTTP bridge check.';
  const auth = status === 401 || status === 403
    ? ' Check the bridge token and permitted website origin; an HTTP status alone does not identify the cause.' : '';
  if (codespaces) return `${prefix}${auth} Check that the Codespace is running and its bridge port is reachable. If this is a private forwarded port, check Codespaces port access. Browser CORS/TLS failures can produce the same symptom; private-port authentication is not confirmed.`;
  if (tailscale) return `${prefix}${auth} Check that the GitHub Actions/host runner and bridge are still running, and use the latest connection URL including its token. A stopped runner or stale Tailscale hostname is possible. Check Tailscale Serve/Funnel reachability and bridge origin permissions. This is not a Codespaces port URL; do not change Codespaces port visibility.`;
  return `${prefix}${auth} Check the running bridge, current connection URL/token, TLS/network reachability, WebSocket proxy support and permitted website origin. The browser cannot distinguish all network, CORS and authentication failures.`;
}

/** Bounded, read-only diagnosis; never forwards lifecycle hooks to the probe. */
export async function diagnoseBridgeFailure(wsUrl: string, fetcher: typeof fetch = fetch, timeoutMs = 3000): Promise<string> {
  const url = new URL(wsUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:'));
  url.searchParams.delete('stop_hook');
  url.hash = '';
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      fetcher(url.toString(), { mode: 'cors', credentials: 'omit', signal: controller.signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('Bridge check timed out')); }, timeoutMs);
      }),
    ]);
    return bridgeConnectionError(wsUrl, response.ok ? 'upgrade' : 'http', response.status);
  } catch { return bridgeConnectionError(wsUrl, 'unreachable'); }
  finally { if (timer) clearTimeout(timer); controller.abort(); }
}

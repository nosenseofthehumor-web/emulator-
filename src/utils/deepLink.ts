import { rememberLocalBridge } from './localBridge';

/**
 * The Windows launcher opens
 *   https://emulator-mocha.vercel.app/?bridge=ws://127.0.0.1:7860&token=abc123
 * so a double-click connects to the local emulator with no copy/paste.
 *
 * Runs before React mounts. Loopback launcher links are tab-local and do not
 * change cloud credentials; remote links retain the cloud session-code gate.
 */
export function consumeBridgeDeepLink(): void {
  if (typeof window === 'undefined') return;
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  const bridge = (url.searchParams.get('bridge') || '').trim();
  const token = (url.searchParams.get('token') || '').trim();
  if (!bridge) {
    // Still allow ?token= alone to fill in a token for an already-saved bridge.
    if (token) {
      try {
        localStorage.setItem('droidpocket_wake_key', token);
      } catch {
        // Ignore
      }
    }
    return;
  }

  let ws = bridge;
  if (ws.startsWith('https://')) ws = `wss://${ws.slice(8)}`;
  else if (ws.startsWith('http://')) ws = `ws://${ws.slice(7)}`;
  if (token && !/[?&]token=/.test(ws)) {
    ws += (ws.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}`;
  }

  // Never replace a cloud session's credentials with a Windows bridge token.
  if (!rememberLocalBridge(ws)) {
    try {
      localStorage.setItem('droidpocket_ws_url', ws);
      if (token) localStorage.setItem('droidpocket_wake_key', token);
      localStorage.setItem('droidpocket_cloud_backend_v1', 'auto');
    } catch {
      // Ignore storage errors
    }
  }

  // Drop the parameters so a refresh does not rewrite a URL the user changed.
  url.searchParams.delete('bridge');
  url.searchParams.delete('token');
  try {
    const clean = url.pathname + (url.search ? url.search : '') + url.hash;
    window.history.replaceState({}, '', clean);
  } catch {
    // Ignore
  }
}

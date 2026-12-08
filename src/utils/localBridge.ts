// Local launcher connections are per-tab and independent of cloud session codes.
const KEY = 'droidpocket_local_bridge_v1';
let current = '';

export function isLocalBridgeUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return ['ws:', 'wss:'].includes(url.protocol) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      !url.username && !url.password && Boolean(url.searchParams.get('token')?.trim());
  } catch { return false; }
}

export function rememberLocalBridge(value: string): boolean {
  if (!isLocalBridgeUrl(value)) return false;
  current = value;
  try { sessionStorage.setItem(KEY, value); } catch { /* in-memory still works */ }
  return true;
}

export function getLocalBridgeUrl(): string {
  if (current) return current;
  try {
    const saved = sessionStorage.getItem(KEY) || '';
    return isLocalBridgeUrl(saved) ? saved : '';
  } catch { return ''; }
}

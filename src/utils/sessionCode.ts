/**
 * Per-user session code.
 *
 * The code *is* the session: `/api/codespace` hashes it (with a server-side
 * seed) into a session id, and that id decides which GitHub Actions runner —
 * which private emulator — the user gets. Two people with different codes get
 * two different Android devices; nobody can join or stop someone else's.
 *
 * Storage rules:
 *  - the code itself is never persisted, only a SHA-256 verifier, so a reload
 *    asks for it again (the "enter your code to start Android" requirement);
 *  - the plaintext lives in memory for this page session only, because the API
 *    needs it to derive the session id.
 */

const VERIFIER_KEY = 'droidpocket_code_verifier_v1';
const SALT = 'droidpocket-code-v1:';

let activeCode = '';

export function getActiveCode(): string {
  return activeCode;
}

export function setActiveCode(code: string): void {
  activeCode = code.trim();
}

export function clearActiveCode(): void {
  activeCode = '';
}

export function hasStoredCode(): boolean {
  try {
    return Boolean(localStorage.getItem(VERIFIER_KEY));
  } catch {
    return false;
  }
}

async function digest(code: string): Promise<string> {
  const text = `${SALT}${code}`;
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (subtle) {
    const bytes = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback for non-secure contexts: still a verifier, just weaker.
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return `weak-${(hash >>> 0).toString(16)}`;
}

/** First-run: remember only the verifier, and keep the code in memory. */
export async function createCode(code: string): Promise<void> {
  const trimmed = code.trim();
  const verifier = await digest(trimmed);
  try {
    localStorage.setItem(VERIFIER_KEY, verifier);
  } catch {
    // Ignore storage errors; the session still works for this page load.
  }
  setActiveCode(trimmed);
}

/** Returns true when the entered code matches the stored verifier. */
export async function verifyCode(code: string): Promise<boolean> {
  const trimmed = code.trim();
  if (!trimmed) return false;
  let stored = '';
  try {
    stored = localStorage.getItem(VERIFIER_KEY) || '';
  } catch {
    stored = '';
  }
  // No verifier yet: this device has never set a code, so any code creates one.
  if (!stored) {
    await createCode(trimmed);
    return true;
  }
  const verifier = await digest(trimmed);
  if (verifier !== stored) return false;
  setActiveCode(trimmed);
  return true;
}

export function forgetCode(): void {
  clearActiveCode();
  try {
    localStorage.removeItem(VERIFIER_KEY);
  } catch {
    // Ignore
  }
}

export const MIN_CODE_LENGTH = 6;

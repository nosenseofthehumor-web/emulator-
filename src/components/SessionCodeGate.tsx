import React, { useState } from 'react';
import { KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import {
  MIN_CODE_LENGTH,
  createCode,
  forgetCode,
  hasStoredCode,
  verifyCode,
} from '../utils/sessionCode';

/**
 * Blocks the app until the user has a session code.
 *
 * First visit: create one. Later visits: type it in — the code selects which
 * runner (which private emulator) this browser gets, and only a hash of it is
 * kept on the device.
 */
export function SessionCodeGate({ onUnlocked }: { onUnlocked: (code: string) => void }) {
  const [mode, setMode] = useState<'unlock' | 'create'>(() =>
    hasStoredCode() ? 'unlock' : 'create'
  );
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const trimmed = code.trim();
    if (trimmed.length < MIN_CODE_LENGTH) {
      setError(`Use at least ${MIN_CODE_LENGTH} characters.`);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'create') {
        if (trimmed !== confirm.trim()) {
          setError('The two codes do not match.');
          return;
        }
        await createCode(trimmed);
        onUnlocked(trimmed);
        return;
      }
      const ok = await verifyCode(trimmed);
      if (!ok) {
        setError('That code does not match the one set on this device.');
        return;
      }
      onUnlocked(trimmed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/95 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl"
      >
        <div className="flex items-center gap-2 text-emerald-400">
          {mode === 'create' ? (
            <ShieldCheck className="w-5 h-5" />
          ) : (
            <KeyRound className="w-5 h-5" />
          )}
          <h2 className="text-sm font-semibold text-slate-100">
            {mode === 'create' ? 'Create your DroidPocket code' : 'Enter your code'}
          </h2>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          {mode === 'create' ? (
            <>
              Your code is your own emulator. It is hashed into a session id, so a different code
              gets a different Android device — your apps and sign-ins stay yours. Only a hash is
              stored on this device; you will type the code again next time.
            </>
          ) : (
            <>
              Unlock your session to start or reconnect to your Android. Anyone you give this code
              to can use the same emulator, so keep it to yourself.
            </>
          )}
        </p>

        <label className="mt-4 block text-[11px] font-medium text-slate-400" htmlFor="dp-code">
          Code
        </label>
        <input
          id="dp-code"
          type="password"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-emerald-600"
          placeholder={`at least ${MIN_CODE_LENGTH} characters`}
        />

        {mode === 'create' && (
          <>
            <label
              className="mt-3 block text-[11px] font-medium text-slate-400"
              htmlFor="dp-code-confirm"
            >
              Repeat code
            </label>
            <input
              id="dp-code-confirm"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-emerald-600"
              placeholder="repeat to confirm"
            />
          </>
        )}

        {error && <p className="mt-3 text-xs text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {mode === 'create' ? 'Create code & start' : 'Unlock'}
        </button>

        <div className="mt-3 flex items-center justify-between text-[11px]">
          <button
            type="button"
            className="text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline"
            onClick={() => {
              setMode(mode === 'create' ? 'unlock' : 'create');
              setError('');
              setConfirm('');
            }}
          >
            {mode === 'create' ? 'I already have a code' : 'Create a new session instead'}
          </button>
          {mode === 'create' && hasStoredCode() && (
            <button
              type="button"
              className="text-red-400 underline-offset-2 hover:underline"
              onClick={() => {
                forgetCode();
                setCode('');
                setConfirm('');
                setError('Old session forgotten. Set a new code.');
              }}
            >
              Forget this device
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

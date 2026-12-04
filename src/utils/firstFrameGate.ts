/** Metadata is not readiness: a session is live only after a successful draw. */
export function createFirstFrameGate(onError: (error: Error) => void) {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const ready = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  let state: 'starting' | 'running' | 'disposed' = 'starting';
  let failure: Error | undefined;
  let drawn = false;
  return {
    ready,
    drawn() {
      if (state !== 'starting' || failure) return;
      drawn = true;
      resolve();
    },
    fail(error: Error) {
      if (state === 'disposed' || failure) return;
      failure = error;
      if (state === 'starting') reject(error);
      else onError(error);
    },
    start() {
      if (failure) throw failure;
      if (state === 'disposed') throw new Error('Stream was disposed during startup.');
      if (!drawn) throw new Error('Stream has not drawn its first frame.');
      state = 'running';
    },
    dispose() { state = 'disposed'; },
  };
}

/** Bound an async operation and release resources if it finishes after abandonment. */
export function withDeadline<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
  signal?: AbortSignal,
  onLateResolve?: (value: T) => void | PromiseLike<void>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    };
    const fail = (reason: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(reason);
    };
    const abort = () => fail(signal?.reason ?? new Error('Operation cancelled'));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    else timer = setTimeout(() => fail(new Error(message)), ms);
    promise.then(
      (value) => {
        if (settled) {
          // Observe cleanup failures too: stale resources must not cause an
          // unhandled rejection after a timeout or an effect cleanup.
          void Promise.resolve().then(() => onLateResolve?.(value)).catch(() => undefined);
          return;
        }
        settled = true;
        cleanup();
        resolve(value);
      },
      fail,
    );
  });
}

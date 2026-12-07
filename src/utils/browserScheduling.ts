import type { PipelineProbe } from './pipelineProbe';

/** Passive 10 Hz heartbeat. Measures local scheduling delay, not remote latency. */
export function observeBrowserScheduling(probe: PipelineProbe, options: {
  now?: () => number;
  schedule?: (callback: () => void, ms: number) => unknown;
  cancel?: (id: unknown) => void;
  hidden?: () => boolean;
} = {}) {
  const now = options.now ?? (() => performance.now());
  const schedule = options.schedule ?? ((cb, ms) => setTimeout(cb, ms));
  const cancel = options.cancel ?? (id => clearTimeout(id as ReturnType<typeof setTimeout>));
  const hidden = options.hidden ?? (() => typeof document !== 'undefined' && document.hidden);
  let last = now(), stopped = false, wasHidden = hidden();
  let timer: unknown;
  const tick = () => {
    if (stopped) return;
    const at = now(), isHidden = hidden();
    if (!isHidden && !wasHidden) probe.add('browserDelayMs', Math.max(0, at - last - 100));
    last = at; wasHidden = isHidden;
    timer = schedule(tick, 100);
  };
  const visibility = () => { last = now(); wasHidden = hidden(); };
  const doc = !options.hidden && typeof document !== 'undefined' ? document : undefined;
  doc?.addEventListener('visibilitychange', visibility);
  timer = schedule(tick, 100);
  return () => { stopped = true; cancel(timer); doc?.removeEventListener('visibilitychange', visibility); };
}

import { withDeadline } from './asyncDeadline';

export interface PresentedSample {
  at: number;
  fps: number;
  rx: number;
  kbps: number;
  lagMs: number;
  w: number;
  h: number;
  skipped: number;
}

/** Read-only report: no gestures, CPU benchmarks, app actions or log dumps. */
export async function collectQuickStreamDiagnostics(
  shell: (command: string) => Promise<string>,
  header: string[],
  samples: PresentedSample[],
  now: number,
  timeoutMs = 3000,
): Promise<string> {
  const lines = ['Quick stream report · read-only · no motion/CPU stress test', ...header];
  const recent = samples.filter(s => now - s.at >= 0 && now - s.at <= 15000);
  const last = recent.at(-1);
  if (last) {
    const mean = (field: 'fps' | 'rx' | 'kbps') => Math.round(recent.reduce((sum, s) => sum + s[field], 0) / recent.length);
    lines.push(`presented: ${last.fps} fps · ${last.w}x${last.h} · ${last.kbps} kbps · ${last.rx} pkt/s · skipped ${last.skipped} · sample age ${Math.round(now - last.at)} ms`);
    lines.push(`recent: ${recent.length} samples within 15s · mean ${mean('fps')} fps · min ${Math.min(...recent.map(s => s.fps))} / max ${Math.max(...recent.map(s => s.fps))} fps · mean ${mean('kbps')} kbps / ${mean('rx')} pkt/s`);
    lines.push(last.rx > 0 ? `arrival drift: ${Math.round(last.lagMs)} ms (not end-to-end latency)`
      : `arrival drift: unavailable without new packets (last value ${Math.round(last.lagMs)} ms may be stale); idle screen or stalled delivery, not distinguished`);
  } else lines.push('presented: no fresh video samples within 15s');
  for (const command of ['wm size', 'wm density']) {
    try {
      const result = await withDeadline(shell(command), timeoutMs, 'timed out');
      lines.push(`${command}: ${result.trim().replace(/\s*\n\s*/g, ' | ') || '(empty)'}`);
    } catch (error) {
      lines.push(`${command}: <${error instanceof Error ? error.message : String(error)}>`);
    }
  }
  lines.push('Compare the same scrolling scene with one visible viewer. Static screens may legitimately send no frames.');
  return lines.join('\n');
}

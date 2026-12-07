import type { PipelineSample, TimingSummary } from './pipelineProbe';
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
  pipeline?: PipelineSample;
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
    if (last.pipeline) {
      const p = last.pipeline;
      lines.push(`presentation: ${p.presentation ?? 'live'} · state ${p.playoutState ?? (p.bufferMs ? 'buffered' : 'live')} · target buffer ${p.bufferMs ?? 0} ms · queued decoded frames ${p.bufferedFrames ?? 0}/6 · clock resyncs ${p.resyncs ?? 0} session total / ${p.resyncsInSample ?? 0} in last sample`);
      const timing = (v: TimingSummary) => `${v.mean}/${v.p95}/${v.max}`;
      lines.push(`pipeline: ${p.decoder} preference (not proof of hardware decoding) · ${p.decoded} decoded frames in last sample · ${p.coalesced} coalesced before paint · decode submission queue ${p.queueNow} / peak ${p.queuePeak} (bound 3)`);
      lines.push('timings: mean/p95/max ms · last sample only · zero means no observations or sub-ms');
      lines.push(`source PTS gap: ${timing(p.sourceGap)} · browser input gap: ${timing(p.inputGap)}`);
      lines.push(`decode submit→output: ${timing(p.decodeMs)} · submission backpressure: ${timing(p.decodeWaitMs)} · decoder output gap: ${timing(p.outputGap)}`);
      lines.push(`canvas wait (includes configured playback buffer): ${timing(p.presentWaitMs)} · draw submission cost: ${timing(p.drawMs)} · presented gap: ${timing(p.presentGap)}`);
      lines.push(`browser scheduling delay (100 ms heartbeat): ${timing(p.browserDelayMs)} ms · includes local JS/OS scheduling, not remote latency`);
      lines.push('scope: browser input is after ADB demux and may include local backpressure; draw cost is not GPU completion; source gaps are encoder timestamps, not app-produced FPS');
      const stages = recent.flatMap(s => s.pipeline ? [s.pipeline] : []);
      const worst = (key: 'sourceGap' | 'inputGap' | 'decodeMs' | 'outputGap' | 'presentWaitMs' | 'presentGap' | 'browserDelayMs') => Math.max(...stages.map(s => s[key].max));
      lines.push(`recent stage maxima (ms): source gap ${worst('sourceGap')} · input gap ${worst('inputGap')} · decode ${worst('decodeMs')} · output gap ${worst('outputGap')} · canvas wait ${worst('presentWaitMs')} · presented gap ${worst('presentGap')} · browser scheduling ${worst('browserDelayMs')}`);
    }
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

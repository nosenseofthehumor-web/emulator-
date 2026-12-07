import type { PlayoutClock } from './playoutClock';

/** Bounded AudioBuffer scheduling on the same guest-PTS mapping as video. */
export class AudioPlayout {
  private nextTime = 0;
  private stopped = false;
  private sources = new Set<AudioBufferSourceNode>();
  private readonly removeReset?: () => void;
  constructor(
    private readonly context: AudioContext,
    private readonly destination: AudioNode,
    private readonly clock?: PlayoutClock,
    private readonly now = () => performance.now(),
  ) { this.removeReset = clock?.onReset(() => this.clear()); }

  clear() {
    this.nextTime = 0;
    for (const source of this.sources) {
      try { source.stop(); } catch { /* source already ended */ }
      source.disconnect();
    }
    this.sources.clear();
  }
  schedule(buffer: AudioBuffer, ptsUs?: number) {
    if (this.stopped) return;
    const buffered = this.clock?.isBuffered() ?? false;
    const due = buffered ? this.clock!.target(ptsUs, 'audio') : undefined;
    const now = this.context.currentTime;
    let target: number;
    if (due !== undefined) {
      const outputLatency = Math.min(0.1, Math.max(0, this.context.outputLatency || this.context.baseLatency || 0));
      target = now + (due - this.now()) / 1000 - outputLatency;
      if (target + buffer.duration < now - 0.03) return;
      if (this.nextTime && Math.abs(target - this.nextTime) < 0.012) target = this.nextTime;
      if (this.nextTime && target < this.nextTime - 0.03) return;
      target = Math.max(now, target);
    } else {
      if (this.nextTime < now + 0.015) this.nextTime = now + 0.045;
      target = this.nextTime;
    }
    if (target > now + 0.45 || this.sources.size >= 32) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.destination);
    source.onended = () => { this.sources.delete(source); source.disconnect(); };
    this.sources.add(source);
    try { source.start(target); }
    catch { this.sources.delete(source); source.disconnect(); return; }
    this.nextTime = target + buffer.duration;
  }
  dispose() { this.stopped = true; this.removeReset?.(); this.clear(); }
}

export type PresentationMode = 'live' | 'playback';

/** One mapping from guest microsecond PTS to browser wall time for audio/video. */
export class PlayoutClock {
  readonly bufferMs = 120;
  private anchor?: { pts: number; at: number };
  private held = false;
  private interactiveUntil = 0;
  private buffered = false;
  private listeners = new Set<() => void>();
  resyncs = 0;
  constructor(public mode: PresentationMode = 'live', private readonly now = () => performance.now()) {}

  onReset(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  reset() {
    this.anchor = undefined;
    for (const listener of this.listeners) listener();
  }
  setMode(mode: PresentationMode) {
    if (mode === this.mode) return;
    this.mode = mode; this.refresh();
  }
  interact(active: boolean) {
    this.held = active;
    this.interactiveUntil = this.now() + 400;
    this.refresh();
  }
  private refresh() {
    const buffered = this.mode === 'playback' && !this.held && this.now() >= this.interactiveUntil;
    if (buffered !== this.buffered) { this.buffered = buffered; this.reset(); }
    return buffered;
  }
  isBuffered() { return this.refresh(); }
  target(ptsUs?: number, track: 'video' | 'audio' = 'video') {
    const now = this.now();
    if (!this.refresh()) return now;
    // Raw PCM/old servers may lack timestamps. Delay by arrival in that case;
    // do not pretend unrelated synthetic audio timestamps share the video epoch.
    if (ptsUs === undefined || !Number.isSafeInteger(ptsUs)) return now + this.bufferMs;
    this.anchor ??= { pts: ptsUs, at: now + this.bufferMs };
    let due = this.anchor.at + (ptsUs - this.anchor.pts) / 1000;
    if (track === 'video' && (due < now - 150 || due > now + 400)) {
      this.resyncs++;
      this.reset();
      this.anchor = { pts: ptsUs, at: now + this.bufferMs };
      due = this.anchor.at;
    }
    return due;
  }
  dispose() { this.listeners.clear(); this.anchor = undefined; }
}

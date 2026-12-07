export type PresentationMode = 'live' | 'playback';

/** One mapping from guest microsecond PTS to browser wall time for audio/video. */
export class PlayoutClock {
  readonly bufferMs = 120;
  private anchor?: { pts: number; at: number };
  private held = false;
  private interactiveUntil = 0;
  private buffered = false;
  private recovering = false;
  private stableSince?: number;
  private lastVideo?: { at: number; pts?: number };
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
    this.mode = mode;
    this.recovering = false; this.stableSince = undefined; this.lastVideo = undefined;
    this.refresh();
  }
  interact(active: boolean) {
    this.held = active;
    this.interactiveUntil = this.now() + 400;
    this.refresh();
  }
  private refresh() {
    const buffered = this.mode === 'playback' && !this.held && this.now() >= this.interactiveUntil && !this.recovering;
    if (buffered !== this.buffered) { this.buffered = buffered; this.reset(); }
    return buffered;
  }
  isBuffered() { return this.refresh(); }
  state(): 'live' | 'buffered' | 'touch' | 'recovering' {
    this.refresh();
    if (this.mode === 'live') return 'live';
    if (this.held || this.now() < this.interactiveUntil) return 'touch';
    return this.recovering ? 'recovering' : 'buffered';
  }
  private recover() {
    this.stableSince = undefined;
    if (this.recovering) return;
    this.recovering = true;
    this.resyncs++;
    this.buffered = false;
    this.reset();
  }
  /** Fail open to live on unstable delivery, then require 1s of healthy arrivals. */
  observeVideo(pts?: number) {
    const at = this.now(), previous = this.lastVideo;
    this.lastVideo = { at, pts };
    if (this.mode !== 'playback' || !previous) return;
    const gap = at - previous.at;
    const sourceGap = pts !== undefined && previous.pts !== undefined ? (pts - previous.pts) / 1000 : undefined;
    const unstable = gap > 250 || (sourceGap !== undefined && (sourceGap < 0 || Math.abs(gap - sourceGap) > 120));
    if (unstable) { this.recover(); return; }
    if (this.recovering) {
      this.stableSince ??= at;
      if (at - this.stableSince >= 1000) {
        this.recovering = false; this.stableSince = undefined;
        this.refresh();
      }
    }
  }
  target(ptsUs?: number, track: 'video' | 'audio' = 'video') {
    const now = this.now();
    if (!this.refresh()) return now;
    // Raw PCM/old servers may lack timestamps. Delay by arrival in that case;
    // do not pretend unrelated synthetic audio timestamps share the video epoch.
    if (ptsUs === undefined || !Number.isSafeInteger(ptsUs)) return now + this.bufferMs;
    this.anchor ??= { pts: ptsUs, at: now + this.bufferMs };
    let due = this.anchor.at + (ptsUs - this.anchor.pts) / 1000;
    if (track === 'video' && (due < now - 150 || due > now + 400)) {
      // Do not add another 120ms after a delivery hole or repeatedly clear a
      // rebuilding buffer. Present live until video arrivals recover.
      this.recover();
      due = now;
    }
    return due;
  }
  dispose() { this.listeners.clear(); this.anchor = undefined; }
}

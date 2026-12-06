export interface DisplayPanel { size: string; density: string }

/** Match the display's physical pixels, bounded to a 1080x1920 Android panel. */
export function displayPanel(width: number, height: number, dpr = 1, fullHd = false): DisplayPanel {
  if (fullHd) return { size: '1080x1920', density: '480' };
  const valid = (value: number, fallback: number) => Number.isFinite(value) && value > 0 ? value : fallback;
  const ratio = Math.min(3, Math.max(1, valid(dpr, 1)));
  const short = Math.min(valid(width, 1920), valid(height, 1080)) * ratio;
  const long = Math.max(valid(width, 1920), valid(height, 1080)) * ratio;
  const scale = Math.min(1, 1080 / short, 1920 / long);
  const align = (value: number) => Math.max(8, Math.floor(value / 8) * 8);
  const w = align(short * scale);
  const h = align(long * scale);
  return { size: `${w}x${h}`, density: String(Math.max(160, Math.min(480, Math.round(w / 360 * 160)))) };
}

/** Bounded runtime reconnects, reset only by 30s of genuinely rendered video. */
export class StreamRecovery {
  private failures = 0;
  private healthySince: number | null = null;
  frame(now: number, rendered: boolean) {
    if (!rendered) { this.healthySince = null; return; }
    this.healthySince ??= now;
    if (now - this.healthySince >= 30_000) this.failures = 0;
  }
  nextDelay(): number | null {
    this.healthySince = null;
    return [1000, 3000, 8000][this.failures++] ?? null;
  }
}

/** Idle Android sends no frames: require received video before declaring a decoder stall. */
export class DecodeHealth {
  private lastFrame: number;
  private packets = 0;
  private receivingSince: number | null = null;
  constructor(now: number) { this.lastFrame = now; }
  sample(now: number, fps: number, rx: number, visible: boolean): boolean {
    if (!visible || fps > 0 || rx <= 0) {
      this.lastFrame = now;
      this.packets = 0;
      this.receivingSince = null;
      return false;
    }
    this.receivingSince ??= now;
    this.packets += rx;
    return now - Math.max(this.lastFrame, this.receivingSince) >= 8000 && this.packets >= 8;
  }
}

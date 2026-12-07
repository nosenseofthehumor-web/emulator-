export interface PresentationTiming { at: number; waitMs: number; drawMs: number }

interface Closable { close(): void }
export interface PaintScheduler {
  request(callback: FrameRequestCallback): number;
  cancel(id: number): void;
}

/** Own at most one decoded frame; present the newest on the next display tick. */
export class FramePresenter<T extends Closable> {
  framesPresented = 0;
  framesCoalesced = 0;
  private pendingAt = 0;
  private pending: T | null = null;
  private scheduled: number | null = null;
  private disposed = false;

  constructor(
    private readonly paint: (frame: T) => void,
    private readonly onPresented: (timing: PresentationTiming) => void = () => {},
    private readonly onError: (error: unknown) => void = () => {},
    private readonly scheduler: PaintScheduler = {
      request: (callback) => requestAnimationFrame(callback),
      cancel: (id) => cancelAnimationFrame(id),
    },
    private readonly onCoalesced: () => void = () => {},
  ) {}

  /** Ownership transfers to the presenter, including when already disposed. */
  push(frame: T) {
    if (this.disposed) { frame.close(); return; }
    if (this.pending) {
      this.pending.close();
      this.framesCoalesced++;
      this.onCoalesced();
    }
    this.pending = frame;
    this.pendingAt = performance.now();
    if (this.scheduled === null) this.scheduled = this.scheduler.request(this.present);
  }

  clear() {
    if (this.scheduled !== null) this.scheduler.cancel(this.scheduled);
    this.scheduled = null;
    this.pending?.close();
    this.pending = null;
  }

  dispose() { this.disposed = true; this.clear(); }

  private present = () => {
    this.scheduled = null;
    const frame = this.pending;
    this.pending = null;
    if (!frame) return;
    try {
      if (this.disposed) return;
      const paintAt = performance.now();
      this.paint(frame);
      this.framesPresented++;
      this.onPresented({ at: paintAt, waitMs: paintAt - this.pendingAt, drawMs: performance.now() - paintAt });
    } catch (error) {
      this.dispose();
      this.onError(error);
    } finally { frame.close(); }
  };
}

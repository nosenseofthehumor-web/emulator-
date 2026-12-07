import type { PaintScheduler, PresentationTiming } from './framePresenter';

interface Closable { close(): void }
/** Bounded decoded-frame jitter buffer. Never queues/reorders compressed packets. */
export class PlaybackPresenter<T extends Closable> {
  framesPresented = 0;
  framesCoalesced = 0;
  private queue: Array<{ frame: T; due: number; arrived: number }> = [];
  private scheduled: number | null = null;
  private disposed = false;
  get queued() { return this.queue.length; }
  constructor(
    private readonly paint: (frame: T) => void,
    private readonly onPresented: (timing: PresentationTiming) => void = () => {},
    private readonly onError: (error: unknown) => void = () => {},
    private readonly onDrop: () => void = () => {},
    private readonly scheduler: PaintScheduler = { request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) },
    private readonly now = () => performance.now(),
  ) {}
  push(frame: T, due: number) {
    if (this.disposed) { frame.close(); return; }
    this.queue.push({ frame, due, arrived: this.now() });
    // B-frame outputs may be reordered; only decoded frames are sorted here.
    this.queue.sort((a, b) => a.due - b.due);
    while (this.queue.length > 6 || (this.queue.length > 1 && this.queue.at(-1)!.due - this.queue[0].due > 250)) this.dropFirst();
    this.schedule();
  }
  private dropFirst() {
    this.queue.shift()!.frame.close(); this.framesCoalesced++; this.onDrop();
  }
  private schedule() {
    if (this.queue.length && this.scheduled === null) this.scheduled = this.scheduler.request(this.present);
  }
  clear() {
    if (this.scheduled !== null) this.scheduler.cancel(this.scheduled);
    this.scheduled = null;
    while (this.queue.length) this.dropFirst();
  }
  dispose() { this.disposed = true; this.clear(); }
  private present = () => {
    this.scheduled = null;
    if (this.disposed || !this.queue.length) return;
    const now = this.now();
    // At most one paint per display tick. Skip expired history, never replay
    // a burst after a blocked main thread or an upstream delivery stall.
    while (this.queue.length > 1 && this.queue[1].due <= now) this.dropFirst();
    if (this.queue[0].due <= now) {
      const item = this.queue.shift()!;
      try {
        this.paint(item.frame); this.framesPresented++;
        this.onPresented({ at: now, waitMs: now - item.arrived, drawMs: this.now() - now });
      } catch (error) { this.dispose(); this.onError(error); }
      finally { item.frame.close(); }
    }
    this.schedule();
  };
}

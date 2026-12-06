export interface TouchPoint { x: number; y: number }
export interface TouchSample extends TouchPoint { action: 'down' | 'move' | 'up' | 'cancel' }

/** One outstanding write. Coalesce only adjacent moves, never gesture boundaries. */
export class TouchQueue {
  private pending: TouchSample[] = [];
  private writing = false;
  private disposed = false;
  constructor(
    private readonly write: (sample: TouchSample) => Promise<void>,
    private readonly onError: (error: unknown) => void = () => {},
  ) {}

  push(sample: TouchSample) {
    if (this.disposed) return;
    const tail = this.pending[this.pending.length - 1];
    if (sample.action === 'move' && tail?.action === 'move') {
      this.pending[this.pending.length - 1] = sample;
    } else {
      this.pending.push(sample);
    }
    void this.drain();
  }

  dispose() { this.disposed = true; this.pending = []; }

  private async drain() {
    if (this.writing || this.disposed) return;
    this.writing = true;
    try {
      while (!this.disposed && this.pending.length) {
        await this.write(this.pending.shift()!);
      }
    } catch (error) {
      // A failed Down must not be followed by orphaned moves or a later gesture.
      this.dispose();
      this.onError(error);
    } finally {
      this.writing = false;
    }
  }
}

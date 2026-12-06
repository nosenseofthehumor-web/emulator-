/** Packet-arrival drift relative to the encoder clock, not absolute latency. */
export class StreamClock {
  private origin: { pts: bigint; at: number } | null = null;
  private previousPts: bigint | null = null;
  private lag = 0;

  reset() { this.origin = null; this.previousPts = null; this.lag = 0; }

  observe(pts: bigint, arrivedAt: number): number {
    // Rotation/reset may restart encoder PTS. Comparing a new timeline to the
    // old origin produces fictitious seconds of lag and a downgrade cascade.
    if (!this.origin || (this.previousPts !== null && pts < this.previousPts)) {
      this.origin = { pts, at: arrivedAt };
      this.lag = 0;
    }
    this.previousPts = pts;
    const drift = arrivedAt - this.origin.at - Number(pts - this.origin.pts) / 1000;
    if (drift < 0) {
      // Use the fastest observed arrival as the baseline rather than letting a
      // slow first packet permanently hide later queueing.
      this.origin = { pts, at: arrivedAt };
      this.lag = 0;
    } else this.lag = this.lag * 0.8 + drift * 0.2;
    return this.lag;
  }
}

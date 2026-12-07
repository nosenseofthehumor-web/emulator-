export interface TimingSummary { mean: number; p95: number; max: number }
export interface PipelineSample {
  inputGap: TimingSummary;
  sourceGap: TimingSummary;
  decodeMs: TimingSummary;
  decodeWaitMs: TimingSummary;
  outputGap: TimingSummary;
  presentGap: TimingSummary;
  presentWaitMs: TimingSummary;
  drawMs: TimingSummary;
  browserDelayMs: TimingSummary;
  presentation?: 'live' | 'playback';
  bufferMs?: number;
  bufferedFrames?: number;
  resyncs?: number;
  resyncsInSample?: number;
  playoutState?: 'live' | 'buffered' | 'touch' | 'recovering';
  decoded: number;
  coalesced: number;
  queuePeak: number;
  queueNow: number;
  decoder: HardwareAcceleration;
}

type Timing = 'inputGap' | 'sourceGap' | 'decodeMs' | 'decodeWaitMs' | 'outputGap' | 'presentGap' | 'presentWaitMs' | 'drawMs' | 'browserDelayMs';
const keys: Timing[] = ['inputGap', 'sourceGap', 'decodeMs', 'decodeWaitMs', 'outputGap', 'presentGap', 'presentWaitMs', 'drawMs', 'browserDelayMs'];

/** Bounded, local timing only. No timer, observer, network request or stress test. */
export class PipelineProbe {
  private values = Object.fromEntries(keys.map(k => [k, []])) as unknown as Record<Timing, number[]>;
  private lastInput?: number;
  private lastPts?: bigint;
  private lastOutput?: number;
  private lastPresent?: number;
  private decoded = 0;
  private coalesced = 0;
  private queuePeak = 0;
  add(key: Timing, value: number) {
    if (!Number.isFinite(value) || value < 0) return;
    const list = this.values[key];
    if (list.length === 120) list.shift();
    list.push(value);
  }
  input(at: number, pts?: bigint) {
    if (this.lastInput !== undefined) this.add('inputGap', at - this.lastInput);
    if (pts !== undefined && this.lastPts !== undefined && pts > this.lastPts) this.add('sourceGap', Number(pts - this.lastPts) / 1000);
    this.lastInput = at;
    this.lastPts = pts;
  }
  output(at: number, submittedAt?: number) {
    this.decoded++;
    if (this.lastOutput !== undefined) this.add('outputGap', at - this.lastOutput);
    if (submittedAt !== undefined) this.add('decodeMs', at - submittedAt);
    this.lastOutput = at;
  }
  present(at: number, wait: number, draw: number) {
    if (this.lastPresent !== undefined) this.add('presentGap', at - this.lastPresent);
    this.add('presentWaitMs', wait);
    this.add('drawMs', draw);
    this.lastPresent = at;
  }
  coalesce() { this.coalesced++; }
  queue(depth: number) { this.queuePeak = Math.max(this.queuePeak, depth); }
  resetSource() { this.lastPts = undefined; }
  clearWindow() {
    for (const key of keys) this.values[key] = [];
    this.decoded = this.coalesced = this.queuePeak = 0;
    this.lastInput = this.lastOutput = this.lastPresent = undefined;
    this.lastPts = undefined;
  }
  sample(queueNow: number, decoder: HardwareAcceleration): PipelineSample {
    const summarize = (list: number[]): TimingSummary => {
      if (!list.length) return { mean: 0, p95: 0, max: 0 };
      const sorted = [...list].sort((a, b) => a - b);
      return {
        mean: Math.round(list.reduce((a, b) => a + b, 0) / list.length * 10) / 10,
        p95: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1] * 10) / 10,
        max: Math.round(sorted.at(-1)! * 10) / 10,
      };
    };
    const timings = Object.fromEntries(keys.map(key => [key, summarize(this.values[key])])) as Record<Timing, TimingSummary>;
    const result = { ...timings, decoded: this.decoded, coalesced: this.coalesced, queuePeak: this.queuePeak, queueNow, decoder };
    for (const key of keys) this.values[key] = [];
    this.decoded = this.coalesced = 0;
    this.queuePeak = queueNow;
    return result;
  }
}

import { FramePresenter, type PaintScheduler, type PresentationTiming } from './framePresenter';

import { PlaybackPresenter } from './playbackPresenter';
import type { PlayoutClock } from './playoutClock';

/** Direct VideoFrame drawing: live latest-frame, or optional bounded PTS pacing. */
export class CanvasVideoRenderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly presenter: FramePresenter<VideoFrame>;
  private readonly playback: PlaybackPresenter<VideoFrame>;
  private readonly clock?: PlayoutClock;
  private readonly removeReset?: () => void;
  get bufferedFrames() { return this.playback.queued; }
  get framesPresented() { return this.presenter.framesPresented + this.playback.framesPresented; }
  get framesCoalesced() { return this.presenter.framesCoalesced + this.playback.framesCoalesced; }

  constructor(private readonly canvas: HTMLCanvasElement, options: {
    onPresented?: (timing: PresentationTiming) => void;
    onCoalesced?: () => void;
    onError?: (error: unknown) => void;
    scheduler?: PaintScheduler;
    clock?: PlayoutClock;
    now?: () => number;
  } = {}) {
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) throw new Error('Unable to create the video display canvas.');
    this.context = context;
    context.imageSmoothingEnabled = true;
    this.clock = options.clock;
    const paint = (frame: VideoFrame) => {
      this.setSize(frame.displayWidth, frame.displayHeight);
      this.context.drawImage(frame, 0, 0);
    };
    this.presenter = new FramePresenter(paint, options.onPresented, options.onError, options.scheduler, options.onCoalesced);
    this.playback = new PlaybackPresenter(paint, options.onPresented, options.onError, options.onCoalesced, options.scheduler, options.now);
    this.removeReset = this.clock?.onReset(() => { this.presenter.clear(); this.playback.clear(); });
  }

  setSize(width: number, height: number) {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  draw(frame: VideoFrame, sourcePtsUs?: number) {
    // The decoder owns/closes the original. A cheap clone lets the display
    // coalesce output without retaining a growing queue of native frames.
    this.clock?.observeVideo(sourcePtsUs);
    if (this.clock?.isBuffered()) {
      const due = this.clock.target(sourcePtsUs);
      if (this.clock.isBuffered()) this.playback.push(frame.clone(), due);
      else this.presenter.push(frame.clone());
    } else this.presenter.push(frame.clone());
  }

  reset() { this.presenter.clear(); this.playback.clear(); this.clock?.reset(); }

  dispose() { this.removeReset?.(); this.presenter.dispose(); this.playback.dispose(); }
}

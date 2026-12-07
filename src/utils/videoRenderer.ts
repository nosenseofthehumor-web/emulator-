import { FramePresenter, type PaintScheduler, type PresentationTiming } from './framePresenter';

/** Direct VideoFrame drawing, bounded to one latest frame per display refresh. */
export class CanvasVideoRenderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly presenter: FramePresenter<VideoFrame>;
  get framesPresented() { return this.presenter.framesPresented; }
  get framesCoalesced() { return this.presenter.framesCoalesced; }

  constructor(private readonly canvas: HTMLCanvasElement, options: {
    onPresented?: (timing: PresentationTiming) => void;
    onCoalesced?: () => void;
    onError?: (error: unknown) => void;
    scheduler?: PaintScheduler;
  } = {}) {
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) throw new Error('Unable to create the video display canvas.');
    this.context = context;
    context.imageSmoothingEnabled = true;
    this.presenter = new FramePresenter((frame) => {
      this.setSize(frame.displayWidth, frame.displayHeight);
      this.context.drawImage(frame, 0, 0);
    }, options.onPresented, options.onError, options.scheduler, options.onCoalesced);
  }

  setSize(width: number, height: number) {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  draw(frame: VideoFrame) {
    // The decoder owns/closes the original. A cheap clone lets the display
    // coalesce output without retaining a growing queue of native frames.
    this.presenter.push(frame.clone());
  }

  dispose() { this.presenter.dispose(); }
}

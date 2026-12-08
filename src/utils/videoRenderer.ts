import { FramePresenter, type PaintScheduler } from './framePresenter';

/** Direct VideoFrame drawing, bounded to the latest frame per display refresh. */
export class CanvasVideoRenderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly presenter: FramePresenter<VideoFrame>;
  get framesPresented() { return this.presenter.framesPresented; }
  get framesCoalesced() { return this.presenter.framesCoalesced; }

  constructor(private readonly canvas: HTMLCanvasElement, options: {
    onPresented?: () => void;
    onError?: (error: unknown) => void;
    scheduler?: PaintScheduler;
  } = {}) {
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) throw new Error('Unable to create the video display canvas.');
    this.context = context;
    context.imageSmoothingEnabled = true;
    const paint = (frame: VideoFrame) => {
      this.setSize(frame.displayWidth, frame.displayHeight);
      this.context.drawImage(frame, 0, 0);
    };
    this.presenter = new FramePresenter(paint, options.onPresented, options.onError, options.scheduler);
  }

  setSize(width: number, height: number) {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  draw(frame: VideoFrame) {
    this.presenter.push(frame.clone());
  }

  reset() { this.presenter.clear(); }

  dispose() { this.presenter.dispose(); }
}

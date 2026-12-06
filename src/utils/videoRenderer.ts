/**
 * Draw decoded VideoFrames directly. No extra bitmap conversion, preserved
 * WebGL backbuffer, or per-start WebGL capability-probe contexts are needed.
 * A canvas keeps its context type for life; all attempts use the same type.
 */
export class CanvasVideoRenderer {
  private readonly context: CanvasRenderingContext2D;
  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) throw new Error('Unable to create the video display canvas.');
    this.context = context;
    context.imageSmoothingEnabled = true;
  }

  setSize(width: number, height: number) {
    // Assigning either dimension clears the canvas and resets context state.
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  draw(frame: VideoFrame) {
    this.context.drawImage(frame, 0, 0);
  }
}

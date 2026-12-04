/**
 * Decides when the stream should move to a cheaper or sharper preset.
 *
 * The hard part is that a low frame rate alone proves nothing: scrcpy only
 * produces frames when the screen changes, so an idle home screen "runs at
 * 10 fps" on a perfectly healthy pipeline. Judging fps on an idle screen is what
 * made the old auto-downgrade fire for no reason — and then never re-arm.
 *
 * So the governor only trusts signals that do not depend on how busy the screen
 * is, plus fps measured while the user is actively dragging:
 *
 *  1. lag growth   - arrival drifting later than the encoder's own timestamps
 *                    means packets are queueing in the tunnel (link-bound).
 *  2. browser skip - the decoder is throwing frames away (browser-bound).
 *  3. drag fps     - fps while a finger is dragging, which forces a redraw and
 *                    so probes the pipeline rather than the content. Video
 *                    playback is excluded on purpose: its frame rate is the
 *                    video's, not ours. Only a *collapse* counts here (see
 *                    HARD_FPS_COLLAPSE): on the cloud runner the pipeline tops
 *                    out near 28 fps whatever the resolution, so a marginal
 *                    reading is the machine's ceiling, not a reason to blur.
 *
 * It moves one rung at a time, waits for a new session to settle, and remembers
 * a ceiling so a rung that already failed is not re-probed every few seconds.
 */

export interface GovernorSample {
  /** Frames decoded in the last second. */
  fps: number;
  /** Video packets received in the last second. */
  rx: number;
  /** Frames the browser decoder discarded in the last second. */
  skipped: number;
  /** Smoothed arrival-vs-encoder-clock drift, ms. */
  lagMs: number;
  /**
   * True when the user dragged a finger for most of this one-second window.
   *
   * Deliberately *not* "the screen changed": a drag forces the app to redraw and
   * therefore drives the pipeline at its own limit, but video playing at 25 fps
   * makes the stream report 25 fps while the pipeline is perfectly healthy. Using
   * the video's rate as evidence is how this governor previously talked itself
   * down to Eco and stayed there.
   */
  dragging: boolean;
  /** Monotonic time, ms. */
  nowMs: number;
}

export type GovernorDecision =
  | { action: 'hold' }
  | { action: 'down'; reason: string }
  | { action: 'up'; reason: string };

export interface GovernorOptions {
  /** Number of rungs in the ladder (0 = cheapest). */
  rungs: number;
  /** Frame rate treated as "smooth enough" — the floor, not the preset's target. */
  targetFps: number;
  /** Highest rung allowed to start with. */
  ceiling?: number;
  /** When false the controller only ever steps down (manual sharp modes). */
  allowUp?: boolean;
}

const WARMUP_MS = 4_000;
const MIN_HOLD_BEFORE_UP_MS = 20_000;
const DISTRESS_SAMPLES_TO_DROP = 3;
const HEALTHY_DRAG_SAMPLES_TO_RISE = 4;
const CEILING_RELAX_MS = 5 * 60_000;
/**
 * Frame rate low enough that the *shape* of the picture is the user's problem,
 * not its detail. Below this the pipeline is genuinely collapsing and a cheaper
 * rung is worth trying; between this and the smoothness floor the stream is
 * merely as fast as this hardware goes, and shrinking the video does not make it
 * faster. Measured on the cloud runner: 0.18 MP and 0.29 MP both landed within
 * noise of 26 fps, so trading a third of the sharpness for ~1 fps was a loss
 * every time it was taken.
 */
const HARD_FPS_COLLAPSE = 15;

export class QualityGovernor {
  rung: number;
  ceiling: number;

  private readonly rungs: number;
  private readonly target: number;
  private readonly allowUp: boolean;
  private startedAt = 0;
  private lastChangeAt = 0;
  private distress = 0;
  private healthyDrags = 0;
  private lagHistory: number[] = [];
  private lastDistressAt = 0;
  private lastRelaxAt = 0;

  constructor(opts: GovernorOptions, startRung: number, nowMs: number) {
    this.rungs = opts.rungs;
    this.target = opts.targetFps;
    this.allowUp = opts.allowUp ?? true;
    const top = opts.rungs - 1;
    // A remembered ceiling only ever restricts: `min`, never `max`, or a bad
    // moment would silently re-open the rung that caused it.
    this.ceiling = Math.max(0, Math.min(opts.ceiling ?? top, top));
    this.rung = Math.max(0, Math.min(startRung, this.ceiling));
    this.restart(this.rung, nowMs);
  }

  /** Call when a new session starts so warm-up samples are ignored. */
  restart(rung: number, nowMs: number): void {
    this.rung = Math.max(0, Math.min(rung, this.ceiling));
    this.startedAt = nowMs;
    this.lastChangeAt = nowMs;
    this.lastRelaxAt = nowMs;
    this.distress = 0;
    this.healthyDrags = 0;
    this.lagHistory = [];
  }

  sample(s: GovernorSample): GovernorDecision {
    if (s.nowMs - this.startedAt < WARMUP_MS) return { action: 'hold' };

    this.lagHistory.push(s.lagMs);
    if (this.lagHistory.length > 4) this.lagHistory.shift();
    const oldestLag = this.lagHistory[0];

    const lagGrowing =
      this.lagHistory.length >= 3 && s.lagMs > 700 && s.lagMs - oldestLag > 250;
    const lagRunaway = s.lagMs > 2_500;
    const browserBound = s.skipped >= Math.max(3, s.rx * 0.25);
    // rx <= fps means packets are not arriving faster than frames are drawn: the
    // network is not the limit, so shrinking the video *will* help by making each
    // frame cheaper. Only a drag counts as evidence, and it is judged against the
    // smoothness floor (minus a small tolerance), not the preset's target.
    const dragStarved =
      s.dragging &&
      s.fps < HARD_FPS_COLLAPSE &&
      s.rx <= Math.max(1, s.fps) * 1.3;

    let reason = '';
    if (lagGrowing || lagRunaway) {
      reason = `the link is queueing video (${Math.round(s.lagMs)} ms behind)`;
    } else if (browserBound) {
      reason = `the browser dropped ${s.skipped} frames/s`;
    } else if (dragStarved) {
      reason = `only ${s.fps} fps while dragging`;
    }

    if (reason) {
      this.healthyDrags = 0;
      this.lastDistressAt = s.nowMs;
      // Runaway lag is unambiguous; the others need to repeat once.
      this.distress += lagRunaway ? DISTRESS_SAMPLES_TO_DROP : 1;
      if (this.distress >= DISTRESS_SAMPLES_TO_DROP && this.rung > 0) {
        this.distress = 0;
        const next = this.rung - 1;
        // The rung just left cannot be sustained right now.
        this.ceiling = Math.min(this.ceiling, next);
        this.rung = next;
        this.lastChangeAt = s.nowMs;
        return { action: 'down', reason };
      }
      return { action: 'hold' };
    }

    this.distress = 0;

    // Let a ceiling set by a bad moment relax after a long clean stretch.
    if (
      this.allowUp &&
      this.ceiling < this.rungs - 1 &&
      s.nowMs - this.lastDistressAt > CEILING_RELAX_MS &&
      s.nowMs - this.lastRelaxAt > CEILING_RELAX_MS
    ) {
      this.ceiling += 1;
      this.lastRelaxAt = s.nowMs;
    }

    if (s.dragging) {
      if (s.fps >= this.target && s.lagMs < 250) this.healthyDrags += 1;
      else this.healthyDrags = Math.max(0, this.healthyDrags - 1);
    }

    if (
      this.allowUp &&
      this.rung < this.ceiling &&
      this.healthyDrags >= HEALTHY_DRAG_SAMPLES_TO_RISE &&
      s.nowMs - this.lastChangeAt >= MIN_HOLD_BEFORE_UP_MS
    ) {
      this.healthyDrags = 0;
      this.rung += 1;
      this.lastChangeAt = s.nowMs;
      return { action: 'up', reason: 'held the smoothness floor while you were dragging' };
    }

    return { action: 'hold' };
  }
}

// v5: the governor is now far less eager to step down (collapse threshold 15,
// three samples to drop) and starts at Sharp. Clear any ceiling recorded by v4
// so a previous step-down does not pin the user to Smooth.
const KEY_PREFIX = 'droidpocket_auto_quality_v5:';

export interface SavedAutoQuality {
  rung: number;
  ceiling: number;
}

const SAVED_TTL_MS = 12 * 60 * 60_000;

/** Last rung that held up on this bridge, so the next visit starts there. */
export function loadAutoQuality(host: string, rungs: number): SavedAutoQuality | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + (host || 'local'));
    if (!raw) return null;
    const v = JSON.parse(raw) as { rung?: number; ceiling?: number; at?: number };
    if (
      typeof v.rung !== 'number' ||
      typeof v.ceiling !== 'number' ||
      typeof v.at !== 'number' ||
      Date.now() - v.at > SAVED_TTL_MS
    ) {
      return null;
    }
    const max = rungs - 1;
    return {
      rung: Math.max(0, Math.min(max, Math.round(v.rung))),
      ceiling: Math.max(0, Math.min(max, Math.round(v.ceiling))),
    };
  } catch {
    return null;
  }
}

export function saveAutoQuality(host: string, q: SavedAutoQuality): void {
  try {
    localStorage.setItem(
      KEY_PREFIX + (host || 'local'),
      JSON.stringify({ ...q, at: Date.now() })
    );
  } catch {
    // Storage may be unavailable (private mode); Auto still works per session.
  }
}

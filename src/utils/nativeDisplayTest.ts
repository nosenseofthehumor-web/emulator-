import type { DisplayPanel } from './streamStability';

// Multiples of eight avoid the predictable rounding of a 540x1170 capture.
export const DETAIL_PANEL: DisplayPanel = { size: '536x1168', density: '240' };
export const NATIVE_720_PANEL: DisplayPanel = { size: '720x1560', density: '300' };

type Snapshot = { size: string | null; density: string | null };
type Shell = (command: string) => Promise<string>;

/** Refuse to change a display whose previous overrides cannot be recovered. */
export function parseDisplaySnapshot(size: string, density: string): Snapshot {
  if (!/^Physical size:\s*\d+x\d+\s*$/m.test(size) || !/^Physical density:\s*\d+\s*$/m.test(density)) {
    throw new Error('Cannot read existing Android display size/density; test not applied.');
  }
  if ((size.includes('Override size:') && !/^Override size:\s*\d+x\d+\s*$/m.test(size)) ||
      (density.includes('Override density:') && !/^Override density:\s*\d+\s*$/m.test(density))) {
    throw new Error('Cannot parse previous display overrides; test not applied.');
  }
  return {
    size: size.match(/^Override size:\s*(\d+x\d+)\s*$/m)?.[1] ?? null,
    density: density.match(/^Override density:\s*(\d+)\s*$/m)?.[1] ?? null,
  };
}

/**
 * One queue per ADB connection, shared by every panel writer. Deadlines belong
 * to callers: a timed-out shell may still execute, so NEVER advance this queue
 * until the actual operation settles. Cleanup then restores after late writes,
 * rather than racing them. A permanently stuck transport fails closed.
 */
export class NativeDisplayTest {
  private tail: Promise<unknown> = Promise.resolve();
  private snapshot: Snapshot | null = null;
  constructor(private readonly shell: Shell) {}

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.tail.then(operation);
    this.tail = next.catch(() => undefined);
    return next;
  }

  private async read() {
    return parseDisplaySnapshot(await this.shell('wm size'), await this.shell('wm density'));
  }

  private async restore() {
    if (!this.snapshot) return;
    const previous = this.snapshot;
    await this.shell(`wm size ${previous.size ?? 'reset'}`);
    await this.shell(`wm density ${previous.density ?? 'reset'}`);
    const actual = await this.read();
    if (actual.size !== previous.size || actual.density !== previous.density) {
      throw new Error('Display restoration could not be verified. Reconnect and retry before changing resolution.');
    }
    this.snapshot = null;
  }

  get needsRestore(): boolean { return this.snapshot !== null; }

  release(): Promise<void> { return this.enqueue(() => this.restore()); }

  configure(native: boolean, panel?: DisplayPanel, cancelled = () => false): Promise<void> {
    return this.enqueue(async () => {
      if (cancelled()) return;
      if (!native) {
        // Restore first; a new explicitly selected quality may then apply its
        // own panel. Pause/unmount has no next panel and leaves the exact backup.
        await this.restore();
        if (panel && !cancelled()) {
          await this.shell(`wm size ${panel.size}`);
          await this.shell(`wm density ${panel.density}`);
        }
        return;
      }
      // Check this connection itself, not just React's last device probe.
      if ((await this.shell('getprop ro.kernel.qemu')).trim() !== '1') {
        throw new Error('Native display test is emulator-only; no display changes applied.');
      }
      const target = panel ?? NATIVE_720_PANEL;
      this.snapshot ??= await this.read();
      if (cancelled()) { await this.restore(); return; }
      try {
        await this.shell(`wm size ${target.size}`);
        await this.shell(`wm density ${target.density}`);
        const actual = await this.read();
        if (actual.size !== target.size || actual.density !== target.density) {
          throw new Error(`Android did not apply ${target.size} at ${target.density} dpi; native stream not started.`);
        }
      } catch (error) {
        await this.restore();
        throw error;
      }
    });
  }
}

const controllers = new WeakMap<object, NativeDisplayTest>();
export function nativeDisplayFor(device: object, shell: Shell): NativeDisplayTest {
  let controller = controllers.get(device);
  if (!controller) { controller = new NativeDisplayTest(shell); controllers.set(device, controller); }
  return controller;
}

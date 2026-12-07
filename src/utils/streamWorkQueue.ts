/**
 * Serialize startup and teardown on one ADB connection. An effect abort alone
 * does not wait for the old encoder to close. Do not start the replacement
 * while its predecessor is still disposing (including cancelled startups).
 * This is connection-local, not a cross-origin/cloud-wide viewer lock.
 */
export class StreamWorkQueue {
  private tail: Promise<unknown> = Promise.resolve();
  enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

const queues = new WeakMap<object, StreamWorkQueue>();
export function streamWorkFor(device: object): StreamWorkQueue {
  let queue = queues.get(device);
  if (!queue) { queue = new StreamWorkQueue(); queues.set(device, queue); }
  return queue;
}

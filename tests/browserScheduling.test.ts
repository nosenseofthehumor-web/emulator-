import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PipelineProbe } from '../src/utils/pipelineProbe';
import { observeBrowserScheduling } from '../src/utils/browserScheduling';

test('heartbeat measures local lateness, excludes hidden time and stops on disposal', () => {
  let now = 0, hidden = false, cancelled = false;
  let tick!: () => void;
  const probe = new PipelineProbe();
  const stop = observeBrowserScheduling(probe, {
    now: () => now, hidden: () => hidden,
    schedule: cb => { tick = cb; return 1; }, cancel: () => { cancelled = true; },
  });
  now = 100; tick(); now = 800; tick();
  assert.equal(probe.sample(0, 'no-preference').browserDelayMs.max, 600);
  hidden = true; now = 5000; tick(); hidden = false; now = 10000; tick();
  now = 10100; tick();
  assert.equal(probe.sample(0, 'no-preference').browserDelayMs.max, 0);
  stop(); assert.equal(cancelled, true);
  now = 12000; tick();
  assert.equal(probe.sample(0, 'no-preference').browserDelayMs.max, 0);
});

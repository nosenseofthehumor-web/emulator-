import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StreamClock } from '../src/utils/streamClock';

test('normal elapsed encoder time, including idle time, does not accumulate lag', () => {
  const clock = new StreamClock();
  assert.equal(clock.observe(0n, 0), 0);
  assert.equal(clock.observe(40_000n, 40), 0);
  assert.equal(clock.observe(60_000_000n, 60000), 0);
});
test('a restarted PTS timeline does not look like seconds of network backlog', () => {
  const clock = new StreamClock();
  clock.observe(90_000_000n, 0);
  assert.equal(clock.observe(0n, 10000), 0);
  assert.equal(clock.observe(40_000n, 10040), 0);
});
test('a new codec configuration or resumed tab can reset the clock', () => {
  const clock = new StreamClock();
  clock.observe(0n, 0);
  assert.ok(clock.observe(40_000n, 5040) > 0);
  clock.reset();
  assert.equal(clock.observe(80_000n, 5080), 0);
});
test('real increasing packet-arrival delay remains detectable', () => {
  const clock = new StreamClock();
  clock.observe(0n, 0);
  let lag = 0;
  for (let i = 1; i <= 30; i++) lag = clock.observe(BigInt(i * 40000), i * 200);
  assert.ok(lag > 2500);
});

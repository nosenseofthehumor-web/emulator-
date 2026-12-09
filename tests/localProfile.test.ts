import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTO_LADDER,
  AUTO_LADDER_CAPPED,
  LOCAL_LADDER,
  LOCAL_START_RUNG,
  NATIVE_PANEL,
  autoLadder,
  presetForMode,
  presetMaxSize,
  targetFpsForMode,
} from '../src/utils/scrcpyStream.ts';

test('a local emulator gets the local ladder; cloud and phones keep theirs', () => {
  assert.equal(autoLadder(true, true), LOCAL_LADDER);
  assert.equal(autoLadder(true, false), AUTO_LADDER);
  assert.equal(autoLadder(false, true), AUTO_LADDER_CAPPED);
  assert.equal(autoLadder(false, false), AUTO_LADDER_CAPPED);
  // Saved rungs/ceilings are shared with the cloud ladder, so the shape must match.
  assert.equal(LOCAL_LADDER.length, AUTO_LADDER.length);
});

test('local rungs stream 30 fps (even cadence on a 60 Hz display) with loopback-sized bitrates', () => {
  for (const rung of LOCAL_LADDER) {
    assert.equal(targetFpsForMode('scrcpy-auto', LOCAL_LADDER, LOCAL_LADDER.indexOf(rung)), 30, rung.label);
  }
  // Cloud rungs stay at their measured 25 fps.
  assert.equal(targetFpsForMode('scrcpy-auto', AUTO_LADDER, 1), 25);
});

test('local rungs climb in pixels and the top rung uses the physical panel', () => {
  assert.equal(LOCAL_START_RUNG, 0);
  assert.equal(presetForMode('scrcpy-auto', LOCAL_START_RUNG, LOCAL_LADDER), 'localSmooth');
  assert.equal(presetForMode('scrcpy-auto', 1, LOCAL_LADDER), 'localSharp');
  assert.equal(presetMaxSize('localSmooth'), 1280);
  assert.equal(presetMaxSize('localSharp'), 0);
  assert.equal(presetMaxSize('localMax'), 0);
  assert.deepEqual(LOCAL_LADDER[2].panel, NATIVE_PANEL);
  assert.notDeepEqual(LOCAL_LADDER[1].panel, NATIVE_PANEL);
});

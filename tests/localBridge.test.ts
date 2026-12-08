import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalBridgeUrl } from '../src/utils/localBridge';

test('only token-authenticated exact loopback websocket URLs qualify for local mode', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    assert.equal(isLocalBridgeUrl(`ws://${host}:7860/?token=test`), true);
  }
  for (const url of ['ws://127.0.0.1:7860/', 'ws://localhost/?token=%20',
    'https://localhost/?token=test', 'wss://localhost.evil.example/?token=test',
    'wss://remote.example/?token=test', 'ws://localhost@remote.example/?token=test',
    'ws://user@localhost/?token=test', 'not a URL']) {
    assert.equal(isLocalBridgeUrl(url), false, url);
  }
});

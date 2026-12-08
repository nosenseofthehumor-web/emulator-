import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bridgeConnectionError, diagnoseBridgeFailure } from '../src/utils/bridgeConnectionError';

test('Tailscale connection failures do not claim Codespaces authentication', () => {
  const message = bridgeConnectionError('wss://example.ts.net/?token=private', 'unreachable');
  assert.match(message, /latest connection URL/);
  assert.match(message, /not a Codespaces port URL/);
  assert.doesNotMatch(message, /Blocked by Codespaces|still Private|private/);
  assert.doesNotMatch(message, /example\.ts\.net/);
});
test('Codespaces advice is conditional, and generic domains do not inherit it', () => {
  assert.match(bridgeConnectionError('wss://abc-7860.app.github.dev', 'unreachable'), /authentication is not confirmed/);
  assert.doesNotMatch(bridgeConnectionError('wss://example.com', 'timeout'), /Codespace/);
  assert.doesNotMatch(bridgeConnectionError('wss://app.github.dev.example.com', 'upgrade'), /Codespace/);
});
test('diagnostic GET keeps the token but strips lifecycle hook and reports status without secrets', async () => {
  let requested = '';
  const fetcher = (async (url: string, options: RequestInit) => {
    requested = url;
    assert.equal(options.credentials, 'omit');
    assert.equal(options.method, undefined);
    return { ok: false, status: 403 };
  }) as unknown as typeof fetch;
  const result = await diagnoseBridgeFailure('wss://example.ts.net/?token=secret&stop_hook=private-hook', fetcher);
  assert.equal(new URL(requested).searchParams.get('token'), 'secret');
  assert.equal(new URL(requested).searchParams.has('stop_hook'), false);
  assert.match(result, /HTTP 403/); assert.match(result, /permitted website origin/);
  assert.doesNotMatch(result, /secret|private-hook/);
});
test('failed fetch and hung fetch are bounded without pretending an authentication cause', async () => {
  const hung = (() => new Promise(() => {})) as typeof fetch;
  assert.match(await diagnoseBridgeFailure('wss://example.ts.net', hung, 5), /could not complete/);
  const failed = (async () => { throw new Error('secret URL'); }) as typeof fetch;
  assert.doesNotMatch(await diagnoseBridgeFailure('wss://example.com', failed), /secret|Codespace/);
});
test('HTTP success does not claim the bridge or WebSocket is healthy', async () => {
  const ok = (async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
  assert.match(await diagnoseBridgeFailure('wss://example.ts.net', ok), /HTTP responded, but the WebSocket connection failed/);
});

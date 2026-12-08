import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
// Production helper intentionally uses only built-in Node APIs.
import { downloadImage } from '../cloud-android/windows/download-image.mjs';

const data = Buffer.alloc(128 * 1024, 37);
const checksum = crypto.createHash('sha1').update(data).digest('hex');
async function fixture(t: { after(fn: () => unknown): void }, handler: http.RequestListener) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'droidpocket-download-'));
  const server = http.createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); await fs.rm(dir, { recursive: true, force: true }); });
  const address = server.address() as { port: number };
  const url = `http://127.0.0.1:${address.port}/image.zip`;
  const destination = path.join(dir, 'image.zip');
  return { url, destination, size: data.length, checksum, algorithm: 'sha1', retryDelay: 1, report: () => {} };
}
async function partial(options: Awaited<ReturnType<typeof fixture>>, content: Buffer) {
  await fs.writeFile(options.destination + '.part', content);
  await fs.writeFile(options.destination + '.part.json', JSON.stringify({ url: options.url, size: options.size, checksum: options.checksum, algorithm: options.algorithm }));
}

test('Windows image transfer resumes a saved prefix and reuses verified completed archives without network', async t => {
  let requests = 0;
  const options = await fixture(t, (req, res) => {
    requests++;
    assert.equal(req.headers.range, 'bytes=32768-');
    res.writeHead(206, { 'Content-Range': `bytes 32768-${data.length - 1}/${data.length}` });
    res.end(data.subarray(32768));
  });
  await partial(options, data.subarray(0, 32768));
  await downloadImage(options);
  assert.deepEqual(await fs.readFile(options.destination), data);
  await downloadImage(options); assert.equal(requests, 1);
});

test('server ignoring Range safely restarts rather than appending a duplicate archive', async t => {
  const options = await fixture(t, (_req, res) => res.end(data));
  await partial(options, data.subarray(0, 32768));
  await downloadImage(options);
  assert.deepEqual(await fs.readFile(options.destination), data);
});

test('invalid resume ranges never append untrusted content; saved prefix survives failure', async t => {
  const options = await fixture(t, (_req, res) => {
    res.writeHead(206, { 'Content-Range': `bytes 1-${data.length - 1}/${data.length}` }); res.end(data);
  });
  await partial(options, data.subarray(0, 32768));
  await assert.rejects(downloadImage({ ...options, attempts: 1 }), /Invalid resume range/);
  assert.equal((await fs.stat(options.destination + '.part')).size, 32768);
});

test('truncated response retains partial data and next launch resumes it', async t => {
  let first = true;
  const options = await fixture(t, (req, res) => {
    if (first) {
      first = false;
      res.writeHead(200, { 'Content-Length': data.length });
      res.write(data.subarray(0, 32768));
      setTimeout(() => res.destroy(), 10); return;
    }
    const offset = Number(req.headers.range?.match(/\d+/)?.[0]);
    assert.ok(offset > 0);
    res.writeHead(206, { 'Content-Range': `bytes ${offset}-${data.length - 1}/${data.length}` }); res.end(data.subarray(offset));
  });
  await assert.rejects(downloadImage({ ...options, attempts: 1 }), /Saved partial data/);
  await downloadImage(options);
  assert.deepEqual(await fs.readFile(options.destination), data);
});

test('checksum failure cannot mark corrupt image complete', async t => {
  const options = await fixture(t, (_req, res) => res.end(Buffer.alloc(data.length, 99)));
  await assert.rejects(downloadImage({ ...options, attempts: 1 }), /checksum mismatch/);
  await assert.rejects(fs.stat(options.destination), /ENOENT/);
});

test('changed manifest identity discards incompatible partial archive', async t => {
  const options = await fixture(t, (req, res) => { assert.equal(req.headers.range, undefined); res.end(data); });
  await partial(options, Buffer.alloc(32768, 99));
  await fs.writeFile(options.destination + '.part.json', '{}');
  await downloadImage(options); assert.deepEqual(await fs.readFile(options.destination), data);
});

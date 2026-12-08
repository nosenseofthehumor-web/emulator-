// Built-in Node only; shared by the Windows launcher and local HTTP tests.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { fileURLToPath } from 'node:url';

function request(url, headers, redirects = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (!['https:', 'http:'].includes(u.protocol)) { reject(new Error('Unsupported download protocol')); return; }
    const req = (u.protocol === 'https:' ? https : http).get(u, { headers }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
        res.resume();
        const next = new URL(res.headers.location, u);
        if (redirects >= 5 || (u.protocol === 'https:' && next.protocol !== 'https:')) {
          reject(new Error('Unsafe or excessive redirect')); return;
        }
        resolve(request(next, headers, redirects + 1)); return;
      }
      resolve(res);
    });
    req.setTimeout(30000, () => req.destroy(new Error('Download stalled for 30 seconds')));
    req.on('error', reject);
  });
}

async function valid(file, size, algorithm, checksum) {
  const stat = await fsp.stat(file).catch(() => null);
  if (!stat || stat.size !== size) return false;
  const hash = crypto.createHash(algorithm);
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex').toLowerCase() === checksum.toLowerCase();
}

export async function downloadImage({ url, destination, size, checksum, algorithm = 'sha1', attempts = 4, report = console.log, retryDelay = 1500 }) {
  size = Number(size);
  if (!Number.isSafeInteger(size) || size <= 0 || !['sha1', 'sha256'].includes(algorithm) ||
      !new RegExp(`^[a-f0-9]{${algorithm === 'sha1' ? 40 : 64}}$`, 'i').test(checksum)) throw new Error('Invalid manifest size/checksum');
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  if (await valid(destination, size, algorithm, checksum)) { report('Using verified cached Android image.'); return; }
  const partial = destination + '.part';
  const identity = partial + '.json';
  const expected = JSON.stringify({ url, size, checksum, algorithm });
  if (await fsp.readFile(identity, 'utf8').catch(() => '') !== expected) {
    await fsp.rm(partial, { force: true });
    await fsp.writeFile(identity, expected);
  }
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      let offset = (await fsp.stat(partial).catch(() => ({ size: 0 }))).size;
      if (offset > size) { await fsp.rm(partial, { force: true }); offset = 0; }
      if (offset < size) {
        report(`${offset ? 'Resuming' : 'Downloading'} Android image: ${(offset / 1048576).toFixed(1)} / ${(size / 1048576).toFixed(1)} MB. You can close and relaunch to resume.`);
        const response = await request(url, offset ? { Range: `bytes=${offset}-`, 'Accept-Encoding': 'identity' } : { 'Accept-Encoding': 'identity' });
        let append = false;
        if (response.statusCode === 206) {
          const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers['content-range'] || '');
          if (!range || Number(range[1]) !== offset || Number(range[3]) !== size || Number(range[2]) < offset || Number(range[2]) >= size) {
            response.destroy(); throw new Error('Invalid resume range from server');
          }
          append = offset > 0;
        } else if (response.statusCode === 200) {
          if (offset) report('Server does not support resume; restarting this archive.');
          offset = 0;
        } else { response.resume(); throw new Error(`Image server returned HTTP ${response.statusCode}`); }
        const start = Date.now(), startingOffset = offset;
        let received = offset, last = 0;
        const progress = new Transform({ transform(chunk, _encoding, callback) {
          received += chunk.length;
          if (received > size) { callback(new Error('Download exceeds manifest size')); return; }
          const now = Date.now();
          if (now - last >= 1000) {
            const speed = (received - startingOffset) / Math.max(0.001, (now - start) / 1000);
            const eta = speed > 0 ? Math.ceil((size - received) / speed) : 0;
            report(`${(100 * received / size).toFixed(1)}% | ${(received / 1048576).toFixed(1)} / ${(size / 1048576).toFixed(1)} MB | ${(speed / 1048576).toFixed(2)} MB/s | ~${eta}s remaining`);
            last = now;
          }
          callback(null, chunk);
        } });
        await pipeline(response, progress, fs.createWriteStream(partial, { flags: append ? 'a' : 'w' }));
      }
      report('Verifying Android image checksum...');
      if (!await valid(partial, size, algorithm, checksum)) {
        await fsp.rm(partial, { force: true });
        throw new Error('Image size/checksum mismatch; corrupt archive discarded');
      }
      await fsp.rm(destination, { force: true });
      await fsp.rename(partial, destination);
      await fsp.rm(identity, { force: true });
      report('Android image download verified.'); return;
    } catch (error) {
      report(`Download attempt ${attempt}/${attempts}: ${error.message}`);
      if (attempt === attempts) throw new Error('Image download could not finish. Saved partial data will resume on relaunch. ' + error.message);
      await new Promise(r => setTimeout(r, retryDelay * attempt));
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = JSON.parse((await fsp.readFile(process.argv[2], 'utf8')).replace(/^\uFEFF/, ''));
    // The launcher resolves only official Google image archives.
    const url = new URL(options.url);
    if (url.protocol !== 'https:' || url.hostname !== 'dl.google.com') throw new Error('Only official Google image URLs are accepted');
    await downloadImage(options);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

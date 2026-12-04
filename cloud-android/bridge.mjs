/**
 * High-speed, zero-dependency WebSocket-to-ADB-TCP relay for DroidPocket.
 *
 * Performance & Lifecycle features:
 * - TCP_NODELAY on both browser WS and local ADB sockets (eliminates 40-80ms Nagle touch lag)
 * - Zero-copy corked WebSocket frame writes + fast 32-bit XOR unmasking
 * - Automatic reload-safe Codespace shutdown when the Vercel website is closed
 *
 * Usage:
 *   ADB_TARGET_HOST=127.0.0.1 ADB_TARGET_PORT=5555 PORT=7860 node cloud-android/bridge.mjs
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.PORT || 7860);
const BIND_HOST = process.env.BIND_HOST || '0.0.0.0';
const ADB_HOST = process.env.ADB_TARGET_HOST || '127.0.0.1';
const ADB_PORT = Number(process.env.ADB_TARGET_PORT || 5555);
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const TOKEN = process.env.BRIDGE_TOKEN || '';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);

// Auto-stop defaults to ON inside GitHub Codespaces and GitHub Actions (45s reload-safe grace after
// closing tab, 10 min boot idle timeout if nobody connects). Set AUTO_STOP_ENABLED=0 to disable.
const IS_CODESPACE = process.env.CODESPACES === 'true' || Boolean(process.env.CODESPACE_NAME);
const IS_GH_ACTIONS = process.env.GITHUB_ACTIONS === 'true';
const IS_EPHEMERAL_CLOUD = IS_CODESPACE || IS_GH_ACTIONS;
let autoStopEnabled =
  process.env.AUTO_STOP_ENABLED !== undefined
    ? process.env.AUTO_STOP_ENABLED !== '0' && process.env.AUTO_STOP_ENABLED !== 'false'
    : IS_EPHEMERAL_CLOUD;
let idleStopSec = Number(process.env.AUTO_STOP_IDLE_SEC || 45);
const bootIdleStopSec = Number(process.env.BOOT_IDLE_STOP_SEC || 600);
let stopWebhookUrl = sanitizeStopWebhook(process.env.STOP_WEBHOOK_URL || '');

let activeClients = 0;
let idleTimer = null;
let bootIdleTimer = null;
let stoppingNow = false;

function sanitizeStopWebhook(raw) {
  if (!raw || typeof raw !== 'string') return '';
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.internal') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      return '';
    }
    if (!/\/api\/(stop|codespace)\b/.test(u.pathname)) return '';
    return u.toString();
  } catch {
    return '';
  }
}

function tokenOk(req) {
  if (!TOKEN) return true;
  let t = '';
  try {
    t =
      new URL(req.url || '/', 'http://bridge').searchParams.get('token') ||
      String(req.headers['x-bridge-token'] || '');
  } catch {
    return false;
  }
  const a = Buffer.from(t);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function originOk(req) {
  if (ALLOWED_ORIGINS.length === 0) return true;
  const o = req.headers.origin;
  return Boolean(o) && ALLOWED_ORIGINS.includes(o);
}

function corsOriginHeader(req) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.length === 0) return origin || '*';
  return origin && ALLOWED_ORIGINS.includes(origin) ? origin : 'null';
}

function makeWsHeader(opcode, len) {
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return header;
}

// Returns false when the socket's send buffer has passed its high-water mark, so
// the caller can stop reading from the source until 'drain' rather than letting
// Node queue an unbounded amount of already-stale video in memory.
function writeWsFrame(socket, opcode, payload) {
  if (socket.destroyed) return true;
  const header = makeWsHeader(opcode, payload.length);
  if (payload.length === 0) {
    return socket.write(header);
  }
  socket.cork();
  socket.write(header);
  const flowing = socket.write(payload);
  socket.uncork();
  return flowing;
}

function unmaskInPlace(buf, maskKey) {
  const len = buf.length;
  let i = 0;
  if (len >= 8) {
    const mask32 = maskKey.readInt32LE(0);
    const limit = len - 3;
    for (; i < limit; i += 4) {
      buf.writeInt32LE(buf.readInt32LE(i) ^ mask32, i);
    }
  }
  for (; i < len; i++) {
    buf[i] ^= maskKey[i & 3];
  }
}

function cancelStopTimers() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (bootIdleTimer) {
    clearTimeout(bootIdleTimer);
    bootIdleTimer = null;
  }
}

function flushAndroidDisk() {
  return new Promise((resolve) => {
    execFile('adb', ['-s', `${ADB_HOST}:${ADB_PORT}`, 'shell', 'sync'], { timeout: 4000 }, () => {
      resolve();
    });
  });
}

async function stopCodespaceHost(reason) {
  if (stoppingNow) return;
  stoppingNow = true;
  console.log(`[AutoStop] Stopping environment (${reason})...`);
  await flushAndroidDisk();

  // Inside GitHub Actions: cleanly shut down QEMU so QCOW2 cache flushes, then exit 0 to end the job
  if (IS_GH_ACTIONS) {
    await new Promise((resolve) => {
      execFile('adb', ['-s', 'emulator-5554', 'emu', 'kill'], { timeout: 6000 }, () => resolve());
    });
    setTimeout(() => {
      console.log('[AutoStop] Exiting GitHub Actions bridge cleanly (exit 0).');
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1500).unref();
    }, 1000);
    return;
  }

  const csName = (process.env.CODESPACE_NAME || '').trim();
  const ghPat = (process.env.GITHUB_PAT || '').trim();

  // 1) Direct GitHub REST API if GITHUB_PAT is configured in Codespace secrets
  if (csName && ghPat) {
    try {
      const r = await fetch(
        `https://api.github.com/user/codespaces/${encodeURIComponent(csName)}/stop`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ghPat}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'droidpocket-bridge-autostop',
          },
        }
      );
      if (r.ok || r.status === 304) {
        console.log('[AutoStop] Stopped Codespace via GitHub API.');
        return;
      }
    } catch (err) {
      console.warn('[AutoStop] GitHub API stop error:', err?.message || err);
    }
  }

  // 2) Vercel stop webhook registered by the website (uses Vercel's GITHUB_PAT)
  if (stopWebhookUrl) {
    try {
      const sep = stopWebhookUrl.includes('?') ? '&' : '?';
      const r = await fetch(`${stopWebhookUrl}${sep}action=stop&format=json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action: 'stop', reason }),
      });
      if (r.ok) {
        console.log('[AutoStop] Stopped Codespace via Vercel lifecycle webhook.');
        return;
      }
    } catch (err) {
      console.warn('[AutoStop] Webhook stop error:', err?.message || err);
    }
  }

  // 3) GitHub CLI fallback inside Codespace
  if (csName) {
    execFile('gh', ['codespace', 'stop', '-c', csName], { timeout: 10000 }, (err) => {
      if (!err) {
        console.log('[AutoStop] Stopped Codespace via gh CLI.');
      } else {
        console.warn('[AutoStop] Could not auto-stop via gh CLI:', err.message);
        stoppingNow = false;
      }
    });
    return;
  }

  stoppingNow = false;
}

function scheduleIdleStop(reason, delaySec) {
  if (!autoStopEnabled || delaySec <= 0 || activeClients > 0) return;
  if (idleTimer) clearTimeout(idleTimer);
  console.log(`[AutoStop] 0 active clients (${reason}) -> will auto-stop in ${delaySec}s unless reconnected.`);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (activeClients === 0 && autoStopEnabled) {
      void stopCodespaceHost(reason);
    }
  }, delaySec * 1000);
}

if (autoStopEnabled && bootIdleStopSec > 0) {
  bootIdleTimer = setTimeout(() => {
    bootIdleTimer = null;
    if (activeClients === 0 && autoStopEnabled) {
      void stopCodespaceHost('no client connected after boot');
    }
  }, bootIdleStopSec * 1000);
}

/**
 * Sample host CPU twice and attribute it to the processes that matter.
 *
 * The emulator is a KVM qemu process, so its CPU time includes both the guest's
 * vCPUs and the SwiftShader threads doing every pixel on this machine. Read
 * straight from /proc with no shell so it also works on the runner's minimal
 * image.
 */
async function readCpuSnapshot() {
  const stat = await fsp.readFile('/proc/stat', 'utf8');
  const line = stat.split('\n').find((l) => l.startsWith('cpu ')) || '';
  const f = line.trim().split(/\s+/).slice(1).map(Number);
  const total = f.reduce((a, b) => a + (b || 0), 0);
  const idle = (f[3] || 0) + (f[4] || 0);

  const procs = {};
  let entries = [];
  try {
    entries = await fsp.readdir('/proc');
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    let cmd = '';
    try {
      cmd = await fsp.readFile(`/proc/${entry}/cmdline`, 'utf8');
    } catch {
      continue;
    }
    if (!/qemu-system|emulator|swiftshader|node/i.test(cmd)) continue;
    const argv0 = cmd.split('\0')[0] || entry;
    const name = argv0.split('/').pop() || entry;
    try {
      const st = await fsp.readFile(`/proc/${entry}/stat`, 'utf8');
      const close = st.lastIndexOf(')');
      if (close < 0) continue;
      const fields = st.slice(close + 1).trim().split(/\s+/).map(Number);
      const ticks = (fields[11] || 0) + (fields[12] || 0);
      procs[name] = (procs[name] || 0) + ticks;
    } catch {
      continue;
    }
  }
  return { total, idle, procs };
}

async function hostCpuSnapshot() {
  const a = await readCpuSnapshot();
  const startedAt = Date.now();
  await new Promise((r) => setTimeout(r, 800));
  const b = await readCpuSnapshot();
  const secs = (Date.now() - startedAt) / 1000;
  const dTotal = b.total - a.total;
  if (dTotal <= 0 || secs <= 0) throw new Error('no CPU jiffies elapsed');
  const cpus = Math.max(1, Math.round(dTotal / secs / 100));
  const busyPct = Math.round((100 * (dTotal - (b.idle - a.idle))) / dTotal);
  const procs = Object.keys(b.procs)
    .map((name) => ({ name, vcpu: Number((((b.procs[name] || 0) - (a.procs[name] || 0)) / secs / 100).toFixed(1)) }))
    .filter((p) => p.vcpu > 0.05)
    .sort((x, y) => y.vcpu - x.vcpu)
    .slice(0, 4);
  return { cpus, busyPct, load: os.loadavg().map((n) => Number(n.toFixed(2))), procs };
}

const server = http.createServer((req, res) => {
  const allowOrigin = corsOriginHeader(req);
  const commonHeaders = {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Bridge-Token',
    'Cache-Control': 'no-store',
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, commonHeaders);
    res.end();
    return;
  }

  if (!tokenOk(req)) {
    res.writeHead(401, commonHeaders);
    res.end('unauthorized');
    return;
  }

  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', 'http://bridge').pathname;
  } catch {
    pathname = '/';
  }

  if (pathname === '/adbkey' && req.method === 'GET') {
    try {
      const keyPath = path.join(os.homedir(), '.android', 'adbkey');
      if (fs.existsSync(keyPath)) {
        const pem = fs.readFileSync(keyPath, 'utf8');
        const der = crypto.createPrivateKey(pem).export({ type: 'pkcs8', format: 'der' });
        res.writeHead(200, { ...commonHeaders, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, pkcs8: Buffer.from(der).toString('base64') }));
        return;
      }
    } catch {
      // Fall through
    }
    res.writeHead(404, { ...commonHeaders, 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false }));
    return;
  }

  // Host-side CPU. This is the half of the machine the guest cannot see: with
  // `-gpu swiftshader_indirect`, GL rasterisation runs in the emulator process
  // on the runner, not inside Android. Without this, "guest CPU is 38% idle"
  // looks like proof that compute is not the wall when it may be pegged on the
  // host side.
  if (pathname === '/hoststat' && req.method === 'GET') {
    void (async () => {
      try {
        const stat = await hostCpuSnapshot();
        res.writeHead(200, { ...commonHeaders, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ...stat }));
      } catch (err) {
        res.writeHead(500, { ...commonHeaders, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    })();
    return;
  }

  if (pathname === '/lifecycle' && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => {
      if (raw.length < 8192) raw += c.toString('utf8');
    });
    req.on('end', () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      if (typeof body.stopWebhookUrl === 'string') {
        const clean = sanitizeStopWebhook(body.stopWebhookUrl);
        if (clean) stopWebhookUrl = clean;
      }
      if (typeof body.autoStopEnabled === 'boolean') {
        autoStopEnabled = body.autoStopEnabled;
        if (!autoStopEnabled) cancelStopTimers();
      }
      if (typeof body.idleStopSec === 'number' && body.idleStopSec >= 10 && body.idleStopSec <= 3600) {
        idleStopSec = Math.round(body.idleStopSec);
      }

      if (body.action === 'stop-now') {
        res.writeHead(200, { ...commonHeaders, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, stopping: true }));
        void stopCodespaceHost('manual / tab-close request');
        return;
      }
      if (body.action === 'client-closing') {
        const grace = typeof body.graceSec === 'number' ? Math.max(5, Math.min(120, body.graceSec)) : idleStopSec;
        if (activeClients === 0) {
          scheduleIdleStop('browser tab closed', grace);
        }
      }
      if (body.action === 'cancel-stop') {
        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
      }

      res.writeHead(200, { ...commonHeaders, 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          activeClients,
          autoStopEnabled,
          idleStopSec,
          hasStopWebhook: Boolean(stopWebhookUrl),
          isCodespace: IS_CODESPACE,
          isGitHubActions: IS_GH_ACTIONS,
        })
      );
    });
    return;
  }

  res.writeHead(200, {
    ...commonHeaders,
    'Content-Type': 'application/json',
  });
  res.end(
    JSON.stringify({
      service: 'droidpocket-adb-ws-bridge',
      status: 'ready',
      activeClients,
      autoStopEnabled,
      idleStopSec,
      isCodespace: IS_CODESPACE,
      isGitHubActions: IS_GH_ACTIONS,
    })
  );
});

server.on('upgrade', (req, socket) => {
  const okToken = tokenOk(req);
  const okOrigin = originOk(req);
  if (!okToken || !okOrigin) {
    console.warn(
      `[WS] Rejected: ${!okToken ? 'TOKEN missing/wrong' : ''}${!okToken && !okOrigin ? ' + ' : ''}` +
        `${!okOrigin ? `ORIGIN not allowed (got "${req.headers.origin || 'none'}", allowed: ${ALLOWED_ORIGINS.join(', ') || 'any'})` : ''}`
    );
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }

  // Optional stop webhook query registration during WS upgrade
  try {
    const parsedUrl = new URL(req.url || '/', 'http://bridge');
    const hook = sanitizeStopWebhook(parsedUrl.searchParams.get('stop_hook') || '');
    if (hook) stopWebhookUrl = hook;
  } catch {
    // Ignore malformed query
  }

  socket.setNoDelay(true);
  socket.setKeepAlive(true, 15000);

  const accept = crypto
    .createHash('sha1')
    .update(key + WS_MAGIC)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n')
  );

  activeClients += 1;
  cancelStopTimers();
  stoppingNow = false;
  console.log(`[WS] Browser connected (active=${activeClients}) -> opening low-latency ADB tunnel`);

  const adbSocket = net.createConnection({ host: ADB_HOST, port: ADB_PORT });
  adbSocket.setNoDelay(true);
  adbSocket.setKeepAlive(true, 15000);

  let buffer = Buffer.alloc(0);
  let pingTimer = null;
  let cleanedUp = false;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    activeClients = Math.max(0, activeClients - 1);
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (!socket.destroyed) socket.destroy();
    if (!adbSocket.destroyed) adbSocket.destroy();
    console.log(`[WS] Tunnel closed (active=${activeClients})`);
    if (activeClients === 0) {
      scheduleIdleStop('last client disconnected', idleStopSec);
    }
  };

  pingTimer = setInterval(() => {
    if (!socket.destroyed) {
      writeWsFrame(socket, 0x09, Buffer.alloc(0));
    }
  }, 20000);

  adbSocket.on('connect', () => {
    adbSocket.setNoDelay(true);
    console.log(`[ADB] Connected to ${ADB_HOST}:${ADB_PORT} (TCP_NODELAY)`);
  });

  // Backpressure. When the tunnel to the browser is slower than the phone's
  // video bitrate (long-haul path, lossy link, or a sharp preset), this relay
  // otherwise keeps reading from ADB and buffers seconds of stale video: latency
  // balloons and the backlog then arrives in a burst. That is the stutter.
  //
  // Pausing the ADB socket pushes back on adbd, and scrcpy's encoder is
  // surface-fed, so a blocked socket makes it drop frames at the source instead
  // of piling them up here. Note the same connection carries control input, so
  // while paused, touches wait behind the video — a brief stall is a better
  // outcome than a permanent one, but do not pause for long stretches.
  let adbPaused = false;
  const resumeAdb = () => {
    adbPaused = false;
    if (!adbSocket.destroyed && adbSocket.isPaused()) adbSocket.resume();
  };
  adbSocket.on('data', (chunk) => {
    const flowing = writeWsFrame(socket, 0x02, chunk);
    if (!flowing && !adbPaused) {
      adbPaused = true;
      adbSocket.pause();
      socket.once('drain', resumeAdb);
    }
  });

  adbSocket.on('error', (err) => {
    console.error('[ADB TCP error]', err.message);
    cleanup();
  });

  adbSocket.on('close', cleanup);
  socket.on('error', cleanup);
  socket.on('close', () => {
    // A socket closed while we were paused would otherwise keep the ADB
    // connection pinned with its read side stopped.
    resumeAdb();
    cleanup();
  });

  socket.on('data', (chunk) => {
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);

    while (buffer.length >= 2) {
      const firstByte = buffer[0];
      const secondByte = buffer[1];
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        payloadLen = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      const maskKey = masked ? buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;

      const payload = Buffer.from(buffer.subarray(offset, offset + payloadLen));
      buffer = buffer.subarray(offset + payloadLen);

      if (maskKey) {
        unmaskInPlace(payload, maskKey);
      }

      if (opcode === 0x08) {
        writeWsFrame(socket, 0x08, Buffer.alloc(0));
        cleanup();
        return;
      }
      if (opcode === 0x09) {
        writeWsFrame(socket, 0x0a, payload);
        continue;
      }
      if (opcode === 0x02 || opcode === 0x01 || opcode === 0x00) {
        if (!adbSocket.destroyed) {
          adbSocket.write(payload);
        }
      }
    }
  });
});

server.listen(PORT, BIND_HOST, () => {
  console.log(
    `DroidPocket ADB WebSocket bridge listening on :${PORT} -> ${ADB_HOST}:${ADB_PORT} (autoStop=${autoStopEnabled ? `${idleStopSec}s` : 'off'})`
  );
  if (!TOKEN) {
    console.warn('WARNING: BRIDGE_TOKEN is not set - anyone with the URL can control the device.');
  }
});

// Finish normally before Actions' hard job deadline so the next workflow step
// can persist the stopped VM. A crash/force-cancel can still lose this session.
const maxSessionSec = Number(process.env.MAX_SESSION_SEC || 0);
if (IS_GH_ACTIONS && Number.isFinite(maxSessionSec) && maxSessionSec > 0) {
  setTimeout(() => void stopCodespaceHost('session time limit; saving device'), maxSessionSec * 1000).unref();
}

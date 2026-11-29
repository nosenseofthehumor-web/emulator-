/**
 * Zero-dependency WebSocket-to-ADB-TCP relay for DroidPocket.
 * Bridges browser WebSocket (ws:// or wss://) to an ADB daemon (e.g. Redroid on 127.0.0.1:5555).
 *
 * Usage:
 *   ADB_TARGET_HOST=127.0.0.1 ADB_TARGET_PORT=5555 PORT=7860 node cloud-android/bridge.mjs
 */
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';

const PORT = Number(process.env.PORT || 7860);
const BIND_HOST = process.env.BIND_HOST || '0.0.0.0';
const ADB_HOST = process.env.ADB_TARGET_HOST || '127.0.0.1';
const ADB_PORT = Number(process.env.ADB_TARGET_PORT || 5555);
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// --- Access control (set via env; see setup-oracle.sh) ---
// BRIDGE_TOKEN: secret; clients connect to wss://host/?token=SECRET
// ALLOWED_ORIGINS: comma-separated, e.g. https://my-app.vercel.app (empty = any origin)
const TOKEN = process.env.BRIDGE_TOKEN || '';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);

function tokenOk(req) {
  if (!TOKEN) return true;
  let t = '';
  try {
    t = new URL(req.url || '/', 'http://bridge').searchParams.get('token') || '';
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

function encodeWsFrame(opcode, payload) {
  const len = payload.length;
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
  return Buffer.concat([header, payload]);
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  const allowOrigin =
    ALLOWED_ORIGINS.length === 0 ? '*' : ALLOWED_ORIGINS.includes(origin) ? origin : 'null';
  if (!tokenOk(req)) {
    res.writeHead(401, { 'Access-Control-Allow-Origin': allowOrigin });
    res.end('unauthorized');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': allowOrigin,
  });
  res.end(JSON.stringify({ service: 'droidpocket-adb-ws-bridge', status: 'ready' }));
});

server.on('upgrade', (req, socket) => {
  const okToken = tokenOk(req);
  const okOrigin = originOk(req);
  if (!okToken || !okOrigin) {
    // Never print the token itself; only say which check failed and what origin was seen.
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

  console.log('[WS] Browser connected -> opening ADB tunnel');
  const adbSocket = net.createConnection({ host: ADB_HOST, port: ADB_PORT });
  let buffer = Buffer.alloc(0);
  let pingTimer = null;

  const cleanup = () => {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (!socket.destroyed) socket.destroy();
    if (!adbSocket.destroyed) adbSocket.destroy();
  };

  pingTimer = setInterval(() => {
    if (!socket.destroyed) {
      socket.write(encodeWsFrame(0x09, Buffer.alloc(0)));
    }
  }, 25000);

  adbSocket.on('connect', () => {
    console.log(`[ADB] Connected to ${ADB_HOST}:${ADB_PORT}`);
  });

  adbSocket.on('data', (chunk) => {
    if (!socket.destroyed) {
      socket.write(encodeWsFrame(0x02, chunk));
    }
  });

  adbSocket.on('error', (err) => {
    console.error('[ADB TCP error]', err.message);
    cleanup();
  });

  adbSocket.on('close', () => {
    console.log('[ADB] Tunnel closed');
    cleanup();
  });
  socket.on('error', cleanup);
  socket.on('close', cleanup);

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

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
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i % 4];
        }
      }

      if (opcode === 0x08) {
        socket.write(encodeWsFrame(0x08, Buffer.alloc(0)));
        cleanup();
        return;
      }
      if (opcode === 0x09) {
        socket.write(encodeWsFrame(0x0a, payload));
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
  console.log(`DroidPocket ADB WebSocket bridge listening on :${PORT} -> ${ADB_HOST}:${ADB_PORT}`);
  if (!TOKEN) console.warn('WARNING: BRIDGE_TOKEN is not set - anyone with the URL can control the device.');
});

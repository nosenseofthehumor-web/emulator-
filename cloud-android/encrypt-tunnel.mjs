/**
 * Encrypts the live Cloudflare/Tailscale bridge URL + ephemeral token to an X25519 public key
 * derived from Vercel's WAKE_SECRET, so the uploaded GitHub Actions artifact is unreadable
 * to anyone except your Vercel backend — even on a public repository.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const X25519_SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');

const pubHex = (process.env.DROIDPOCKET_PUB_KEY || '').trim();
const fullUrl = (fs.readFileSync('/tmp/droidpocket-url.txt', 'utf8') || '').trim();
const outPath = process.argv[2] || '/tmp/droidpocket-artifact/tunnel.json';

fs.mkdirSync(new URL('.', `file://${outPath}`).pathname, { recursive: true });

if (pubHex && /^[0-9a-f]{64}$/i.test(pubHex)) {
  const recipientPub = crypto.createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, Buffer.from(pubHex, 'hex')]),
    format: 'der',
    type: 'spki',
  });
  const eph = crypto.generateKeyPairSync('x25519');
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: recipientPub });
  const aesKey = crypto.createHash('sha256').update(shared).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const ct = Buffer.concat([
    cipher.update(JSON.stringify({ url: fullUrl, ts: Date.now() }), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  const epkHex = eph.publicKey
    .export({ format: 'der', type: 'spki' })
    .subarray(X25519_SPKI_PREFIX.length)
    .toString('hex');

  const payloadJson = JSON.stringify({
    encrypted: true,
    epk: epkHex,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: ct.toString('hex'),
  });
  fs.writeFileSync(outPath, payloadJson);
  if (process.env.GITHUB_ACTIONS === 'true') {
    const b64 = Buffer.from(payloadJson, 'utf8').toString('base64');
    console.log(`::notice title=droidpocket-tunnel::${b64}`);
  }
  console.log('Encrypted bridge tunnel metadata written to', outPath);
} else {
  // Manual workflow trigger without Vercel public key: only store non-token base URL
  const baseUrl = fullUrl.split('?')[0];
  fs.writeFileSync(outPath, JSON.stringify({ encrypted: false, baseUrl, ts: Date.now() }));
  console.log('Manual run: base tunnel URL written (check BRIDGE_TOKEN secret if set).');
}

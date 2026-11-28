// Vercel serverless function: open  https://YOUR-APP.vercel.app/api/wake?key=SECRET
// to start your stopped Codespace (bookmark it on your phone).
// Env vars (Vercel -> Settings -> Environment Variables, NOT prefixed with VITE_):
//   GITHUB_PAT      fine-grained token, only this repo, permission "Codespaces lifecycle admin"
//   CODESPACE_NAME  e.g. fuzzy-space-giggle-abc123  (run `echo $CODESPACE_NAME` inside it)
//   WAKE_SECRET     any long random string
import crypto from 'node:crypto';

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const { GITHUB_PAT, CODESPACE_NAME, WAKE_SECRET } = process.env;
  if (!GITHUB_PAT || !CODESPACE_NAME || !WAKE_SECRET) {
    res.status(500).send('Not configured: set GITHUB_PAT, CODESPACE_NAME, WAKE_SECRET in Vercel.');
    return;
  }
  if (!same(req.query?.key ?? '', WAKE_SECRET)) {
    res.status(401).send('Unauthorized');
    return;
  }
  const base = `https://api.github.com/user/codespaces/${encodeURIComponent(CODESPACE_NAME)}`;
  const headers = {
    Authorization: `Bearer ${GITHUB_PAT}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  try {
    const info = await fetch(base, { headers });
    if (!info.ok) {
      res.status(502).send(`GitHub error ${info.status} while reading the Codespace.`);
      return;
    }
    const { state } = await info.json();
    if (state === 'Available' || state === 'Starting' || state === 'Queued' || state === 'Provisioning') {
      res.status(200).send(`Codespace is ${state}. If it was just started, wait 2-3 minutes, then open the app.`);
      return;
    }
    const start = await fetch(`${base}/start`, { method: 'POST', headers });
    if (!start.ok) {
      res.status(502).send(`GitHub error ${start.status} while starting the Codespace.`);
      return;
    }
    res.status(200).send('Starting your Codespace. Wait 2-3 minutes, then open the app.');
  } catch (e) {
    res.status(500).send('Request failed: ' + (e?.message || e));
  }
}

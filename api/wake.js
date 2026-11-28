// Vercel serverless function: open  https://YOUR-APP.vercel.app/api/wake?key=SECRET
// to start your stopped Codespace. Only needs the token permission
// "Codespaces lifecycle admin" (read and write).
// Env vars (Vercel -> Settings -> Environment Variables, NOT prefixed with VITE_):
//   GITHUB_PAT      token with Codespaces lifecycle admin on this repo
//   CODESPACE_NAME  e.g. curly-rotary-phone-jrgxp66999w3pgr4  (echo $CODESPACE_NAME in the Codespace)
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
    res.status(500).send('Not configured: set GITHUB_PAT, CODESPACE_NAME, WAKE_SECRET in Vercel (then redeploy).');
    return;
  }
  if (!same(req.query?.key ?? '', WAKE_SECRET)) {
    res.status(401).send('Unauthorized');
    return;
  }

  try {
    const r = await fetch(
      `https://api.github.com/user/codespaces/${encodeURIComponent(CODESPACE_NAME.trim())}/start`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${GITHUB_PAT.trim()}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'droidpocket-wake',
        },
      }
    );

    if (r.status === 200 || r.status === 202) {
      const info = await r.json().catch(() => ({}));
      res.status(200).send(`Codespace is ${info.state || 'starting'}. Wait 2-3 minutes, then open the app.`);
      return;
    }
    if (r.status === 304) {
      res.status(200).send('Codespace is already running.');
      return;
    }
    if (r.status === 409) {
      res.status(200).send('Codespace is busy starting or stopping. Wait a minute and try again.');
      return;
    }
    // Pass GitHub's own explanation through; it never contains your token.
    const body = await r.json().catch(() => ({}));
    res.status(502).send(`GitHub error ${r.status}: ${body.message || 'no details'}`);
  } catch (e) {
    res.status(500).send('Request failed: ' + (e?.message || e));
  }
}

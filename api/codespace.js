// Unified Vercel serverless endpoint for automatic Cloud Android 16 lifecycle:
// Supports BOTH:
//   1) GitHub Actions On-Demand KVM Runner (.github/workflows/cloud-android.yml — 4 vCPU / 16 GB RAM, Free, No Card!)
//   2) GitHub Codespaces (.devcontainer/devcontainer.json — 60 free hrs/mo)
//
// Endpoints:
//   GET  /api/codespace?action=status&key=SECRET[&backend=auto|actions|codespaces]
//   POST /api/codespace?action=start&key=SECRET[&backend=auto|actions|codespaces]
//   POST /api/codespace?action=stop&key=SECRET[&backend=auto|actions|codespaces]
//
// Vercel Environment Variables (Settings -> Environment Variables):
//   GITHUB_PAT      Fine-grained PAT:
//                     - For GitHub Actions backend: "Actions" (Read & Write) on your repo
//                     - For Codespaces backend: "Codespaces" + "Codespaces lifecycle admin" (Read & Write)
//   WAKE_SECRET     Any secret password (entered once in DroidPocket's Cloud tab)
// Optional:
//   BACKEND_MODE    "auto" (default), "actions", or "codespaces"
//   GITHUB_REPO     "owner/repo" (auto-detected on Vercel when deployed from GitHub!)
//   CODESPACE_NAME  Specific codespace name (auto-discovered if omitted)
//   ALLOWED_ORIGIN  Optional e.g. "https://your-app.vercel.app"
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const GH_API = 'https://api.github.com';
const WORKFLOW_FILE = 'cloud-android.yml';
const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');
const X25519_SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');

function sameSecret(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

function deriveKeyPairFromSecret(secret) {
  const seed = crypto
    .createHash('sha256')
    .update(`droidpocket-x25519:${secret}`)
    .digest();
  const priv = crypto.createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  const pubDer = crypto.createPublicKey(priv).export({ format: 'der', type: 'spki' });
  const pubHex = pubDer.subarray(X25519_SPKI_PREFIX.length).toString('hex');
  return { priv, pubHex };
}

/**
 * Stable per-user session id. Derived server-side from the user's code so the
 * code itself never appears in run names, artifact names, tunnels or logs.
 * Codes are never stored anywhere: knowing the code is what selects the session.
 */
function sessionIdFromCode(code, seed) {
  const value = String(code || '').trim();
  if (!value) return '';
  return crypto
    .createHash('sha256')
    .update(`droidpocket-session-v1:${seed}:${value}`)
    .digest('hex')
    .slice(0, 10);
}

function decryptTunnelBox(secret, box) {
  if (!box || !box.encrypted) return box?.baseUrl || '';
  const { priv } = deriveKeyPairFromSecret(secret);
  const epk = crypto.createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, Buffer.from(box.epk, 'hex')]),
    format: 'der',
    type: 'spki',
  });
  const shared = crypto.diffieHellman({ privateKey: priv, publicKey: epk });
  const aesKey = crypto.createHash('sha256').update(shared).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, Buffer.from(box.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(box.tag, 'hex'));
  const pt = Buffer.concat([decipher.update(Buffer.from(box.ct, 'hex')), decipher.final()]);
  const parsed = JSON.parse(pt.toString('utf8'));
  return parsed.url || '';
}

function extractFirstJsonFromZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const totalEntries = buf.readUInt16LE(eocd + 10);
  let ptr = cdOffset;
  for (let e = 0; e < totalEntries; e++) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;
    if (!name.endsWith('.json')) continue;
    const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    const out = method === 8 ? zlib.inflateRawSync(raw) : raw;
    return JSON.parse(out.toString('utf8'));
  }
  return null;
}

async function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return Object.fromEntries(new URLSearchParams(req.body));
    }
  }
  return await new Promise((resolve) => {
    let raw = '';
    req.on?.('data', (chunk) => {
      if (raw.length < 16384) raw += chunk.toString('utf8');
    });
    req.on?.('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(Object.fromEntries(new URLSearchParams(raw)));
      }
    });
    req.on?.('error', () => resolve({}));
  });
}

function ghHeaders(pat) {
  return {
    Authorization: `Bearer ${pat.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'droidpocket-lifecycle',
  };
}

async function resolveActionsRepo(pat) {
  const explicit = (process.env.GITHUB_REPO || '').trim();
  if (explicit && explicit.includes('/')) return explicit;

  const vOwner = (process.env.VERCEL_GIT_REPO_OWNER || '').trim();
  const vSlug = (process.env.VERCEL_GIT_REPO_SLUG || '').trim();
  if (vOwner && vSlug) return `${vOwner}/${vSlug}`;

  const r = await fetch(`${GH_API}/user/repos?sort=updated&per_page=25`, {
    headers: ghHeaders(pat),
  });
  if (!r.ok) {
    throw new Error(
      `Set GITHUB_REPO="owner/repo" in Vercel Environment Variables (auto-lookup returned ${r.status}).`
    );
  }
  const repos = await r.json().catch(() => []);
  if (!Array.isArray(repos) || repos.length === 0) {
    throw new Error('No repositories accessible to GITHUB_PAT. Set GITHUB_REPO="owner/repo" in Vercel.');
  }
  const match =
    repos.find((repo) => /emulator|droidpocket/i.test(repo.full_name || '')) || repos[0];
  return match.full_name;
}

// Friendly progress for the 2-4 minute cold start, so the UI can say
// "Restoring pre-booted Android 16..." instead of a bare "Booting".
const STEP_LABELS = [
  ['Join tailnet', 'Joining your Tailscale tailnet\u2026'],
  ['Reclaim Runner SSD Space', 'Freeing runner disk space\u2026'],
  ['Restore Pre-Booted Android 16', 'Downloading the Android 16 snapshot (~85 MB/s)\u2026'],
  ['Build & Seal Clean Quickboot', 'First run: baking the snapshot (~3 min, one time only)\u2026'],
  ['Save Clean Quickboot Snapshot', 'Saving the snapshot for instant future starts\u2026'],
  ['Boot Android 16 from Snapshot', 'Restoring pre-booted Android 16 + Play Store\u2026'],
  ['Publish encrypted tunnel endpoint', 'Opening the encrypted tunnel\u2026'],
  ['Run ADB WebSocket Bridge', 'Bridge is live'],
];
const progressCache = new Map();

async function readRunProgress(pat, repo, runId) {
  const cached = progressCache.get(runId);
  if (cached && Date.now() - cached.at < 8000) return cached.value;
  let value = null;
  try {
    const res = await fetch(`${GH_API}/repos/${repo}/actions/runs/${runId}/jobs?per_page=3`, {
      headers: ghHeaders(pat),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const steps = data.jobs?.[0]?.steps || [];
      const current = steps.find((st) => st.status === 'in_progress');
      if (current) {
        const hit = STEP_LABELS.find(([prefix]) => current.name.startsWith(prefix));
        const done = steps.filter((st) => st.conclusion === 'success').length;
        value = {
          step: current.name,
          label: hit ? hit[1] : current.name,
          done,
          total: steps.length,
        };
      }
    }
  } catch {
    value = null;
  }
  progressCache.set(runId, { at: Date.now(), value });
  if (progressCache.size > 40) progressCache.clear();
  return value;
}

async function readRunTunnelUrl(
  pat,
  repo,
  runId,
  secretSeed,
  artifactNames = ['droidpocket-tunnel']
) {
  // Fast path (~80ms pure GitHub JSON API): read X25519-encrypted check-run annotation
  try {
    const jobsRes = await fetch(`${GH_API}/repos/${repo}/actions/runs/${runId}/jobs?per_page=5`, {
      headers: ghHeaders(pat),
    });
    if (jobsRes.ok) {
      const jobsData = await jobsRes.json().catch(() => ({}));
      const jobId = jobsData.jobs?.[0]?.id;
      if (jobId) {
        const annRes = await fetch(`${GH_API}/repos/${repo}/check-runs/${jobId}/annotations`, {
          headers: ghHeaders(pat),
        });
        if (annRes.ok) {
          const anns = await annRes.json().catch(() => []);
          const match = Array.isArray(anns)
            ? anns.find((a) => a.title === 'droidpocket-tunnel' && a.message)
            : null;
          if (match) {
            const box = JSON.parse(Buffer.from(match.message.trim(), 'base64').toString('utf8'));
            const url = decryptTunnelBox(secretSeed, box);
            if (url) return url;
          }
        }
      }
    }
  } catch {
    // Fall through to artifact ZIP fallback
  }

  const r = await fetch(
    `${GH_API}/repos/${repo}/actions/runs/${runId}/artifacts?per_page=10`,
    { headers: ghHeaders(pat) }
  );
  if (!r.ok) return '';
  const data = await r.json().catch(() => ({}));
  const artifacts = Array.isArray(data.artifacts) ? data.artifacts : [];
  const tunnelArt = artifacts.find((a) => artifactNames.includes(a.name) && !a.expired);
  if (!tunnelArt?.archive_download_url) return '';

  let zipRes = await fetch(tunnelArt.archive_download_url, {
    headers: ghHeaders(pat),
    redirect: 'manual',
  });
  const redirectLoc = zipRes.headers.get('location');
  if (redirectLoc) {
    zipRes = await fetch(redirectLoc);
  }
  if (!zipRes.ok) return '';
  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  const box = extractFirstJsonFromZip(zipBuf);
  if (!box) return '';
  try {
    return decryptTunnelBox(secretSeed, box);
  } catch {
    return '';
  }
}

async function handleActionsLifecycle(pat, action, secretSeed, session = '') {
  // Each user's runner carries their session id in its run name, which is the
  // whole "database": no user can see, join or cancel another user's runner.
  const tunnelNames = session
    ? [`droidpocket-tunnel-${session}`]
    : ['droidpocket-tunnel', 'droidpocket-tunnel-shared'];
  const repo = await resolveActionsRepo(pat);
  const runsRes = await fetch(
    `${GH_API}/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=20`,
    { headers: ghHeaders(pat) }
  );
  if (runsRes.status === 403) {
    const needed = runsRes.headers.get('x-accepted-github-permissions') || 'actions=write';
    throw new Error(
      `GitHub 403 Forbidden: your GITHUB_PAT in Vercel is missing permission (${needed}). Generate a token at github.com/settings/tokens/new?description=DroidPocket&scopes=repo,workflow,codespace (or grant Repository -> Actions: Read & write on a fine-grained PAT), update GITHUB_PAT in Vercel, and redeploy.`
    );
  }
  if (!runsRes.ok) {
    const errBody = await runsRes.json().catch(() => ({}));
    if (runsRes.status === 404) {
      throw new Error(
        `Workflow .github/workflows/${WORKFLOW_FILE} not found on ${repo} (push this branch to your default branch & grant "Actions: Read and write" on GITHUB_PAT).`
      );
    }
    throw new Error(`GitHub Actions error ${runsRes.status}: ${errBody.message || 'failed'}`);
  }

  const runsData = await runsRes.json().catch(() => ({}));
  const allRuns = Array.isArray(runsData.workflow_runs) ? runsData.workflow_runs : [];
  const runs = session
    ? allRuns.filter((r) => String(r.display_title || '').includes(session))
    : allRuns;
  const activeRun = runs.find(
    (r) => r.status === 'in_progress' || r.status === 'queued' || r.status === 'waiting'
  );

  if (action === 'status') {
    if (!activeRun) {
      return {
        status: 200,
        payload: {
          ok: true,
          configured: true,
          backend: 'actions',
          action: 'status',
          state: 'Shutdown',
          codespaceName: `${repo} (Actions)`,
          defaultBridgeUrl: '',
          machine: '4-core x86_64 · 16 GB RAM (GitHub Actions KVM)',
          message: `GitHub Actions Android 16 runner on ${repo} is idle (ready to start).`,
        },
      };
    }

    const tunnelUrl =
      activeRun.status === 'in_progress'
        ? await readRunTunnelUrl(pat, repo, activeRun.id, secretSeed, tunnelNames)
        : '';
    const state = tunnelUrl
      ? 'Available'
      : activeRun.status === 'in_progress'
        ? 'Booting'
        : 'Queued';
    const progress =
      !tunnelUrl && activeRun.status === 'in_progress'
        ? await readRunProgress(pat, repo, activeRun.id)
        : null;
    return {
      status: 200,
      payload: {
        ok: true,
        configured: true,
        backend: 'actions',
        action: 'status',
        state,
        session,
        ...(progress ? { progress } : {}),
        runId: activeRun.id,
        codespaceName: `${repo}#${activeRun.run_number || activeRun.id}`,
        defaultBridgeUrl: tunnelUrl,
        machine: '4-core x86_64 · 16 GB RAM (GitHub Actions KVM)',
        message: tunnelUrl
          ? 'GitHub Actions Android 16 runner is live!'
          : `GitHub Actions runner is ${state.toLowerCase()} Android 16 + Google Play...`,
      },
    };
  }

  if (action === 'start' || action === 'wake') {
    if (activeRun) {
      const tunnelUrl =
        activeRun.status === 'in_progress'
          ? await readRunTunnelUrl(pat, repo, activeRun.id, secretSeed)
          : '';
      const state = tunnelUrl ? 'Available' : 'Starting';
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'actions',
          action: 'start',
          state,
          runId: activeRun.id,
          codespaceName: `${repo}#${activeRun.run_number || activeRun.id}`,
          defaultBridgeUrl: tunnelUrl,
          message: tunnelUrl
            ? 'Android 16 runner is ready!'
            : 'Android 16 runner is booting (4 vCPU / 16 GB RAM)...',
        },
      };
    }

    // Look up repository default branch
    const repoRes = await fetch(`${GH_API}/repos/${repo}`, { headers: ghHeaders(pat) });
    const repoInfo = repoRes.ok ? await repoRes.json().catch(() => ({})) : {};
    const ref = process.env.GITHUB_REF_NAME || repoInfo.default_branch || 'main';
    const { pubHex } = deriveKeyPairFromSecret(secretSeed);
    const defaultWarmSec = repoInfo.private ? '900' : '2700';

    const dispRes = await fetch(
      `${GH_API}/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
      {
        method: 'POST',
        headers: { ...ghHeaders(pat), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref,
          inputs: {
            pub_key: pubHex,
            idle_stop_sec: defaultWarmSec,
            session,
          },
        }),
      }
    );

    if (dispRes.status === 204 || dispRes.ok) {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'actions',
          action: 'start',
          state: 'Starting',
          session,
          codespaceName: `${repo} (Actions)`,
          defaultBridgeUrl: '',
          message: `Dispatched free 4-core Android 16 + Google Play runner on ${repo} (${ref}).`,
        },
      };
    }

    if (dispRes.status === 403) {
      const needed = dispRes.headers.get('x-accepted-github-permissions') || 'actions=write';
      return {
        status: 403,
        payload: {
          ok: false,
          backend: 'actions',
          action: 'start',
          message: `GitHub 403 Forbidden: your GITHUB_PAT in Vercel needs "${needed}". Create a token at github.com/settings/tokens/new?description=DroidPocket&scopes=repo,workflow,codespace, update GITHUB_PAT in Vercel, and redeploy.`,
        },
      };
    }

    const errBody = await dispRes.json().catch(() => ({}));
    return {
      status: 502,
      payload: {
        ok: false,
        backend: 'actions',
        action: 'start',
        message: `GitHub Actions dispatch error ${dispRes.status}: ${errBody.message || 'grant Actions Read & Write to GITHUB_PAT'}`,
      },
    };
  }

  if (action === 'stop' || action === 'sleep') {
    const activeList = runs.filter(
      (r) => r.status === 'in_progress' || r.status === 'queued' || r.status === 'waiting'
    );
    if (activeList.length === 0) {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'actions',
          action: 'stop',
          state: 'Shutdown',
          message: 'GitHub Actions runner is already stopped.',
        },
      };
    }
    // Prefer the authenticated bridge shutdown: it ends the bridge step
    // normally and lets the workflow persist the stopped VM. Cancelling a job
    // immediately gives cleanup only a short grace period for multi-GB disks.
    await Promise.all(activeList.map(async (r) => {
      const tunnel = r.status === 'in_progress'
        ? await readRunTunnelUrl(pat, repo, r.id, secretSeed, tunnelNames)
        : '';
      if (tunnel) {
        try {
          const url = new URL(tunnel);
          if (url.protocol !== 'https:') throw new Error('Expected HTTPS bridge');
          url.pathname = '/lifecycle';
          const result = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'stop-now' }),
            signal: AbortSignal.timeout(10000),
          });
          if (result.ok) return;
        } catch {
          // Unreachable/booting runner: best-effort cleanup still runs on cancel.
        }
      }
      const cancelled = await fetch(`${GH_API}/repos/${repo}/actions/runs/${r.id}/cancel`, {
        method: 'POST',
        headers: ghHeaders(pat),
      });
      if (!cancelled.ok) throw new Error(`Could not stop runner (${cancelled.status})`);
    }));
    return {
      status: 200,
      payload: {
        ok: true,
        backend: 'actions',
        action: 'stop',
        state: 'ShuttingDown',
        message: `Stopping ${activeList.length} active GitHub Actions Android runner(s).`,
      },
    };
  }

  return {
    status: 400,
    payload: { ok: false, message: `Unknown action "${action}".` },
  };
}

function buildCodespaceBridgeUrl(codespaceName) {
  if (!codespaceName) return '';
  const base = `https://${codespaceName}-7860.app.github.dev`;
  // The bridge refuses a token-less upgrade when BRIDGE_TOKEN is set, and the
  // Codespaces backend has no encrypted-publish step like the Actions one, so
  // the token has to be appended here or the browser has to paste it by hand.
  const token = (process.env.BRIDGE_TOKEN || '').trim();
  return token ? `${base}/?token=${encodeURIComponent(token)}` : base;
}

async function resolveCodespace(pat, configuredName, configuredRepo) {
  const trimmedName = (configuredName || '').trim();
  if (trimmedName) {
    const r = await fetch(`${GH_API}/user/codespaces/${encodeURIComponent(trimmedName)}`, {
      headers: ghHeaders(pat),
    });
    if (r.ok) return await r.json();
    if (r.status !== 404) {
      const errBody = await r.json().catch(() => ({}));
      throw new Error(`GitHub error ${r.status}: ${errBody.message || 'unable to query codespace'}`);
    }
  }

  const listRes = await fetch(`${GH_API}/user/codespaces?per_page=30`, {
    headers: ghHeaders(pat),
  });
  if (!listRes.ok) return null;
  const data = await listRes.json().catch(() => ({}));
  const list = Array.isArray(data.codespaces) ? data.codespaces : [];
  if (list.length === 0) return null;

  const repoFilter = (configuredRepo || '').trim().toLowerCase();
  const candidates = repoFilter
    ? list.filter((c) => String(c.repository?.full_name || '').toLowerCase() === repoFilter)
    : list;
  const pool = candidates.length > 0 ? candidates : list;

  pool.sort((a, b) => {
    const aMatch = /emulator|droidpocket/i.test(a.repository?.full_name || '') ? 1 : 0;
    const bMatch = /emulator|droidpocket/i.test(b.repository?.full_name || '') ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    return (
      Date.parse(b.last_used_at || b.updated_at || 0) -
      Date.parse(a.last_used_at || a.updated_at || 0)
    );
  });

  return pool[0];
}

async function handleCodespaceBackend(pat, cs, action) {
  const name = cs.name;
  const currentState = cs.state || 'Unknown';
  const defaultBridgeUrl = buildCodespaceBridgeUrl(name);

  if (action === 'status') {
    return {
      status: 200,
      payload: {
        ok: true,
        configured: true,
        backend: 'codespaces',
        action: 'status',
        state: currentState,
        codespaceName: name,
        defaultBridgeUrl,
        machine: cs.machine?.display_name || cs.machine?.name || '',
        message: `Codespace ${name} is ${currentState}.`,
      },
    };
  }

  if (action === 'start' || action === 'wake') {
    if (currentState === 'Available') {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'start',
          state: 'Available',
          codespaceName: name,
          defaultBridgeUrl,
          message: 'Codespace is already running.',
        },
      };
    }
    if (currentState === 'Starting' || currentState === 'Queued' || currentState === 'Provisioning') {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'start',
          state: currentState,
          codespaceName: name,
          defaultBridgeUrl,
          message: `Codespace is already ${currentState.toLowerCase()}.`,
        },
      };
    }
    if (currentState === 'ShuttingDown') {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'start',
          state: 'ShuttingDown',
          retryAfterSec: 5,
          codespaceName: name,
          defaultBridgeUrl,
          message: 'Codespace is finishing shutdown; retry start in a few seconds.',
        },
      };
    }

    const r = await fetch(`${GH_API}/user/codespaces/${encodeURIComponent(name)}/start`, {
      method: 'POST',
      headers: ghHeaders(pat),
    });

    if (r.status === 200 || r.status === 202 || r.status === 304) {
      const info = await r.json().catch(() => ({}));
      const nextState = info.state || (r.status === 304 ? 'Available' : 'Starting');
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'start',
          state: nextState,
          codespaceName: name,
          defaultBridgeUrl,
          message: `Codespace is ${nextState}. Android 16 + Bridge will auto-start shortly.`,
        },
      };
    }
    if (r.status === 409) {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'start',
          state: 'ShuttingDown',
          retryAfterSec: 5,
          codespaceName: name,
          defaultBridgeUrl,
          message: 'Codespace is busy transitioning; retrying shortly.',
        },
      };
    }
    if (r.status === 403) {
      const needed =
        r.headers.get('x-accepted-github-permissions') || 'codespaces_lifecycle_admin=write';
      return {
        status: 403,
        payload: {
          ok: false,
          backend: 'codespaces',
          action: 'start',
          codespaceName: name,
          message: `GitHub 403 Forbidden on Codespace "${name}": your GITHUB_PAT in Vercel is missing "${needed}". Under GitHub token Account permissions, enable BOTH "Codespaces" AND "Codespaces lifecycle admin: Read & write" (or create a classic token with repo, workflow, codespace scopes), update GITHUB_PAT in Vercel, and redeploy.`,
        },
      };
    }

    const errBody = await r.json().catch(() => ({}));
    return {
      status: 502,
      payload: {
        ok: false,
        backend: 'codespaces',
        action: 'start',
        codespaceName: name,
        message: `GitHub start error ${r.status}: ${errBody.message || 'no details'}`,
      },
    };
  }

  if (action === 'stop' || action === 'sleep') {
    if (currentState === 'Shutdown' || currentState === 'ShuttingDown' || currentState === 'Archived') {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'stop',
          state: currentState,
          codespaceName: name,
          defaultBridgeUrl,
          message: `Codespace is already ${currentState}.`,
        },
      };
    }

    const r = await fetch(`${GH_API}/user/codespaces/${encodeURIComponent(name)}/stop`, {
      method: 'POST',
      headers: ghHeaders(pat),
    });

    if (r.status === 200 || r.status === 202 || r.status === 304) {
      const info = await r.json().catch(() => ({}));
      const nextState = info.state || 'ShuttingDown';
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'stop',
          state: nextState,
          codespaceName: name,
          defaultBridgeUrl,
          message: `Codespace is stopping (${nextState}) to save free quota.`,
        },
      };
    }
    if (r.status === 409) {
      return {
        status: 200,
        payload: {
          ok: true,
          backend: 'codespaces',
          action: 'stop',
          state: 'Transitioning',
          codespaceName: name,
          defaultBridgeUrl,
          message: 'Codespace is currently transitioning state.',
        },
      };
    }

    const errBody = await r.json().catch(() => ({}));
    return {
      status: 502,
      payload: {
        ok: false,
        backend: 'codespaces',
        action: 'stop',
        codespaceName: name,
        message: `GitHub stop error ${r.status}: ${errBody.message || 'no details'}`,
      },
    };
  }

  return {
    status: 400,
    payload: { ok: false, message: `Unknown action "${action}". Use status, start, or stop.` },
  };
}

export async function runCodespaceLifecycle(req, res, forcedAction) {
  const allowedOrigin = (process.env.ALLOWED_ORIGIN || '').trim();
  const reqOrigin = req.headers?.origin || '';
  if (allowedOrigin && reqOrigin === allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Wake-Key');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const body = await parseBody(req);
  const query = req.query || {};
  const action = String(forcedAction || query.action || body.action || 'status').toLowerCase();
  // A backend pinned in Vercel (BACKEND_MODE=actions|codespaces) is the source of
  // truth: a stale "codespaces" choice cached in the browser's localStorage used
  // to override it and send people down the 20-minute Codespaces path.
  const configuredBackend = String(process.env.BACKEND_MODE || 'auto').toLowerCase().trim();
  const pinnedBackend =
    configuredBackend === 'actions' || configuredBackend === 'codespaces' ? configuredBackend : '';
  const requestedBackend = String(
    pinnedBackend || query.backend || body.backend || configuredBackend || 'auto'
  ).toLowerCase();

  const wantsJson =
    query.format === 'json' ||
    String(req.headers?.accept || '').includes('application/json') ||
    Boolean(body.action);

  const respond = (status, payload) => {
    if (wantsJson) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(status).send(JSON.stringify(payload));
    } else {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.status(status).send(payload.message || JSON.stringify(payload));
    }
  };

  const { GITHUB_PAT, CODESPACE_NAME, GITHUB_REPO, WAKE_SECRET } = process.env;
  if (!GITHUB_PAT) {
    respond(500, {
      ok: false,
      configured: false,
      message:
        'Not configured: set GITHUB_PAT and WAKE_SECRET in Vercel Environment Variables, then redeploy.',
    });
    return;
  }

  const secretSeed = (WAKE_SECRET || allowedOrigin || GITHUB_PAT).trim();
  // The user's code picks their session; it is hashed with the server seed so a
  // session id cannot be forged from a code without this deployment's secrets.
  const providedCode = String(
    query.code || req.headers?.['x-session-code'] || body.code || ''
  ).trim();
  // A session id may also arrive directly (stop webhook handed to the runner by
  // the browser): it is a hash, so it reveals nothing about the code. Validated
  // to hex so it can only ever be used as an exact run-name match.
  const providedSessionId = String(query.session || body.session || '')
    .trim()
    .toLowerCase();
  const session =
    sessionIdFromCode(providedCode, secretSeed) ||
    (/^[0-9a-f]{10}$/.test(providedSessionId) ? providedSessionId : '');
  // Per-session tunnel encryption: one session's published URL cannot be
  // decrypted with another session's key material.
  const sessionSeed = session ? `${secretSeed}:${session}` : secretSeed;
  const stopSig = crypto
    .createHmac('sha256', secretSeed)
    .update('droidpocket-stop-v1')
    .digest('hex')
    .slice(0, 32);

  const providedKey = String(query.key || req.headers?.['x-wake-key'] || body.key || '').trim();
  const providedStopSig = String(query.stop_sig || body.stop_sig || '').trim();

  const secFetch = String(req.headers?.['sec-fetch-site'] || '');
  const referer = String(req.headers?.referer || '');
  const hostHeader = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '');
  const expectedHost = allowedOrigin ? new URL(allowedOrigin).host : '';

  const keyValid = Boolean(WAKE_SECRET && sameSecret(providedKey, WAKE_SECRET.trim()));
  const stopSigValid =
    (action === 'stop' || action === 'sleep') && sameSecret(providedStopSig, stopSig);
  const sameOriginAllowed =
    Boolean(allowedOrigin) &&
    secFetch === 'same-origin' &&
    (reqOrigin === allowedOrigin ||
      referer.startsWith(`${allowedOrigin}/`) ||
      referer === allowedOrigin ||
      (expectedHost && hostHeader === expectedHost));

  if (!keyValid && !stopSigValid && !sameOriginAllowed) {
    if (WAKE_SECRET || allowedOrigin) {
      respond(401, {
        ok: false,
        configured: true,
        requiresKey: Boolean(WAKE_SECRET),
        message: 'Unauthorized: open from your configured Vercel domain or enter WAKE_SECRET.',
      });
      return;
    }
    respond(500, {
      ok: false,
      configured: false,
      message: 'Set WAKE_SECRET or ALLOWED_ORIGIN in Vercel Environment Variables.',
    });
    return;
  }

  const attachStopToken = (payload) =>
    payload && payload.ok
      ? {
          ...payload,
          stopToken: stopSig,
          ...(pinnedBackend && payload.backend !== pinnedBackend
            ? { backend: pinnedBackend, backendOverride: pinnedBackend }
            : {}),
        }
      : payload;

  try {
    if (requestedBackend === 'actions') {
      const out = await handleActionsLifecycle(GITHUB_PAT, action, sessionSeed, session);
      respond(out.status, attachStopToken(out.payload));
      return;
    }

    if (requestedBackend === 'codespaces') {
      const cs = await resolveCodespace(GITHUB_PAT, CODESPACE_NAME, GITHUB_REPO);
      if (!cs) {
        respond(404, {
          ok: false,
          backend: 'codespaces',
          message:
            'No Codespace found on your GitHub account. Switch backend to "GitHub Actions (Free 4-Core)" or create a Codespace.',
        });
        return;
      }
      const out = await handleCodespaceBackend(GITHUB_PAT, cs, action);
      respond(out.status, attachStopToken(out.payload));
      return;
    }

    // "auto" mode: try Codespace first if one exists; if Codespace returns 403 (missing lifecycle permission),
    // automatically fall back to GitHub Actions runner before reporting an error!
    const cs = await resolveCodespace(GITHUB_PAT, CODESPACE_NAME, GITHUB_REPO).catch(() => null);
    if (cs) {
      const csOut = await handleCodespaceBackend(GITHUB_PAT, cs, action);
      if (csOut.status !== 403) {
        respond(csOut.status, attachStopToken(csOut.payload));
        return;
      }
      try {
        const actOut = await handleActionsLifecycle(GITHUB_PAT, action, sessionSeed, session);
        if (actOut.status < 400) {
          respond(actOut.status, attachStopToken(actOut.payload));
          return;
        }
      } catch {
        // Return the clear Codespace 403 message below
      }
      respond(csOut.status, csOut.payload);
      return;
    }

    const out = await handleActionsLifecycle(GITHUB_PAT, action, sessionSeed, session);
    respond(out.status, attachStopToken(out.payload));
  } catch (err) {
    respond(500, {
      ok: false,
      message: err?.message || String(err),
    });
  }
}

export default async function handler(req, res) {
  return runCodespaceLifecycle(req, res);
}

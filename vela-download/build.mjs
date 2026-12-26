#!/usr/bin/env node
/**
 * Vela download site build.
 *
 * The Windows package is produced by the Windows CI job and published to the
 * `vela-artifact` branch as a manifest plus 40 MB pieces (GitHub rejects a
 * single file above 100 MB). This script runs on the Vercel build machine: it
 * reads the manifest, downloads the pieces, checks the byte count and SHA-256,
 * and writes one plain `.exe` into the static output directory. Visitors get a
 * normal direct download; there is no client-side assembly and no GitHub link.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'nosenseofthehumor-web/emulator-';
const REF = 'vela-artifact';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = path.join(HERE, 'index.html');
const OUT_DIR = path.join(HERE, 'public');

async function fetchBytes(url, label) {
  const response = await fetch(url, { redirect: 'follow', cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Could not download ${label}: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  console.log(`${label}: ${buffer.length.toLocaleString('en-US')} bytes`);
  return buffer;
}

/**
 * Resolve the current vela-artifact commit. Fetching through the branch name
 * can return a cached manifest for a few minutes after a new build; a commit
 * SHA is immutable and always points at the package the manifest describes.
 */
async function resolveArtifactRef() {
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/git/ref/heads/${REF}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'vela-download-build',
      },
      cache: 'no-store',
    });
    if (response.ok) {
      const payload = await response.json();
      const sha = payload && payload.object && payload.object.sha;
      if (typeof sha === 'string' && /^[a-f0-9]{40}$/i.test(sha)) {
        console.log(`Artifact ref: ${sha}`);
        return sha;
      }
    }
  } catch (error) {
    console.warn(`Could not resolve the artifact commit: ${error.message}`);
  }
  console.warn(`Falling back to the ${REF} branch.`);
  return REF;
}

async function readManifest(ref) {
  const url = `https://github.com/${REPO}/raw/${ref}/manifest.json`;
  const buffer = await fetchBytes(url, 'manifest.json');
  const manifest = JSON.parse(buffer.toString('utf8'));
  if (
    !manifest ||
    typeof manifest.name !== 'string' ||
    !/^VelaBrowser-\d+\.\d+\.\d+-portable\.exe$/.test(manifest.name) ||
    !Number.isInteger(manifest.size) ||
    !/^[a-f0-9]{64}$/i.test(String(manifest.sha256 || '')) ||
    !Number.isInteger(manifest.parts) ||
    manifest.parts < 1 ||
    manifest.parts > 20
  ) {
    throw new Error('The artifact manifest is incomplete or invalid.');
  }
  return manifest;
}

async function loadLocalPackage() {
  const file = process.env.VELA_LOCAL_EXE;
  if (!file) return null;
  console.log(`Using local package ${file}`);
  const bytes = await readFile(file);
  return {
    name: path.basename(file),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes,
  };
}

async function loadRemotePackage() {
  const ref = await resolveArtifactRef();
  const manifest = await readManifest(ref);
  const chunks = [];
  for (let index = 0; index < manifest.parts; index += 1) {
    const part = `part-${String(index).padStart(3, '0')}.bin`;
    chunks.push(await fetchBytes(`https://github.com/${REPO}/raw/${ref}/${part}`, part));
  }
  return {
    name: manifest.name,
    size: manifest.size,
    sha256: String(manifest.sha256).toLowerCase(),
    bytes: Buffer.concat(chunks),
  };
}

function formatSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderPage(pkg) {
  const version = pkg.name.match(/^VelaBrowser-(\d+\.\d+\.\d+)-portable\.exe$/)?.[1] || '0.0.0';
  const replacements = {
    '{{FILE_NAME}}': pkg.name,
    '{{VERSION}}': version,
    '{{SIZE_BYTES}}': pkg.size.toLocaleString('en-US'),
    '{{SIZE_LABEL}}': formatSize(pkg.size),
    '{{SHA256}}': pkg.sha256,
  };
  return readFile(TEMPLATE, 'utf8').then((template) => {
    let html = template;
    for (const [token, value] of Object.entries(replacements)) {
      html = html.split(token).join(value);
    }
    if (html.includes('{{')) {
      throw new Error('The download page still contains an unreplaced placeholder.');
    }
    return html;
  });
}

async function main() {
  const pkg = (await loadLocalPackage()) || (await loadRemotePackage());

  if (pkg.bytes.length !== pkg.size) {
    throw new Error(
      `Package is ${pkg.bytes.length.toLocaleString('en-US')} bytes, expected ${pkg.size.toLocaleString('en-US')}`,
    );
  }

  const sha256 = createHash('sha256').update(pkg.bytes).digest('hex');
  if (sha256 !== pkg.sha256) {
    throw new Error(`SHA-256 mismatch: got ${sha256}, expected ${pkg.sha256}`);
  }
  if (pkg.bytes.subarray(0, 2).toString('ascii') !== 'MZ') {
    throw new Error('Downloaded payload is not a Windows executable (missing MZ header)');
  }

  const html = await renderPage(pkg);
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(path.join(OUT_DIR, pkg.name), pkg.bytes);
  await writeFile(path.join(OUT_DIR, 'index.html'), html);
  await writeFile(
    path.join(OUT_DIR, `${pkg.name}.sha256`),
    `${sha256}  ${pkg.name}\n`,
    'utf8',
  );

  console.log(`Wrote ${path.join(OUT_DIR, pkg.name)}`);
  console.log(`Size: ${pkg.size.toLocaleString('en-US')} bytes`);
  console.log(`SHA-256: ${sha256}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

#!/usr/bin/env node
/**
 * Vela download site build.
 *
 * The Windows package is produced by the Windows CI job and published to the
 * `vela-artifact` branch in three 40 MB pieces (GitHub rejects any single file
 * above 100 MB, and this repository also keeps generated binaries out of its
 * normal history). This script runs on the Vercel build machine: it downloads
 * the three pieces, checks the byte count and SHA-256 against the manifest,
 * and writes one plain `.exe` into the static output directory. Visitors get a
 * normal direct download from Vercel; no JavaScript assembly, no GitHub links.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'nosenseofthehumor-web/emulator-';
const REF = 'vela-artifact';
const PARTS = ['part-000.bin', 'part-001.bin', 'part-002.bin'];
const FILE_NAME = 'VelaBrowser-0.2.0-portable.exe';
const EXPECTED_SIZE = 97_622_196;
const EXPECTED_SHA256 =
  'd1d111dc15f5caefbd65165c5ffc11d3e5a41ab356fcf803d9f7a055c8f0a47c';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HERE, 'public');
const OUT_FILE = path.join(OUT_DIR, FILE_NAME);

async function downloadPart(part) {
  const url = `https://github.com/${REPO}/raw/${REF}/${part}`;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`Could not download ${part}: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  console.log(`${part}: ${buffer.length.toLocaleString('en-US')} bytes`);
  return buffer;
}

async function loadBytes() {
  // Local verification helper: point at the already-built package instead of
  // downloading it again. Vercel never sets this.
  if (process.env.VELA_LOCAL_EXE) {
    console.log(`Using local package ${process.env.VELA_LOCAL_EXE}`);
    return readFile(process.env.VELA_LOCAL_EXE);
  }

  const chunks = [];
  for (const part of PARTS) {
    chunks.push(await downloadPart(part));
  }
  return Buffer.concat(chunks);
}

async function main() {
  const bytes = await loadBytes();

  const size = bytes.length;
  if (size !== EXPECTED_SIZE) {
    throw new Error(
      `Package is ${size.toLocaleString('en-US')} bytes, expected ${EXPECTED_SIZE.toLocaleString('en-US')}`,
    );
  }

  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== EXPECTED_SHA256) {
    throw new Error(`SHA-256 mismatch: got ${sha256}`);
  }

  if (bytes.subarray(0, 2).toString('ascii') !== 'MZ') {
    throw new Error('Downloaded payload is not a Windows executable (missing MZ header)');
  }

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(OUT_FILE, bytes);
  await copyFile(path.join(HERE, 'index.html'), path.join(OUT_DIR, 'index.html'));
  await writeFile(
    path.join(OUT_DIR, `${FILE_NAME}.sha256`),
    `${sha256}  ${FILE_NAME}\n`,
    'utf8',
  );

  console.log(`Wrote ${OUT_FILE}`);
  console.log(`Size: ${size.toLocaleString('en-US')} bytes`);
  console.log(`SHA-256: ${sha256}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

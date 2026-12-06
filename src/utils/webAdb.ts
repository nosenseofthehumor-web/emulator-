import {
  Adb,
  type AdbCredentialStore,
  AdbDaemonTransport,
  type AdbFrameBuffer,
  AdbPacket,
  AdbPacketSerializeStream,
  type AdbPrivateKey,
} from '@yume-chan/adb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';
import { PackageManager, PackageManagerInstallSession } from '@yume-chan/android-bin';
import JSZip from 'jszip';
import {
  DuplexStreamFactory,
  MaybeConsumable,
  pipeFrom,
  ReadableStream as AdbReadableStream,
  StructDeserializeStream,
} from '@yume-chan/stream-extra';

function blobToAdbStream(blob: Blob): AdbReadableStream<Uint8Array> {
  const reader = blob.stream().getReader();
  return new AdbReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      if (value) {
        controller.enqueue(value);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}

export interface ConnectedDeviceInfo {
  serial: string;
  model: string;
  manufacturer: string;
  androidVersion: string;
  abi: string;
  screenWidth: number;
  screenHeight: number;
  transportKind: 'usb' | 'cloud';
}

export interface RemoteFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
}

export const DEFAULT_CLOUD_ADB_URL = (import.meta.env.VITE_CLOUD_ADB_URL || '').trim();

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator && Boolean(AdbDaemonWebUsbDeviceManager.BROWSER);
}

async function drainText(stream: AdbReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

/** Runs a shell command and returns stdout + stderr (so errors are visible instead of silently lost). */
export async function runAdbShell(adb: Adb, command: string): Promise<string> {
  if (adb.subprocess.shellProtocol) {
    const proc = await adb.subprocess.shellProtocol.spawn(command);
    const [out, err] = await Promise.all([drainText(proc.stdout), drainText(proc.stderr)]);
    return out + err;
  }
  return adb.subprocess.noneProtocol.spawnWaitText(command);
}

async function readConnectedDeviceInfo(
  adb: Adb,
  serial: string,
  fallbackModel: string,
  transportKind: 'usb' | 'cloud',
  onStep?: (step: string) => void
): Promise<ConnectedDeviceInfo> {
  onStep?.('Reading device properties...');
  const [model, manufacturer, androidVersion, abi, wmSizeRaw] = await Promise.all([
    adb.getProp('ro.product.model').catch(() => fallbackModel),
    adb.getProp('ro.product.manufacturer').catch(() => ''),
    adb.getProp('ro.build.version.release').catch(() => 'Android'),
    adb.getProp('ro.product.cpu.abi').catch(() => 'arm64-v8a'),
    runAdbShell(adb, 'wm size').catch(() => ''),
  ]);

  let screenWidth = 1080;
  let screenHeight = 2400;
  const sizeMatch = wmSizeRaw.match(/(\d+)\s*x\s*(\d+)/);
  if (sizeMatch) {
    screenWidth = Number(sizeMatch[1]) || 1080;
    screenHeight = Number(sizeMatch[2]) || 2400;
  }

  return {
    serial,
    model: model.trim() || fallbackModel,
    manufacturer: manufacturer.trim(),
    androidVersion: androidVersion.trim() || 'Android',
    abi: abi.trim(),
    screenWidth,
    screenHeight,
    transportKind,
  };
}

export async function connectWebAdbDevice(
  onStep?: (step: string) => void
): Promise<{ adb: Adb; info: ConnectedDeviceInfo }> {
  const manager = AdbDaemonWebUsbDeviceManager.BROWSER;
  if (!manager) {
    throw new Error('WebUSB is not supported in this browser. Use Chrome, Edge, or Brave on desktop.');
  }

  onStep?.('Select your Android device in the browser USB prompt...');
  const device = await manager.requestDevice();
  if (!device) {
    throw new Error('No Android device was selected.');
  }

  onStep?.('Opening USB ADB interface...');
  let connection;
  try {
    connection = await device.connect();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('claim') || msg.toLowerCase().includes('busy')) {
      throw new Error(
        'USB interface is busy. Close Android Studio / local "adb server" (run "adb kill-server") and try again.'
      );
    }
    throw err;
  }

  onStep?.('Check your phone screen and tap "Allow USB debugging"...');
  const credentialStore = new AdbWebCredentialStore('DroidPocket');
  const transport = await AdbDaemonTransport.authenticate({
    serial: device.serial,
    connection,
    credentialStore,
  });

  const adb = new Adb(transport);
  const info = await readConnectedDeviceInfo(
    adb,
    device.serial,
    device.name || 'Android Device',
    'usb',
    onStep
  );
  return { adb, info };
}

export function normalizeWsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://')) return `wss://${trimmed.slice(8)}`;
  if (trimmed.startsWith('http://')) return `ws://${trimmed.slice(7)}`;
  if (/^wss?:\/\//i.test(trimmed)) return trimmed;
  return `wss://${trimmed}`;
}

export async function connectRemoteWsAdb(
  rawUrl: string,
  onStep?: (step: string) => void,
  stopWebhookUrl?: string
): Promise<{ adb: Adb; info: ConnectedDeviceInfo }> {
  let wsUrl = normalizeWsUrl(rawUrl);
  if (!wsUrl) {
    throw new Error('Enter a valid WebSocket bridge URL (e.g. wss://...-7860.app.github.dev).');
  }
  if (stopWebhookUrl) {
    try {
      const parsed = new URL(wsUrl);
      parsed.searchParams.set('stop_hook', stopWebhookUrl);
      wsUrl = parsed.toString();
    } catch {
      // Ignore malformed URL
    }
  }

  onStep?.(`Connecting to ${wsUrl.split('?')[0]}...`);
  const socket = new WebSocket(wsUrl);
  socket.binaryType = 'arraybuffer';

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error('WebSocket connection timed out. Ensure port 7860 is Public and bridge.mjs is running.'));
    }, 10000);

    socket.onopen = () => {
      clearTimeout(timeout);
      resolve();
    };
    socket.onerror = () => {
      clearTimeout(timeout);
      const httpUrl = wsUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
      fetch(httpUrl, { mode: 'cors', credentials: 'omit' })
        .then(async (res) => {
          if (!res.ok) {
            reject(
              new Error(
                `Bridge returned HTTP ${res.status}. Make sure bash cloud-android/start.sh is still running in Codespaces.`
              )
            );
            return;
          }
          reject(
            new Error(
              'HTTP reached the bridge, but WebSocket upgrade failed. In Codespaces Ports tab, ensure Port Protocol is HTTP (not HTTPS) and Visibility is Public.'
            )
          );
        })
        .catch(() => {
          reject(
            new Error(
              'Blocked by Codespaces authentication (Port 7860 is still Private). In Codespaces Ports tab: right-click port 7860 -> Port Visibility -> Public.'
            )
          );
        });
    };
  });

  const duplex = new DuplexStreamFactory<Uint8Array, MaybeConsumable<Uint8Array>>({
    close: () => {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    },
  });

  const rawReadable = duplex.wrapReadable(
    new AdbReadableStream<Uint8Array>({
      start(controller) {
        socket.onmessage = (event) => {
          if (event.data instanceof ArrayBuffer) {
            controller.enqueue(new Uint8Array(event.data));
          }
        };
        socket.onclose = () => {
          try {
            controller.close();
          } catch {
            // Already closed
          }
        };
        socket.onerror = () => {
          try {
            controller.error(new Error('WebSocket transport error'));
          } catch {
            // Already errored
          }
        };
      },
    })
  );

  const readable = rawReadable.pipeThrough(new StructDeserializeStream(AdbPacket));
  const writable = pipeFrom(
    duplex.createWritable(
      new MaybeConsumable.WritableStream<Uint8Array>({
        write(chunk) {
          if (socket.readyState !== WebSocket.OPEN) {
            throw new Error('ADB WebSocket disconnected; reconnect the device.');
          }
          socket.send(new Uint8Array(chunk));
        },
      })
    ),
    new AdbPacketSerializeStream()
  );

  onStep?.('Authenticating ADB over WebSocket...');
  const webStore = new AdbWebCredentialStore('DroidPocket');
  let pretrustedKey: AdbPrivateKey | null = null;
  try {
    const keyUrl = new URL(
      wsUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://')
    );
    keyUrl.pathname = '/adbkey';
    keyUrl.searchParams.delete('stop_hook');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    const keyRes = await fetch(keyUrl.toString(), {
      mode: 'cors',
      credentials: 'omit',
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (keyRes.ok) {
      const keyJson = (await keyRes.json()) as { ok?: boolean; pkcs8?: string };
      if (keyJson.ok && keyJson.pkcs8) {
        const bin = atob(keyJson.pkcs8);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        pretrustedKey = { buffer: bytes, name: 'droidpocket-cloud@host' };
      }
    }
  } catch {
    // Fallback to browser IndexedDB ADB key store
  }

  const credentialStore: AdbCredentialStore = pretrustedKey
    ? {
        generateKey: () => webStore.generateKey(),
        async *iterateKeys() {
          yield pretrustedKey;
          for await (const k of webStore.iterateKeys()) {
            yield k;
          }
        },
      }
    : webStore;

  const serial = new URL(wsUrl).host;
  const transport = await AdbDaemonTransport.authenticate({
    serial,
    connection: { readable, writable },
    credentialStore,
  });

  const adb = new Adb(transport);
  const info = await readConnectedDeviceInfo(adb, serial, 'Cloud Android', 'cloud', onStep);
  return { adb, info };
}

export function drawFramebufferToCanvas(
  fb: AdbFrameBuffer,
  canvas: HTMLCanvasElement
): { width: number; height: number } {
  const { width, height, bpp, data } = fb;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Screenshot canvas is unavailable; switch back to live video or reconnect.');

  const imageData = ctx.createImageData(width, height);
  const out = imageData.data;

  if (bpp === 32) {
    const rByte = Math.floor(fb.red_offset / 8);
    const gByte = Math.floor(fb.green_offset / 8);
    const bByte = Math.floor(fb.blue_offset / 8);
    const aByte = fb.alpha_length > 0 ? Math.floor(fb.alpha_offset / 8) : -1;

    // Fast path for standard RGBA8888
    if (rByte === 0 && gByte === 1 && bByte === 2 && aByte === 3) {
      out.set(data.subarray(0, out.length));
    } else {
      const pixelCount = Math.min(width * height, Math.floor(data.length / 4));
      for (let i = 0; i < pixelCount; i++) {
        const src = i * 4;
        out[src] = data[src + rByte];
        out[src + 1] = data[src + gByte];
        out[src + 2] = data[src + bByte];
        out[src + 3] = aByte >= 0 ? data[src + aByte] : 255;
      }
    }
  } else if (bpp === 24) {
    const rByte = Math.floor(fb.red_offset / 8);
    const gByte = Math.floor(fb.green_offset / 8);
    const bByte = Math.floor(fb.blue_offset / 8);
    const pixelCount = Math.min(width * height, Math.floor(data.length / 3));
    for (let i = 0; i < pixelCount; i++) {
      const src = i * 3;
      const dst = i * 4;
      out[dst] = data[src + rByte];
      out[dst + 1] = data[src + gByte];
      out[dst + 2] = data[src + bByte];
      out[dst + 3] = 255;
    }
  } else if (bpp === 16) {
    // RGB565 fallback
    const pixelCount = Math.min(width * height, Math.floor(data.length / 2));
    for (let i = 0; i < pixelCount; i++) {
      const val = data[i * 2] | (data[i * 2 + 1] << 8);
      const dst = i * 4;
      out[dst] = ((val >> 11) & 0x1f) << 3;
      out[dst + 1] = ((val >> 5) & 0x3f) << 2;
      out[dst + 2] = (val & 0x1f) << 3;
      out[dst + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return { width, height };
}

export async function sendDeviceTap(adb: Adb, x: number, y: number): Promise<void> {
  await runAdbShell(adb, `input tap ${Math.round(x)} ${Math.round(y)}`);
}

export async function sendDeviceSwipe(
  adb: Adb,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  durationMs = 220
): Promise<void> {
  await runAdbShell(
    adb,
    `input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`
  );
}

export async function sendDeviceKey(adb: Adb, keyCode: number): Promise<void> {
  await runAdbShell(adb, `input keyevent ${keyCode}`);
}

export async function sendDeviceText(adb: Adb, text: string): Promise<void> {
  const escaped = text.replace(/([\\'"`$&|;<>() ])/g, '\\$1');
  await runAdbShell(adb, `input text "${escaped}"`);
}

export async function listDeviceDirectory(adb: Adb, dirPath: string): Promise<RemoteFileEntry[]> {
  const sync = await adb.sync();
  try {
    const rawEntries = await sync.readdir(dirPath);
    const cleaned = rawEntries
      .filter((e) => e.name !== '.' && e.name !== '..')
      .map((e) => ({
        name: e.name,
        path: `${dirPath.replace(/\/+$/, '')}/${e.name}`,
        isDirectory: e.type === 4,
        size: Number(e.size),
        mtime: Number(e.mtime) * 1000,
      }))
      .sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    return cleaned;
  } finally {
    await sync.dispose();
  }
}

export async function pushFileToDevice(
  adb: Adb,
  file: File | Blob,
  remotePath: string
): Promise<void> {
  const sync = await adb.sync();
  try {
    await sync.write({
      filename: remotePath,
      file: blobToAdbStream(file),
    });
  } finally {
    await sync.dispose();
  }
}

export async function pullFileFromDevice(
  adb: Adb,
  remotePath: string,
  fileName: string
): Promise<void> {
  const sync = await adb.sync();
  try {
    const readable = sync.read(remotePath);
    const reader = readable.getReader();
    const chunks: BlobPart[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(new Uint8Array(value));
      }
    }
    const blob = new Blob(chunks);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally {
    await sync.dispose();
  }
}

export async function deleteDeviceFile(adb: Adb, remotePath: string): Promise<void> {
  await adb.rm(remotePath, { force: true });
}

const INSTALL_HINTS: Array<[RegExp, string]> = [
  [/NO_MATCHING_ABIS/, "This app has no build for the phone's CPU. Try a different APK variant (arm64-v8a / x86_64 / universal)."],
  [/INSUFFICIENT_STORAGE/, 'Not enough free storage on the phone.'],
  [/OLDER_SDK/, "This app needs a newer Android version than the phone runs."],
  [/NEWER_SDK/, 'This app is too old for the phone’s Android version.'],
  [/VERSION_DOWNGRADE/, 'A newer version is already installed. Uninstall it first.'],
  [/UPDATE_INCOMPATIBLE|SIGNATURE/, 'A copy signed with a different key is already installed. Uninstall it first.'],
  [/MISSING_SPLIT/, 'This app is split into several files. Use the .apks / .xapk bundle instead of the base APK.'],
  [/TEST_ONLY/, 'This is a test-only build.'],
  [/PARSE_FAILED|NOT_APK|NO_CERTIFICATES/, 'The file is not a valid, signed APK (it may be corrupted or incomplete).'],
  [/MISSING_SHARED_LIBRARY/, 'The app needs a system library this phone image does not have.'],
];

export function explainInstallError(err: unknown): string {
  const raw = (err instanceof Error ? err.message : String(err)).trim();
  const hint = INSTALL_HINTS.find(([re]) => re.test(raw));
  const code = raw.match(/INSTALL_[A-Z_]+/)?.[0];
  if (hint) return `${hint[1]}${code ? ` (${code})` : ''}`;
  return raw || 'PackageManager rejected the file.';
}

export function isInstallablePackageName(name: string): boolean {
  return /\.(apk|apks|xapk|apkm)$/i.test(name);
}

const INSTALL_OPTIONS = {
  grantRuntimePermissions: true,
  allowTest: true,
  requestDowngrade: true,
} as const;

async function installBundleOnDevice(adb: Adb, file: Blob): Promise<void> {
  const zip = await JSZip.loadAsync(file);
  const apkEntries = Object.values(zip.files).filter(
    (f) => !f.dir && f.name.toLowerCase().endsWith('.apk')
  );
  if (apkEntries.length === 0) {
    throw new Error('No .apk files were found inside this bundle.');
  }

  // Skip CPU-specific splits that do not match this device.
  const abiRaw = await adb.getProp('ro.product.cpu.abilist').catch(() => '');
  const deviceAbis = abiRaw
    .split(',')
    .map((a) => a.trim().replace(/-/g, '_'))
    .filter(Boolean);
  const allAbis = ['arm64_v8a', 'armeabi_v7a', 'armeabi', 'x86_64', 'x86', 'mips64', 'mips'];
  const wanted = apkEntries.filter((entry) => {
    const base = entry.name.toLowerCase().replace(/-/g, '_');
    const abi = allAbis.find((a) => base.includes(`config.${a}`) || base.includes(`split_config.${a}`));
    return !abi || deviceAbis.length === 0 || deviceAbis.includes(abi);
  });

  const pm = new PackageManager(adb);
  const session = await PackageManagerInstallSession.create(pm, INSTALL_OPTIONS);
  try {
    for (const entry of wanted) {
      const blob = await entry.async('blob');
      const baseName = entry.name.split('/').pop() || 'split.apk';
      const splitName = baseName.replace(/[^A-Za-z0-9_.-]/g, '_');
      await session.addSplitStream(splitName, blob.size, blobToAdbStream(blob));
    }
    await session.commit();
  } catch (err) {
    await session.abandon().catch(() => undefined);
    throw err;
  }
}

export async function installApkOnDevice(adb: Adb, file: File | Blob): Promise<void> {
  const name = file instanceof File ? file.name : '';
  try {
    if (/\.(apks|xapk|apkm)$/i.test(name)) {
      await installBundleOnDevice(adb, file);
      return;
    }
    const pm = new PackageManager(adb);
    await pm.installStream(file.size, blobToAdbStream(file), INSTALL_OPTIONS);
  } catch (err) {
    throw new Error(explainInstallError(err));
  }
}

export async function listDeviceThirdPartyPackages(adb: Adb): Promise<string[]> {
  const pm = new PackageManager(adb);
  const pkgs: string[] = [];
  for await (const item of pm.listPackages({ listThirdParty: true })) {
    pkgs.push(item.packageName);
  }
  return pkgs.sort((a, b) => a.localeCompare(b));
}

export async function isPackageInstalled(adb: Adb, packageName: string): Promise<boolean> {
  const out = await runAdbShell(adb, `pm path ${packageName}`).catch(() => '');
  return out.includes('package:');
}

export interface LaunchableApp {
  packageName: string;
  /** "pkg/.Activity" when known; null means launch by package name only. */
  component: string | null;
  label: string;
  isSystem: boolean;
}

const KNOWN_LABELS: Record<string, string> = {
  'com.android.chrome': 'Chrome',
  'com.android.vending': 'Play Store',
  'com.android.settings': 'Settings',
  'com.google.android.youtube': 'YouTube',
  'com.google.android.gm': 'Gmail',
  'com.google.android.apps.maps': 'Maps',
  'com.google.android.googlequicksearchbox': 'Google',
  'com.google.android.apps.photos': 'Photos',
  'com.google.android.apps.messaging': 'Messages',
  'com.google.android.dialer': 'Phone',
  'com.google.android.contacts': 'Contacts',
  'com.android.contacts': 'Contacts',
  'com.android.camera2': 'Camera',
  'com.google.android.calendar': 'Calendar',
  'com.google.android.deskclock': 'Clock',
  'com.google.android.calculator': 'Calculator',
  'com.android.calculator2': 'Calculator',
  'com.google.android.documentsui': 'Files',
  'com.android.documentsui': 'Files',
  'com.google.android.apps.docs': 'Drive',
  'com.google.android.music': 'Music',
  'com.google.android.videos': 'Play Movies',
  'com.android.stk': 'SIM Toolkit',
};

function humanizePackage(pkg: string): string {
  const known = KNOWN_LABELS[pkg];
  if (known) return known;
  const parts = pkg.split('.').filter((p) => !['com', 'org', 'net', 'android', 'google', 'apps', 'app', 'mobile'].includes(p));
  const last = (parts[parts.length - 1] || pkg.split('.').pop() || pkg).replace(/[_-]+/g, ' ');
  return last.charAt(0).toUpperCase() + last.slice(1);
}

async function listPackageNames(adb: Adb, flag: string): Promise<string[]> {
  const out = await runAdbShell(adb, `pm list packages ${flag}`).catch(() => '');
  return out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('package:'))
    .map((l) => l.slice('package:'.length).trim())
    .filter(Boolean);
}

/** Lists every app that has a launcher icon (user-installed AND preloaded, e.g. Chrome). */
export async function listLaunchableApps(adb: Adb): Promise<LaunchableApp[]> {
  const [userPkgs, query] = await Promise.all([
    listPackageNames(adb, '-3'),
    runAdbShell(
      adb,
      'cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER'
    ).catch(() => ''),
  ]);
  const userSet = new Set(userPkgs);
  const byPackage = new Map<string, LaunchableApp>();

  for (const line of query.split('\n')) {
    const m = line.trim().match(/^([A-Za-z0-9_.]+)\/([A-Za-z0-9_.$]+)$/);
    if (!m) continue;
    const [, pkg, cls] = m;
    if (byPackage.has(pkg)) continue;
    byPackage.set(pkg, {
      packageName: pkg,
      component: `${pkg}/${cls}`,
      label: humanizePackage(pkg),
      isSystem: !userSet.has(pkg),
    });
  }

  // Fallback for images where the activity query is unavailable: list every package.
  if (byPackage.size === 0) {
    const all = await listPackageNames(adb, '');
    for (const pkg of all) {
      byPackage.set(pkg, {
        packageName: pkg,
        component: null,
        label: humanizePackage(pkg),
        isSystem: !userSet.has(pkg),
      });
    }
  }
  // User apps that somehow lack a launcher entry are still listed so they can be launched/removed.
  for (const pkg of userPkgs) {
    if (!byPackage.has(pkg)) {
      byPackage.set(pkg, { packageName: pkg, component: null, label: humanizePackage(pkg), isSystem: false });
    }
  }

  return Array.from(byPackage.values()).sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
    return a.label.localeCompare(b.label);
  });
}

export async function launchPackageOnDevice(adb: Adb, packageName: string): Promise<string> {
  return runAdbShell(
    adb,
    `monkey -p ${packageName} -c android.intent.category.LAUNCHER 1`
  );
}

/** Opens an app. Uses `am start` (fast) when the launcher activity is known, else `monkey`. */
export async function launchApp(
  adb: Adb,
  app: { packageName: string; component: string | null }
): Promise<void> {
  if (app.component) {
    const out = await runAdbShell(
      adb,
      `am start -n '${app.component}' -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`
    );
    if (!/error|exception|does not exist|not found/i.test(out)) return;
  }
  const out = await launchPackageOnDevice(adb, app.packageName);
  if (/no activities found|aborted|error|exception/i.test(out)) {
    throw new Error(`Could not open ${app.packageName}. ${out.trim().split('\n')[0] || ''}`.trim());
  }
}

export async function uninstallPackageOnDevice(adb: Adb, packageName: string): Promise<void> {
  const pm = new PackageManager(adb);
  await pm.uninstall(packageName);
}

/** Opens Google Play Store directly (optionally jumping to a search query or package ID). */
export async function openGooglePlayStore(adb: Adb, searchOrPkg?: string): Promise<void> {
  const installed = await isPackageInstalled(adb, 'com.android.vending');
  if (!installed) {
    throw new Error(
      'Google Play Store (com.android.vending) is not installed on this image. Run start.sh with USE_PLAYSTORE=1 (default).'
    );
  }
  const q = (searchOrPkg || '').trim();
  if (q) {
    const uri = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(q)
      ? `market://details?id=${encodeURIComponent(q)}`
      : `market://search?q=${encodeURIComponent(q)}`;
    await runAdbShell(adb, `am start -a android.intent.action.VIEW -d '${uri}' com.android.vending`);
    return;
  }
  await launchApp(adb, {
    packageName: 'com.android.vending',
    component: 'com.android.vending/com.android.vending.AssetBrowserActivity',
  });
}

/** Applies zero-animation & performance flags on a connected Android device/emulator. */
export async function applyFastDeviceBoost(adb: Adb): Promise<void> {
  await runAdbShell(
    adb,
    'settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; cmd power set-fixed-performance-mode-enabled true 2>/dev/null || true'
  );
}

/** Reads the Google Services Framework (GSF) Android ID for Play Protect registration on custom Redroid images. */
export async function readDeviceGsfId(adb: Adb): Promise<string | null> {
  const out = await runAdbShell(
    adb,
    `su 0 sqlite3 /data/data/com.google.android.gsf/databases/gservices.db "select value from main where name='android_id';" 2>/dev/null || sqlite3 /data/data/com.google.android.gsf/databases/gservices.db "select value from main where name='android_id';" 2>/dev/null`
  ).catch(() => '');
  const match = out.match(/\b\d{15,22}\b/);
  return match ? match[0] : null;
}


/**
 * Cheap liveness check for a saved bridge URL. A stale URL (dead runner, rotated
 * token, changed hostname) used to hang the page silently, so the caller can
 * probe before trusting it and fall back to discovery.
 */
export function probeBridge(url: string, timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: number | undefined;
    let socket: WebSocket | undefined;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (timer) window.clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // Ignore close errors
      }
      resolve(ok);
    };
    try {
      socket = new WebSocket(url);
    } catch {
      resolve(false);
      return;
    }
    timer = window.setTimeout(() => done(false), timeoutMs);
    socket.onopen = () => done(true);
    socket.onerror = () => done(false);
    socket.onclose = () => done(false);
  });
}

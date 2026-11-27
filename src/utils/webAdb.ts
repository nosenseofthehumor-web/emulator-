import {
  Adb,
  AdbDaemonTransport,
  type AdbFrameBuffer,
  AdbPacket,
  AdbPacketSerializeStream,
} from '@yume-chan/adb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';
import { PackageManager } from '@yume-chan/android-bin';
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

export const DEFAULT_CLOUD_ADB_URL = (
  import.meta.env.VITE_CLOUD_ADB_URL ||
  'https://curly-rotary-phone-jrgxp66999w3pgr4-7860.app.github.dev'
).trim();

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator && Boolean(AdbDaemonWebUsbDeviceManager.BROWSER);
}

export async function runAdbShell(adb: Adb, command: string): Promise<string> {
  if (adb.subprocess.shellProtocol) {
    const proc = await adb.subprocess.shellProtocol.spawn(command);
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let out = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      out += decoder.decode(value, { stream: true });
    }
    return out + decoder.decode();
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
  onStep?: (step: string) => void
): Promise<{ adb: Adb; info: ConnectedDeviceInfo }> {
  const wsUrl = normalizeWsUrl(rawUrl);
  if (!wsUrl) {
    throw new Error('Enter a valid WebSocket bridge URL (e.g. wss://...-7860.app.github.dev).');
  }

  onStep?.(`Connecting to ${wsUrl}...`);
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
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(new Uint8Array(chunk));
          }
        },
      })
    ),
    new AdbPacketSerializeStream()
  );

  onStep?.('Authenticating ADB over WebSocket...');
  const credentialStore = new AdbWebCredentialStore('DroidPocket');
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
  if (!ctx) return { width, height };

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

export async function installApkOnDevice(adb: Adb, file: File | Blob): Promise<void> {
  const pm = new PackageManager(adb);
  await pm.installStream(file.size, blobToAdbStream(file), {
    grantRuntimePermissions: true,
    allowTest: true,
  });
}

export async function listDeviceThirdPartyPackages(adb: Adb): Promise<string[]> {
  const pm = new PackageManager(adb);
  const pkgs: string[] = [];
  for await (const item of pm.listPackages({ listThirdParty: true })) {
    pkgs.push(item.packageName);
  }
  return pkgs.sort((a, b) => a.localeCompare(b));
}

export async function launchPackageOnDevice(adb: Adb, packageName: string): Promise<string> {
  return runAdbShell(
    adb,
    `monkey -p ${packageName} -c android.intent.category.LAUNCHER 1`
  );
}

export async function uninstallPackageOnDevice(adb: Adb, packageName: string): Promise<void> {
  const pm = new PackageManager(adb);
  await pm.uninstall(packageName);
}

import type { VirtualFileCategory, VirtualFileMeta, VirtualFileRecord } from '../types/emulator';

const DB_NAME = 'droidpocket_vfs_v1';
const DB_VERSION = 1;
const STORE_FILES = 'files';

// Fallback store when running inside strict opaque-origin Canvas iframes where IndexedDB is blocked
const memoryFallbackStore = new Map<string, VirtualFileRecord>();
let useMemoryFallback = false;

function openDb(): Promise<IDBDatabase | null> {
  if (useMemoryFallback || typeof indexedDB === 'undefined') {
    useMemoryFallback = true;
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          db.createObjectStore(STORE_FILES, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        useMemoryFallback = true;
        resolve(null);
      };
    } catch {
      useMemoryFallback = true;
      resolve(null);
    }
  });
}

export function detectFileCategory(name: string, mimeType: string): VirtualFileCategory {
  const lower = name.toLowerCase();
  if (lower.endsWith('.apk')) return 'apk';
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(lower)) return 'image';
  if (mimeType.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(lower)) return 'audio';
  if (mimeType.startsWith('video/') || /\.(mp4|webm|mkv|mov)$/i.test(lower)) return 'video';
  if (
    mimeType.startsWith('text/') ||
    /\.(txt|md|json|csv|xml|html?|pdf|log)$/i.test(lower)
  ) {
    return 'document';
  }
  return 'other';
}

export function defaultFolderForCategory(category: VirtualFileCategory): string {
  switch (category) {
    case 'apk':
      return '/sdcard/Apps';
    case 'image':
      return '/sdcard/Pictures';
    case 'audio':
      return '/sdcard/Music';
    case 'video':
      return '/sdcard/Movies';
    case 'document':
      return '/sdcard/Documents';
    default:
      return '/sdcard/Download';
  }
}

function toMetaList(records: VirtualFileRecord[]): VirtualFileMeta[] {
  return records
    .map(({ id, name, folder, mimeType, size, category, createdAt }) => ({
      id,
      name,
      folder,
      mimeType,
      size,
      category,
      createdAt,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function listVirtualFilesMeta(): Promise<VirtualFileMeta[]> {
  const db = await openDb();
  if (!db) {
    return toMetaList(Array.from(memoryFallbackStore.values()));
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const store = tx.objectStore(STORE_FILES);
    const req = store.getAll();
    req.onsuccess = () => {
      const records = (req.result as VirtualFileRecord[]) || [];
      resolve(toMetaList(records));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveFileToVirtualFs(
  file: File | Blob,
  name: string,
  targetFolder?: string
): Promise<VirtualFileMeta> {
  const mimeType = file.type || 'application/octet-stream';
  const category = detectFileCategory(name, mimeType);
  const folder = targetFolder || defaultFolderForCategory(category);
  const record: VirtualFileRecord = {
    id: `vf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    folder,
    mimeType,
    size: file.size,
    category,
    createdAt: Date.now(),
    blob: file,
  };

  const db = await openDb();
  if (!db) {
    memoryFallbackStore.set(record.id, record);
  } else {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  return {
    id: record.id,
    name: record.name,
    folder: record.folder,
    mimeType: record.mimeType,
    size: record.size,
    category: record.category,
    createdAt: record.createdAt,
  };
}

export async function getVirtualFileBlob(id: string): Promise<VirtualFileRecord | undefined> {
  const db = await openDb();
  if (!db) {
    return memoryFallbackStore.get(id);
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const req = tx.objectStore(STORE_FILES).get(id);
    req.onsuccess = () => resolve(req.result as VirtualFileRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function updateVirtualFileText(id: string, textContent: string): Promise<number> {
  const existing = await getVirtualFileBlob(id);
  if (!existing) return 0;
  const newBlob = new Blob([textContent], { type: existing.mimeType || 'text/plain' });
  const updated: VirtualFileRecord = {
    ...existing,
    size: newBlob.size,
    blob: newBlob,
  };
  const db = await openDb();
  if (!db) {
    memoryFallbackStore.set(id, updated);
    return newBlob.size;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return newBlob.size;
}

export async function deleteVirtualFile(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryFallbackStore.delete(id);
    return;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllVirtualFiles(): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryFallbackStore.clear();
    return;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function seedInitialVirtualFilesIfEmpty(): Promise<void> {
  const existing = await listVirtualFilesMeta();
  if (existing.length > 0) return;

  const welcomeTxt = new Blob(
    [
      'DroidPocket Virtual Filesystem (/sdcard)\n\n' +
        'Drop any file from your PC onto the emulator screen or File Bridge:\n' +
        '- .apk files are parsed and installed onto the Android Home Screen\n' +
        '- Images appear in /sdcard/Pictures and the Gallery app\n' +
        '- Audio & Video play inside Media Player\n' +
        '- Text, Markdown, JSON, and CSV files open in Notes\n\n' +
        'Files stay on disk in IndexedDB so RAM usage remains minimal.\n',
    ],
    { type: 'text/plain' }
  );
  await saveFileToVirtualFs(welcomeTxt, 'README_Transfers.txt', '/sdcard/Documents');

  const sampleJson = new Blob(
    [
      JSON.stringify(
        {
          device: 'DroidPocket Virtual Android',
          memoryPolicy: 'Single-active-container with automatic background hibernation',
          storageDriver: 'IndexedDB zero-heap paging',
        },
        null,
        2
      ),
    ],
    { type: 'application/json' }
  );
  await saveFileToVirtualFs(sampleJson, 'device_config.json', '/sdcard/Download');
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export async function downloadVirtualFileToPc(id: string): Promise<void> {
  const rec = await getVirtualFileBlob(id);
  if (!rec) return;
  const url = URL.createObjectURL(rec.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = rec.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

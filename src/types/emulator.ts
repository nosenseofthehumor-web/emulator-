export type TopNavSection = 'emulator' | 'files' | 'library' | 'deploy';

export type WorkbenchTab = 'transfers' | 'memory' | 'inspector';

export type DeviceProfileId = 'pixel-go' | 'pixel-8a' | 'tablet-lite';

export interface DeviceProfile {
  id: DeviceProfileId;
  name: string;
  androidVersion: string;
  resolutionLabel: string;
  width: number;
  height: number;
  ramCapDefaultMb: number;
  dpi: number;
}

export type VirtualFileCategory =
  | 'apk'
  | 'image'
  | 'audio'
  | 'video'
  | 'document'
  | 'other';

export interface VirtualFileRecord {
  id: string;
  name: string;
  folder: string; // e.g. /sdcard/Download
  mimeType: string;
  size: number;
  category: VirtualFileCategory;
  createdAt: number;
  blob: Blob;
}

export interface VirtualFileMeta {
  id: string;
  name: string;
  folder: string;
  mimeType: string;
  size: number;
  category: VirtualFileCategory;
  createdAt: number;
}

export interface ApkMetadata {
  packageName: string;
  versionName: string;
  minSdk: string;
  targetSdk: string;
  permissions: string[];
  activities: string[];
  dexCount: number;
  nativeLibs: string[];
  fileCount: number;
  totalSize: number;
  hasWebBundle: boolean;
  webBundleEntry?: string;
  webBundleHtml?: string;
  manifestStrings: string[];
}

export type AppProcessState = 'stopped' | 'active' | 'hibernated';

export type BuiltInAppId =
  | 'playstore'
  | 'files'
  | 'gallery'
  | 'media'
  | 'notes'
  | 'browser'
  | 'calculator'
  | 'terminal'
  | 'settings';

export interface InstalledApp {
  id: string;
  packageName: string;
  name: string;
  version: string;
  kind: 'system' | 'apk';
  builtInId?: BuiltInAppId;
  iconBg: string;
  iconDataUrl?: string;
  estimatedRamMb: number;
  state: AppProcessState;
  lastUsedAt: number | null;
  installedAt: number;
  apkMetadata?: ApkMetadata;
  savedState?: Record<string, unknown>;
}

export interface MemorySettings {
  ramLimitMb: 512 | 1024 | 2048;
  autoHibernate: boolean;
  ecoRenderMode: boolean;
  androidDarkMode: boolean;
}

export interface TransferNotice {
  id: string;
  title: string;
  detail: string;
  kind: 'success' | 'info' | 'error';
  timestamp: number;
}

export const DEVICE_PROFILES: DeviceProfile[] = [
  {
    id: 'pixel-go',
    name: 'Pixel Go (Turbo)',
    androidVersion: 'Android 16 Go',
    resolutionLabel: '720 × 1560',
    width: 344,
    height: 700,
    ramCapDefaultMb: 1024,
    dpi: 300,
  },
  {
    id: 'pixel-8a',
    name: 'Pixel 9a',
    androidVersion: 'Android 16',
    resolutionLabel: '1080 × 2400',
    width: 376,
    height: 744,
    ramCapDefaultMb: 2048,
    dpi: 420,
  },
  {
    id: 'tablet-lite',
    name: 'Pixel Tablet',
    androidVersion: 'Android 16',
    resolutionLabel: '1600 × 1000',
    width: 660,
    height: 450,
    ramCapDefaultMb: 2048,
    dpi: 240,
  },
];

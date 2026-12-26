export interface ShieldStats {
  blocked: number;
  hosts: string[];
}

export interface AppInfo {
  version: string;
  electron: string;
  platform: string;
  downloadDir: string;
  ytDlp: boolean;
  mediaEnginePath?: string;
  mediaEngineSource?: string;
  ffmpeg: boolean;
  privatePartition: string;
  userData: string;
}

export type NativeDownloadState =
  | 'progressing'
  | 'completed'
  | 'cancelled'
  | 'interrupted'
  | string;

export interface NativeDownload {
  id: string;
  kind: 'file' | 'media';
  fileName: string;
  url: string;
  state: NativeDownloadState;
  received: number;
  total: number;
  savePath: string;
  startedAt: number;
}

export interface MediaOption {
  id: string;
  label: string;
  selector: string;
  kind: 'video' | 'audio';
  note?: string;
}

export interface MediaProbeResult {
  ok: boolean;
  title?: string;
  uploader?: string;
  duration?: number;
  thumbnail?: string;
  webpageUrl?: string;
  extractor?: string;
  options: MediaOption[];
  ffmpeg: boolean;
  error?: string;
  details?: string;
}

export interface MediaJobProgress {
  id: string;
  title: string;
  sourceUrl: string;
  percent: number;
  status: 'downloading' | 'completed' | 'failed' | 'cancelled';
  filePath?: string | null;
  error?: string | null;
  details?: string | null;
  note?: string | null;
  attempt?: number;
  kind: 'media';
}

export interface MediaAvailability {
  ytDlp: boolean;
  ffmpeg: boolean;
  downloadDir: string;
  enginePath?: string;
  source?: string;
}

export interface MediaRepairResult {
  ok: boolean;
  path?: string;
  source?: string;
  error?: string;
}

export interface MediaRepairProgress {
  stage: 'checking' | 'extracting' | 'downloading' | 'verifying' | 'ready' | 'failed';
  percent: number;
  message: string;
}

export interface VelaApi {
  platform: string;
  info: () => Promise<AppInfo>;
  openExternal: (url: string) => Promise<boolean>;
  openPath: (target: string) => Promise<boolean>;
  showItemInFolder: (target: string) => Promise<boolean>;
  shields: {
    set: (payload: {
      enabled: boolean;
      httpsUpgrade: boolean;
      youtubeAds: boolean;
      disabledHosts: string[];
    }) => Promise<{
      enabled: boolean;
      httpsUpgrade: boolean;
      youtubeAds: boolean;
      disabledHosts: string[];
    }>;
    stats: (webContentsId: number) => Promise<ShieldStats>;
    resetStats: (webContentsId: number) => Promise<boolean>;
  };
  downloads: {
    list: () => Promise<NativeDownload[]>;
    action: (id: string, action: string) => Promise<boolean>;
    clear: () => Promise<boolean>;
    onUpdate: (callback: (payload: NativeDownload | { clear: true }) => void) => () => void;
  };
  media: {
    available: () => Promise<MediaAvailability>;
    repair: () => Promise<MediaRepairResult>;
    onRepairProgress: (callback: (progress: MediaRepairProgress) => void) => () => void;
    probe: (
      url: string,
      options?: { cookiesFromBrowser?: string }
    ) => Promise<MediaProbeResult>;
    download: (payload: {
      url: string;
      selector: string;
      title?: string;
      cookiesFromBrowser?: string;
    }) => Promise<{ ok: boolean; id?: string; error?: string }>;
    cancel: (id: string) => Promise<boolean>;
    onProgress: (callback: (job: MediaJobProgress) => void) => () => void;
  };
  proxy: {
    set: (payload: { enabled: boolean; rules: string }) => Promise<{
      ok: boolean;
      enabled?: boolean;
      rules?: string;
      error?: string;
    }>;
  };
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<boolean>;
    close: () => Promise<void>;
  };
  onOpenUrl: (callback: (url: string) => void) => () => void;
}

export interface Tab {
  id: string;
  url: string;
  title: string;
  favicon: string;
  private: boolean;
  loading: boolean;
  loadToken: number;
  canGoBack: boolean;
  canGoForward: boolean;
  blocked: number;
  blockedHosts: string[];
  errorText?: string;
}

export interface Bookmark {
  id: string;
  url: string;
  title: string;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  visitedAt: number;
}

export interface DesktopSettings {
  searchEngine: 'duckduckgo' | 'google' | 'startpage' | 'ecosia' | 'wikipedia';
  shieldsEnabled: boolean;
  httpsUpgrade: boolean;
  youtubeAds: boolean;
  showNews: boolean;
  showShieldBadge: boolean;
  downloadMediaToPlaylist: boolean;
  theme: 'dark';
}

export type PanelId =
  | 'shields'
  | 'menu'
  | 'downloads'
  | 'media'
  | 'vpn'
  | 'rewards'
  | 'history'
  | 'bookmarks'
  | 'settings'
  | null;

export interface RewardsState {
  bat: number;
  ads: number;
  earned: number;
  activity: { id: string; label: string; amount: number; at: number }[];
}

export interface VpnUiState {
  status: 'off' | 'connecting' | 'connected';
  regionId: string;
  firewall: boolean;
  killSwitch: boolean;
  proxyEnabled: boolean;
  proxyRules: string;
  proxyError: string;
  connectedAt: number | null;
}

import type { VelaApi } from './types';

const noopUnsubscribe = () => () => {};

const browserMock: VelaApi = {
  platform: 'web',
  info: async () => ({
    version: 'web-preview',
    electron: 'n/a',
    platform: 'web',
    downloadDir: 'Downloads/Vela Browser',
    ytDlp: false,
    ffmpeg: false,
    privatePartition: 'vela-private',
    userData: 'local',
  }),
  openExternal: async (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  },
  openPath: async () => false,
  showItemInFolder: async () => false,
  shields: {
    set: async (payload) => ({ ...payload }),
    stats: async () => ({ blocked: 0, hosts: [] }),
    resetStats: async () => true,
  },
  downloads: {
    list: async () => [],
    action: async () => false,
    clear: async () => true,
    onUpdate: noopUnsubscribe,
  },
  media: {
    available: async () => ({
      ytDlp: false,
      ffmpeg: false,
      downloadDir: 'Downloads/Vela Browser',
      enginePath: '',
      source: '',
    }),
    repair: async () => ({ ok: false, error: 'Media repair requires the desktop build.' }),
    onRepairProgress: noopUnsubscribe,
    probe: async (_url, _options) => ({
      ok: false,
      options: [],
      ffmpeg: false,
      error:
        'Media extraction runs inside the Vela desktop app. Download the Windows build to extract YouTube, Vimeo and other video pages.',
    }),
    download: async () => ({ ok: false, error: 'Media extraction requires the desktop build.' }),
    cancel: async () => false,
    onProgress: noopUnsubscribe,
  },
  proxy: {
    set: async () => ({ ok: false, error: 'Proxy routing is only available in the desktop build.' }),
  },
  window: {
    minimize: async () => {},
    maximize: async () => false,
    close: async () => {},
  },
  onOpenUrl: noopUnsubscribe,
};

export const isDesktopShell = typeof window !== 'undefined' && Boolean(window.vela);

export const bridge: VelaApi =
  typeof window !== 'undefined' && window.vela ? window.vela : browserMock;

declare global {
  interface Window {
    vela?: VelaApi;
  }
}

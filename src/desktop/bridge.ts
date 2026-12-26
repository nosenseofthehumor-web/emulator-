import type { BraveDesktopApi } from './types';

const noopUnsubscribe = () => () => {};

const browserMock: BraveDesktopApi = {
  platform: 'web',
  info: async () => ({
    version: 'web-preview',
    electron: 'n/a',
    platform: 'web',
    downloadDir: 'Downloads/Brave Desktop',
    ytDlp: false,
    ffmpeg: false,
    privatePartition: 'brave-private',
    userData: 'local',
  }),
  openExternal: async (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  },
  openPath: async () => false,
  showItemInFolder: async () => false,
  shields: {
    set: async (payload) => payload,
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
    available: async () => ({ ytDlp: false, ffmpeg: false, downloadDir: 'Downloads/Brave Desktop' }),
    probe: async () => ({
      ok: false,
      options: [],
      ffmpeg: false,
      error:
        'Media extraction runs inside the Brave Desktop EXE. Download the Windows build to extract YouTube, Vimeo and other video pages.',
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

export const isDesktopShell = typeof window !== 'undefined' && Boolean(window.braveDesktop);

export const bridge: BraveDesktopApi =
  typeof window !== 'undefined' && window.braveDesktop ? window.braveDesktop : browserMock;

declare global {
  interface Window {
    braveDesktop?: BraveDesktopApi;
  }
}

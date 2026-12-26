import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  resolveInput,
  searchEngineById,
  titleForUrl,
  vpnRegionById,
  type SearchEngineId,
} from './model';
import { bridge } from './bridge';
import { uid } from './format';
import type {
  Bookmark,
  DesktopSettings,
  HistoryEntry,
  RewardsState,
  Tab,
  VpnUiState,
} from './types';

const STORAGE_KEY = 'vela_desktop_v1';
const LEGACY_STORAGE_KEY = 'brave_desktop_v1';

export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  searchEngine: 'duckduckgo',
  shieldsEnabled: true,
  httpsUpgrade: true,
  youtubeAds: true,
  showNews: true,
  showShieldBadge: true,
  downloadMediaToPlaylist: true,
  theme: 'dark',
};

const DEFAULT_REWARDS: RewardsState = {
  bat: 12.4,
  ads: 0,
  earned: 0,
  activity: [
    { id: 'seed-1', label: 'Creator payout (sample)', amount: -0.25, at: Date.now() - 86_400_000 },
    { id: 'seed-2', label: 'Privacy-preserving ad (sample)', amount: 0.05, at: Date.now() - 3_600_000 },
  ],
};

const DEFAULT_VPN: VpnUiState = {
  status: 'off',
  regionId: 'auto',
  firewall: true,
  killSwitch: true,
  proxyEnabled: false,
  proxyRules: '',
  proxyError: '',
  connectedAt: null,
};

function blankTab(privateTab = false, url = ''): Tab {
  return {
    id: uid('tab'),
    url,
    title: url ? titleForUrl(url, privateTab) : privateTab ? 'New private tab' : 'New tab',
    favicon: '',
    private: privateTab,
    loading: false,
    loadToken: 0,
    canGoBack: false,
    canGoForward: false,
    blocked: 0,
    blockedHosts: [],
  };
}

interface DesktopStore {
  tabs: Tab[];
  activeTabId: string;
  settings: DesktopSettings;
  bookmarks: Bookmark[];
  history: HistoryEntry[];
  disabledShieldHosts: string[];
  rewards: RewardsState;
  vpn: VpnUiState;
  totalBlocked: number;
}

function loadStore(): DesktopStore {
  const fallbackTab = blankTab();
  const fallback: DesktopStore = {
    tabs: [fallbackTab],
    activeTabId: fallbackTab.id,
    settings: { ...DEFAULT_DESKTOP_SETTINGS },
    bookmarks: [],
    history: [],
    disabledShieldHosts: [],
    rewards: { ...DEFAULT_REWARDS },
    vpn: { ...DEFAULT_VPN },
    totalBlocked: 0,
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DesktopStore>;
    const tabs = (Array.isArray(parsed.tabs) ? parsed.tabs : [])
      .filter((tab): tab is Tab => Boolean(tab && typeof tab.id === 'string' && !tab.private))
      .map((tab) => ({
        ...blankTab(false, tab.url || ''),
        ...tab,
        private: false,
        loading: false,
        canGoBack: false,
        canGoForward: false,
        errorText: undefined,
        blocked: 0,
        blockedHosts: [],
      }));
    const safeTabs = tabs.length > 0 ? tabs : [fallbackTab];
    const activeTabId = safeTabs.some((tab) => tab.id === parsed.activeTabId)
      ? (parsed.activeTabId as string)
      : safeTabs[0].id;
    const settings = { ...DEFAULT_DESKTOP_SETTINGS, ...(parsed.settings || {}), theme: 'dark' as const };
    if (!['google', 'duckduckgo', 'startpage', 'ecosia', 'wikipedia'].includes(settings.searchEngine)) {
      settings.searchEngine = 'duckduckgo';
    }
    const vpn = { ...DEFAULT_VPN, ...(parsed.vpn || {}), status: 'off' as const, connectedAt: null, proxyEnabled: false, proxyError: '' };
    if (!vpnRegionById(vpn.regionId)) vpn.regionId = 'auto';
    return {
      tabs: safeTabs,
      activeTabId,
      settings,
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks.slice(0, 200) : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 300) : [],
      disabledShieldHosts: Array.isArray(parsed.disabledShieldHosts)
        ? parsed.disabledShieldHosts.filter((host) => typeof host === 'string')
        : [],
      rewards: { ...DEFAULT_REWARDS, ...(parsed.rewards || {}) },
      vpn,
      totalBlocked: Number.isFinite(parsed.totalBlocked) ? Number(parsed.totalBlocked) : 0,
    };
  } catch {
    return fallback;
  }
}

function persist(store: DesktopStore) {
  if (typeof localStorage === 'undefined') return;
  try {
    const visibleTabs = store.tabs.filter((tab) => !tab.private);
    const activeVisible = visibleTabs.some((tab) => tab.id === store.activeTabId)
      ? store.activeTabId
      : visibleTabs[0]?.id || '';
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        tabs: visibleTabs.map((tab) => ({
          ...tab,
          loading: false,
          canGoBack: false,
          canGoForward: false,
          errorText: undefined,
          blocked: 0,
          blockedHosts: [],
        })),
        activeTabId: activeVisible,
        settings: store.settings,
        bookmarks: store.bookmarks,
        history: store.history,
        disabledShieldHosts: store.disabledShieldHosts,
        rewards: store.rewards,
        vpn: { ...store.vpn, status: 'off', connectedAt: null, proxyEnabled: false, proxyError: '' },
        totalBlocked: store.totalBlocked,
      })
    );
  } catch {
    /* storage can be unavailable under a locked-down profile */
  }
}

export function useDesktopState() {
  const [store, setStore] = useState<DesktopStore>(loadStore);

  useEffect(() => {
    const timer = setTimeout(() => persist(store), 200);
    return () => clearTimeout(timer);
  }, [store]);

  const activeTab = useMemo(
    () => store.tabs.find((tab) => tab.id === store.activeTabId) ?? store.tabs[0],
    [store.tabs, store.activeTabId]
  );

  const updateTab = useCallback((tabId: string, patch: Partial<Tab>) => {
    setStore((current) => ({
      ...current,
      tabs: current.tabs.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab)),
    }));
  }, []);

  const openTab = useCallback((privateTab = false, url = '') => {
    const tab = blankTab(privateTab, url);
    setStore((current) => ({ ...current, tabs: [...current.tabs, tab], activeTabId: tab.id }));
    return tab.id;
  }, []);

  const closeTab = useCallback((tabId: string) => {
    setStore((current) => {
      const index = current.tabs.findIndex((tab) => tab.id === tabId);
      if (index === -1) return current;
      const remaining = current.tabs.filter((tab) => tab.id !== tabId);
      if (remaining.length === 0) {
        const replacement = blankTab();
        return { ...current, tabs: [replacement], activeTabId: replacement.id };
      }
      const nextActive =
        current.activeTabId === tabId
          ? remaining[Math.min(index, remaining.length - 1)].id
          : current.activeTabId;
      return { ...current, tabs: remaining, activeTabId: nextActive };
    });
  }, []);

  const selectTab = useCallback((tabId: string) => {
    setStore((current) => ({ ...current, activeTabId: tabId }));
  }, []);

  const navigateTab = useCallback(
    (tabId: string, rawInput: string) => {
      const input = rawInput.trim();
      if (!input) return '';
      const resolved = resolveInput(input, store.settings.searchEngine);
      const upgraded =
        store.settings.httpsUpgrade && /^http:\/\//i.test(resolved) && !/^http:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(resolved)
          ? resolved.replace(/^http:\/\//i, 'https://')
          : resolved;
      setStore((current) => ({
        ...current,
        tabs: current.tabs.map((tab) =>
          tab.id === tabId
            ? {
                ...tab,
                url: upgraded,
                title: titleForUrl(upgraded, tab.private),
                loading: true,
                errorText: undefined,
                blocked: 0,
                blockedHosts: [],
              }
            : tab
        ),
      }));
      return upgraded;
    },
    [store.settings.searchEngine, store.settings.httpsUpgrade]
  );

  const recordNavigation = useCallback((tabId: string, url: string, title?: string) => {
    setStore((current) => {
      const tab = current.tabs.find((item) => item.id === tabId);
      if (!tab) return current;
      const cleanTitle = title?.trim() || titleForUrl(url, tab.private);
      const tabs = current.tabs.map((item) =>
        item.id === tabId
          ? {
              ...item,
              url,
              title: cleanTitle,
              errorText: undefined,
              loading: false,
            }
          : item
      );
      let history = current.history;
      if (!tab.private && /^https?:\/\//i.test(url) && current.history[0]?.url !== url) {
        history = [
          { id: uid('hist'), url, title: cleanTitle, visitedAt: Date.now() },
          ...current.history,
        ].slice(0, 300);
      }
      return { ...current, tabs, history };
    });
  }, []);

  const setShieldStats = useCallback((tabId: string, blocked: number, hosts: string[]) => {
    setStore((current) => {
      const tab = current.tabs.find((item) => item.id === tabId);
      const delta = tab ? Math.max(0, blocked - tab.blocked) : 0;
      return {
        ...current,
        totalBlocked: current.totalBlocked + delta,
        tabs: current.tabs.map((item) =>
          item.id === tabId ? { ...item, blocked, blockedHosts: hosts } : item
        ),
      };
    });
  }, []);

  const toggleShieldForHost = useCallback((host: string) => {
    if (!host) return;
    setStore((current) => {
      const disabled = current.disabledShieldHosts.includes(host)
        ? current.disabledShieldHosts.filter((item) => item !== host)
        : [...current.disabledShieldHosts, host];
      return { ...current, disabledShieldHosts: disabled };
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<DesktopSettings>) => {
    setStore((current) => ({ ...current, settings: { ...current.settings, ...patch } }));
  }, []);

  const setSearchEngine = useCallback((engine: SearchEngineId) => {
    setStore((current) => ({
      ...current,
      settings: { ...current.settings, searchEngine: searchEngineById(engine).id },
    }));
  }, []);

  const toggleBookmark = useCallback((url: string, title: string) => {
    setStore((current) => {
      const existing = current.bookmarks.find((bookmark) => bookmark.url === url);
      if (existing) {
        return { ...current, bookmarks: current.bookmarks.filter((bookmark) => bookmark.url !== url) };
      }
      return {
        ...current,
        bookmarks: [
          { id: uid('bm'), url, title: title || titleForUrl(url), createdAt: Date.now() },
          ...current.bookmarks,
        ].slice(0, 200),
      };
    });
  }, []);

  const removeBookmark = useCallback((id: string) => {
    setStore((current) => ({
      ...current,
      bookmarks: current.bookmarks.filter((bookmark) => bookmark.id !== id),
    }));
  }, []);

  const clearHistory = useCallback(() => {
    setStore((current) => ({ ...current, history: [] }));
  }, []);

  const claimReward = useCallback(() => {
    const amount = Number((0.05 + Math.random() * 0.1).toFixed(3));
    setStore((current) => ({
      ...current,
      rewards: {
        ...current.rewards,
        bat: Number((current.rewards.bat + amount).toFixed(3)),
        ads: current.rewards.ads + 1,
        earned: Number((current.rewards.earned + amount).toFixed(3)),
        activity: [
          {
            id: uid('ad'),
            label: 'Privacy-preserving ad (sample)',
            amount,
            at: Date.now(),
          },
          ...current.rewards.activity,
        ].slice(0, 40),
      },
    }));
    return amount;
  }, []);

  const connectVpn = useCallback(async () => {
    setStore((current) => ({
      ...current,
      vpn: { ...current.vpn, status: 'connecting', proxyError: '' },
    }));
    await new Promise((resolve) => setTimeout(resolve, 850));
    setStore((current) => ({
      ...current,
      vpn: {
        ...current.vpn,
        status: 'connected',
        connectedAt: Date.now(),
        proxyError: '',
      },
    }));
  }, []);

  const disconnectVpn = useCallback(async () => {
    const { proxyEnabled } = store.vpn;
    if (proxyEnabled) await bridge.proxy.set({ enabled: false, rules: '' });
    setStore((current) => ({
      ...current,
      vpn: { ...current.vpn, status: 'off', connectedAt: null, proxyEnabled: false },
    }));
  }, [store.vpn.proxyEnabled]);

  const setVpnRegion = useCallback((regionId: string) => {
    setStore((current) => ({ ...current, vpn: { ...current.vpn, regionId } }));
  }, []);

  const setVpnOptions = useCallback((patch: Partial<VpnUiState>) => {
    setStore((current) => ({ ...current, vpn: { ...current.vpn, ...patch } }));
  }, []);

  const applyProxy = useCallback(async (enabled: boolean, rules: string) => {
    const result = await bridge.proxy.set({ enabled, rules });
    setStore((current) => ({
      ...current,
      vpn: {
        ...current.vpn,
        proxyEnabled: Boolean(result.ok && enabled),
        proxyRules: rules,
        proxyError: result.ok ? '' : result.error || 'Could not apply proxy.',
      },
    }));
    return result;
  }, []);

  const clearBrowsingData = useCallback(() => {
    setStore((current) => ({
      ...current,
      history: [],
      totalBlocked: 0,
      rewards: { ...DEFAULT_REWARDS, activity: [] },
    }));
  }, []);

  return {
    ...store,
    activeTab,
    updateTab,
    openTab,
    closeTab,
    selectTab,
    navigateTab,
    recordNavigation,
    setShieldStats,
    toggleShieldForHost,
    updateSettings,
    setSearchEngine,
    toggleBookmark,
    removeBookmark,
    clearHistory,
    claimReward,
    connectVpn,
    disconnectVpn,
    setVpnRegion,
    setVpnOptions,
    applyProxy,
    clearBrowsingData,
  };
}

export type DesktopController = ReturnType<typeof useDesktopState>;

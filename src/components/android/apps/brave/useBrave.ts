import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Bookmark,
  type BraveSettings,
  type BraveState,
  type BraveTab,
  DEFAULT_SETTINGS,
  type HistoryEntry,
  INTERNAL_PAGES,
  type PlaylistItem,
  type RewardsActivity,
  type SearchEngineId,
  type ShieldPrefKey,
  type ShieldStats,
  type VpnRegion,
  type VpnState,
  createTab,
  dayKey,
  hostOf,
  internalPageFromUrl,
  isInternalUrl,
  titleForUrl,
  uid,
  resolveInput,
  vpnRegionById,
} from './model';
import { buildSiteShield } from './shields';

const STORAGE_KEY = 'droidpocket_brave_v1';
export const VPN_ACTIVE_KEY = 'droidpocket_brave_vpn_active';

const EMPTY_STATS: ShieldStats = { blockedTotal: 0, bandwidthSavedBytes: 0, timeSavedMs: 0, daily: {} };

function initialTabs(): { tabs: BraveTab[]; activeTabId: string } {
  const tab = createTab('');
  return { tabs: [tab], activeTabId: tab.id };
}

export function defaultState(): BraveState {
  const { tabs, activeTabId } = initialTabs();
  return {
    settings: { ...DEFAULT_SETTINGS },
    tabs,
    activeTabId,
    bookmarks: [],
    history: [],
    shieldStats: { ...EMPTY_STATS, daily: {} },
    siteOverrides: {},
    vpn: {
      status: 'off',
      regionId: 'auto',
      autoRegion: true,
      firewall: true,
      killSwitch: true,
      splitTunnel: [],
      connectedAt: null,
      sessionBytes: 0,
      monthlyBytes: 0,
    },
    rewards: {
      enabled: true,
      bat: 12.4,
      adsThisMonth: 0,
      earnedThisMonth: 0,
      autoContribute: false,
      activity: [],
    },
    wallet: { address: null, createdAt: null, network: 'Ethereum' },
    playlist: [],
    closedTabs: [],
  };
}

function loadState(): BraveState {
  const base = defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<BraveState>;
    const tabs = (parsed.tabs ?? []).filter((tab): tab is BraveTab => Boolean(tab?.id) && !tab.private);
    const activeTabId =
      tabs.find((tab) => tab.id === parsed.activeTabId)?.id ?? tabs[0]?.id ?? base.activeTabId;
    const vpn: VpnState = parsed.vpn
      ? {
          ...base.vpn,
          ...parsed.vpn,
          status: parsed.vpn.status === 'connected' ? 'connected' : 'off',
          sessionBytes: parsed.vpn.sessionBytes ?? 0,
        }
      : base.vpn;
    return {
      ...base,
      ...parsed,
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      tabs: tabs.length ? tabs : base.tabs,
      activeTabId,
      shieldStats: { ...EMPTY_STATS, ...(parsed.shieldStats ?? {}), daily: parsed.shieldStats?.daily ?? {} },
      siteOverrides: parsed.siteOverrides ?? {},
      vpn,
      rewards: { ...base.rewards, ...(parsed.rewards ?? {}), activity: parsed.rewards?.activity ?? [] },
      wallet: { ...base.wallet, ...(parsed.wallet ?? {}) },
      playlist: parsed.playlist ?? [],
      closedTabs: parsed.closedTabs ?? [],
      bookmarks: parsed.bookmarks ?? [],
      history: parsed.history ?? [],
    };
  } catch {
    return base;
  }
}

export interface BraveToast {
  id: string;
  message: string;
  kind: 'info' | 'success' | 'error';
}

export type BraveController = ReturnType<typeof useBrave>;

interface UseBraveOptions {
  onVirtualFileSaved?: () => void;
}

export function useBrave({ onVirtualFileSaved }: UseBraveOptions = {}) {
  const [state, setState] = useState<BraveState>(loadState);
  const stateRef = useRef(state);
  stateRef.current = state;

  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<BraveToast | null>(null);
  const toastTimer = useRef<number | null>(null);
  const vpnTimer = useRef<number | null>(null);
  const fileSinkRef = useRef(onVirtualFileSaved);
  fileSinkRef.current = onVirtualFileSaved;

  const apply = useCallback((next: BraveState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  /* Persist settings, tabs, history, rewards… but never private tabs. */
  useEffect(() => {
    try {
      const serializable: BraveState = {
        ...state,
        tabs: state.tabs.filter((tab) => !tab.private),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      /* ignore quota / opaque-origin errors */
    }
  }, [state]);

  useEffect(() => {
    const connected = state.vpn.status === 'connected';
    try {
      localStorage.setItem(VPN_ACTIVE_KEY, connected ? '1' : '0');
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent('droidpocket:vpn', { detail: { connected } }));
  }, [state.vpn.status]);

  /* Simulated data counter for the sandbox tunnel. */
  useEffect(() => {
    if (state.vpn.status !== 'connected') return;
    const interval = window.setInterval(() => {
      const current = stateRef.current;
      if (current.vpn.status !== 'connected') return;
      const delta = 400_000 + Math.floor(Math.random() * 2_400_000);
      apply({
        ...current,
        vpn: {
          ...current.vpn,
          sessionBytes: current.vpn.sessionBytes + delta,
          monthlyBytes: current.vpn.monthlyBytes + delta,
        },
      });
    }, 9000);
    return () => window.clearInterval(interval);
  }, [state.vpn.status, apply]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (vpnTimer.current) window.clearTimeout(vpnTimer.current);
    };
  }, []);

  const showToast = useCallback((message: string, kind: BraveToast['kind'] = 'info') => {
    setToast({ id: uid('toast'), message, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const activeTab = useMemo(() => {
    return state.tabs.find((tab) => tab.id === state.activeTabId) ?? state.tabs[0];
  }, [state.tabs, state.activeTabId]);

  const activeShield = useMemo(
    () => buildSiteShield(activeTab?.url ?? '', state.settings, state.siteOverrides),
    [activeTab?.url, state.settings, state.siteOverrides]
  );

  const openInternal = useCallback(
    (page: Exclude<keyof typeof INTERNAL_PAGES, never>) => {
      const current = stateRef.current;
      const url = INTERNAL_PAGES[page].path;
      const tab = current.tabs.find((item) => item.id === current.activeTabId);
      if (!tab) return;
      const history = [...tab.history.slice(0, tab.historyIndex + 1), url];
      const nextTab: BraveTab = {
        ...tab,
        url,
        title: INTERNAL_PAGES[page].title,
        reader: false,
        history,
        historyIndex: history.length - 1,
      };
      apply({
        ...current,
        tabs: current.tabs.map((item) => (item.id === tab.id ? nextTab : item)),
      });
      setReloadTick((tick) => tick + 1);
    },
    [apply]
  );

  const navigate = useCallback(
    (
      input: string,
      options: { newTab?: boolean; privateTab?: boolean; tabId?: string; title?: string } = {}
    ) => {
      const current = stateRef.current;
      let url = resolveInput(input, current.settings.searchEngine);
      if (current.settings.httpsUpgrade && /^http:\/\//i.test(url)) {
        url = url.replace(/^http:\/\//i, 'https://');
      }
      const title = options.title ?? titleForUrl(url, options.privateTab);

      const targetId = options.tabId ?? (options.newTab ? null : current.activeTabId);
      const existing = targetId ? current.tabs.find((tab) => tab.id === targetId) : null;

      let tabs: BraveTab[];
      let activeTabId: string;

      if (existing) {
        const history = [...existing.history.slice(0, existing.historyIndex + 1), url];
        const nextTab: BraveTab = {
          ...existing,
          url,
          title,
          reader: false,
          history,
          historyIndex: history.length - 1,
        };
        tabs = current.tabs.map((tab) => (tab.id === existing.id ? nextTab : tab));
        activeTabId = existing.id;
      } else {
        const tab = createTab(url, options.privateTab ?? false);
        tab.title = title;
        tabs = [tab, ...current.tabs];
        activeTabId = tab.id;
      }

      let nextState: BraveState = { ...current, tabs, activeTabId };

      const isWeb = !isInternalUrl(url);
      if (isWeb) {
        const shield = buildSiteShield(url, current.settings, current.siteOverrides);
        const today = dayKey();
        nextState = {
          ...nextState,
          shieldStats: {
            blockedTotal: current.shieldStats.blockedTotal + shield.total,
            bandwidthSavedBytes: current.shieldStats.bandwidthSavedBytes + shield.bandwidthSavedBytes,
            timeSavedMs: current.shieldStats.timeSavedMs + shield.timeSavedMs,
            daily: {
              ...current.shieldStats.daily,
              [today]: (current.shieldStats.daily[today] ?? 0) + shield.total,
            },
          },
        };
        if (!options.privateTab) {
          const entry: HistoryEntry = {
            id: uid('hist'),
            url,
            title,
            host: hostOf(url),
            visitedAt: Date.now(),
            private: false,
          };
          const lastEntry = current.history[0];
          nextState = {
            ...nextState,
            history:
              lastEntry && lastEntry.url === url ? current.history : [entry, ...current.history].slice(0, 500),
          };
        }
      }

      apply(nextState);
      setReloadTick((tick) => tick + 1);
      setLoading(true);
      window.setTimeout(() => setLoading(false), 900);
    },
    [apply]
  );

  const goBack = useCallback(() => {
    const current = stateRef.current;
    const tab = current.tabs.find((item) => item.id === current.activeTabId);
    if (!tab || tab.historyIndex <= 0) return;
    const index = tab.historyIndex - 1;
    const url = tab.history[index];
    const nextTab: BraveTab = {
      ...tab,
      url,
      historyIndex: index,
      title: titleForUrl(url),
      reader: false,
    };
    apply({
      ...current,
      tabs: current.tabs.map((item) => (item.id === tab.id ? nextTab : item)),
    });
    setReloadTick((tick) => tick + 1);
  }, [apply]);

  const goForward = useCallback(() => {
    const current = stateRef.current;
    const tab = current.tabs.find((item) => item.id === current.activeTabId);
    if (!tab || tab.historyIndex >= tab.history.length - 1) return;
    const index = tab.historyIndex + 1;
    const url = tab.history[index];
    const nextTab: BraveTab = {
      ...tab,
      url,
      historyIndex: index,
      title: titleForUrl(url),
      reader: false,
    };
    apply({
      ...current,
      tabs: current.tabs.map((item) => (item.id === tab.id ? nextTab : item)),
    });
    setReloadTick((tick) => tick + 1);
  }, [apply]);

  const reload = useCallback(() => {
    setReloadTick((tick) => tick + 1);
    setLoading(true);
    window.setTimeout(() => setLoading(false), 700);
  }, []);

  const goHome = useCallback(() => {
    navigate('brave://newtab', { tabId: stateRef.current.activeTabId });
  }, [navigate]);

  const backOrHome = useCallback(() => {
    const current = stateRef.current;
    const tab = current.tabs.find((item) => item.id === current.activeTabId);
    if (tab && tab.historyIndex > 0) goBack();
    else navigate('brave://newtab', { tabId: current.activeTabId });
  }, [goBack, navigate]);

  const setActiveTab = useCallback(
    (tabId: string) => {
      const current = stateRef.current;
      if (!current.tabs.some((tab) => tab.id === tabId)) return;
      apply({ ...current, activeTabId: tabId });
      setReloadTick((tick) => tick + 1);
    },
    [apply]
  );

  const openNewTab = useCallback(
    (isPrivate = false) => {
      const current = stateRef.current;
      const tab = createTab('', isPrivate);
      apply({ ...current, tabs: [tab, ...current.tabs], activeTabId: tab.id });
      setReloadTick((tick) => tick + 1);
    },
    [apply]
  );

  const closeTab = useCallback(
    (tabId: string) => {
      const current = stateRef.current;
      const closing = current.tabs.find((tab) => tab.id === tabId);
      if (!closing) return;
      const remaining = current.tabs.filter((tab) => tab.id !== tabId);
      if (remaining.length === 0) {
        const tab = createTab('');
        apply({ ...current, tabs: [tab], activeTabId: tab.id });
        return;
      }
      const activeTabId =
        current.activeTabId === tabId ? remaining[0].id : current.activeTabId;
      apply({
        ...current,
        tabs: remaining,
        activeTabId,
        closedTabs: closing.private
          ? current.closedTabs
          : [{ url: closing.url, title: closing.title, closedAt: Date.now() }, ...current.closedTabs].slice(0, 12),
        playlist: current.playlist,
      });
    },
    [apply]
  );

  const closePrivateTabs = useCallback(() => {
    const current = stateRef.current;
    const remaining = current.tabs.filter((tab) => !tab.private);
    if (remaining.length === 0) {
      const tab = createTab('');
      apply({ ...current, tabs: [tab], activeTabId: tab.id });
      return;
    }
    apply({
      ...current,
      tabs: remaining,
      activeTabId: remaining.some((tab) => tab.id === current.activeTabId)
        ? current.activeTabId
        : remaining[0].id,
    });
  }, [apply]);

  const reopenClosedTab = useCallback(() => {
    const current = stateRef.current;
    const last = current.closedTabs[0];
    if (!last) return;
    const tab = createTab(last.url);
    tab.title = last.title;
    apply({
      ...current,
      tabs: [tab, ...current.tabs],
      activeTabId: tab.id,
      closedTabs: current.closedTabs.slice(1),
    });
  }, [apply]);

  const toggleReader = useCallback(
    (enabled?: boolean) => {
      const current = stateRef.current;
      const tab = current.tabs.find((item) => item.id === current.activeTabId);
      if (!tab) return;
      const reader = enabled ?? !tab.reader;
      apply({
        ...current,
        tabs: current.tabs.map((item) => (item.id === tab.id ? { ...item, reader } : item)),
      });
    },
    [apply]
  );

  const updateSettings = useCallback(
    (patch: Partial<BraveSettings>) => {
      const current = stateRef.current;
      apply({ ...current, settings: { ...current.settings, ...patch } });
    },
    [apply]
  );

  const updateSettingsValue = useCallback(
    <K extends keyof BraveSettings>(key: K, value: BraveSettings[K]) => {
      const current = stateRef.current;
      apply({ ...current, settings: { ...current.settings, [key]: value } });
    },
    [apply]
  );

  const setSearchEngine = useCallback(
    (engine: SearchEngineId) => updateSettingsValue('searchEngine', engine),
    [updateSettingsValue]
  );

  const setSiteShield = useCallback(
    (host: string, key: ShieldPrefKey, value: boolean) => {
      const current = stateRef.current;
      const existing = current.siteOverrides[host] ?? {};
      apply({
        ...current,
        siteOverrides: { ...current.siteOverrides, [host]: { ...existing, [key]: value } },
      });
    },
    [apply]
  );

  const resetSiteShield = useCallback(
    (host: string) => {
      const current = stateRef.current;
      const next = { ...current.siteOverrides };
      delete next[host];
      apply({ ...current, siteOverrides: next });
    },
    [apply]
  );

  const isBookmarked = useCallback(
    (url: string) => state.bookmarks.some((bookmark) => bookmark.url === url),
    [state.bookmarks]
  );

  const toggleBookmark = useCallback(
    (url: string, title: string) => {
      if (isInternalUrl(url)) {
        showToast('Internal pages cannot be bookmarked', 'error');
        return;
      }
      const current = stateRef.current;
      const existing = current.bookmarks.find((bookmark) => bookmark.url === url);
      if (existing) {
        apply({ ...current, bookmarks: current.bookmarks.filter((bookmark) => bookmark.url !== url) });
        showToast('Bookmark removed', 'info');
        return;
      }
      const bookmark: Bookmark = { id: uid('bm'), url, title, createdAt: Date.now() };
      apply({ ...current, bookmarks: [bookmark, ...current.bookmarks] });
      showToast('Bookmarked', 'success');
    },
    [apply, showToast]
  );

  const removeBookmark = useCallback(
    (id: string) => {
      const current = stateRef.current;
      apply({ ...current, bookmarks: current.bookmarks.filter((bookmark) => bookmark.id !== id) });
    },
    [apply]
  );

  const removeHistoryEntry = useCallback(
    (id: string) => {
      const current = stateRef.current;
      apply({ ...current, history: current.history.filter((entry) => entry.id !== id) });
    },
    [apply]
  );

  const clearHistory = useCallback(() => {
    const current = stateRef.current;
    apply({ ...current, history: [] });
    showToast('Browsing history cleared', 'success');
  }, [apply, showToast]);

  const resetShieldStats = useCallback(() => {
    const current = stateRef.current;
    apply({ ...current, shieldStats: { ...EMPTY_STATS, daily: {} } });
    showToast('Shields counters reset', 'success');
  }, [apply, showToast]);

  /* ------------------------------- VPN ---------------------------------- */

  const connectVpn = useCallback(
    (regionId?: string) => {
      const current = stateRef.current;
      if (current.vpn.status === 'connected' || current.vpn.status === 'connecting') return;
      const target = regionId ?? current.vpn.regionId;
      apply({ ...current, vpn: { ...current.vpn, regionId: target, status: 'connecting' } });
      if (vpnTimer.current) window.clearTimeout(vpnTimer.current);
      vpnTimer.current = window.setTimeout(() => {
        const now = stateRef.current;
        apply({
          ...now,
          vpn: { ...now.vpn, status: 'connected', connectedAt: Date.now(), sessionBytes: 0 },
        });
      }, 1300);
    },
    [apply]
  );

  const disconnectVpn = useCallback(() => {
    const current = stateRef.current;
    if (current.vpn.status !== 'connected' && current.vpn.status !== 'connecting') return;
    apply({ ...current, vpn: { ...current.vpn, status: 'disconnecting' } });
    if (vpnTimer.current) window.clearTimeout(vpnTimer.current);
    vpnTimer.current = window.setTimeout(() => {
      const now = stateRef.current;
      apply({
        ...now,
        vpn: { ...now.vpn, status: 'off', connectedAt: null, sessionBytes: 0 },
      });
    }, 650);
  }, [apply]);

  const setVpnRegion = useCallback(
    (regionId: string) => {
      const current = stateRef.current;
      apply({
        ...current,
        vpn: { ...current.vpn, regionId, autoRegion: regionId === 'auto' },
      });
      if (current.vpn.status === 'connected') {
        showToast(`Reconnected through ${vpnRegionById(regionId).city}`, 'success');
      }
    },
    [apply, showToast]
  );

  const updateVpn = useCallback(
    (patch: Partial<BraveState['vpn']>) => {
      const current = stateRef.current;
      apply({ ...current, vpn: { ...current.vpn, ...patch } });
    },
    [apply]
  );

  const toggleSplitTunnel = useCallback(
    (host: string) => {
      const clean = host.trim().toLowerCase();
      if (!clean) return;
      const current = stateRef.current;
      const exists = current.vpn.splitTunnel.includes(clean);
      apply({
        ...current,
        vpn: {
          ...current.vpn,
          splitTunnel: exists
            ? current.vpn.splitTunnel.filter((item) => item !== clean)
            : [...current.vpn.splitTunnel, clean],
        },
      });
    },
    [apply]
  );

  const vpnRegion = useMemo<VpnRegion>(() => vpnRegionById(state.vpn.regionId), [state.vpn.regionId]);
  const effectiveVpnIp = useMemo(() => {
    if (state.vpn.regionId === 'auto') {
      return VPN_REGIONS_FALLBACK_IP;
    }
    return vpnRegion.ip;
  }, [state.vpn.regionId, vpnRegion.ip]);

  /* ----------------------------- Rewards -------------------------------- */

  const claimAdReward = useCallback(() => {
    const current = stateRef.current;
    if (!current.rewards.enabled) {
      showToast('Turn on Brave Rewards first', 'error');
      return;
    }
    const last = current.rewards.activity.find((item) => item.kind === 'ad');
    if (last && Date.now() - last.at < 12_000) {
      showToast('Next sample ad unlocks in a few seconds', 'info');
      return;
    }
    const amount = Math.round((0.05 + Math.random() * 0.2) * 100) / 100;
    const activity: RewardsActivity = {
      id: uid('bat'),
      kind: 'ad',
      label: 'Sample ad from Brave Ads',
      amount,
      at: Date.now(),
    };
    apply({
      ...current,
      rewards: {
        ...current.rewards,
        bat: current.rewards.bat + amount,
        adsThisMonth: current.rewards.adsThisMonth + 1,
        earnedThisMonth: Math.round((current.rewards.earnedThisMonth + amount) * 100) / 100,
        activity: [activity, ...current.rewards.activity].slice(0, 40),
      },
    });
    showToast(`+${amount.toFixed(2)} BAT added (sandbox ledger)`, 'success');
  }, [apply, showToast]);

  const tipCreator = useCallback(
    (site: string, amount: number) => {
      const current = stateRef.current;
      if (!current.rewards.enabled) {
        showToast('Brave Rewards is off', 'error');
        return;
      }
      if (current.rewards.bat < amount) {
        showToast('Not enough BAT for this tip', 'error');
        return;
      }
      const activity: RewardsActivity = {
        id: uid('bat'),
        kind: 'tip',
        label: `Tip to ${site || 'this site'}`,
        amount: -amount,
        at: Date.now(),
      };
      apply({
        ...current,
        rewards: {
          ...current.rewards,
          bat: Math.round((current.rewards.bat - amount) * 100) / 100,
          activity: [activity, ...current.rewards.activity].slice(0, 40),
        },
      });
      showToast(`Tipped ${amount} BAT to ${site || 'this site'}`, 'success');
    },
    [apply, showToast]
  );

  const toggleRewards = useCallback(
    (enabled: boolean) => {
      const current = stateRef.current;
      apply({ ...current, rewards: { ...current.rewards, enabled } });
    },
    [apply]
  );

  const toggleAutoContribute = useCallback(
    (enabled: boolean) => {
      const current = stateRef.current;
      apply({ ...current, rewards: { ...current.rewards, autoContribute: enabled } });
    },
    [apply]
  );

  /* ----------------------------- Wallet --------------------------------- */

  const createSandboxWallet = useCallback(() => {
    const current = stateRef.current;
    const bytes = new Uint8Array(20);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    const address = `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    apply({
      ...current,
      wallet: { address, createdAt: Date.now(), network: current.wallet.network },
    });
    showToast('Sandbox wallet created — no real keys', 'success');
  }, [apply, showToast]);

  const setWalletNetwork = useCallback(
    (network: BraveState['wallet']['network']) => {
      const current = stateRef.current;
      apply({ ...current, wallet: { ...current.wallet, network } });
    },
    [apply]
  );

  /* ---------------------------- Playlist -------------------------------- */

  const addToPlaylist = useCallback(
    (item: PlaylistItem) => {
      const current = stateRef.current;
      if (current.playlist.some((entry) => entry.fileId === item.fileId)) return;
      apply({ ...current, playlist: [item, ...current.playlist].slice(0, 60) });
    },
    [apply]
  );

  const removeFromPlaylist = useCallback(
    (id: string) => {
      const current = stateRef.current;
      apply({ ...current, playlist: current.playlist.filter((item) => item.id !== id) });
    },
    [apply]
  );

  const notifyFileSaved = useCallback(() => {
    fileSinkRef.current?.();
  }, []);

  const resetBrowser = useCallback(() => {
    const fresh = defaultState();
    const tab = createTab('');
    apply({ ...fresh, tabs: [tab], activeTabId: tab.id });
    showToast('Brave reset to factory defaults', 'success');
  }, [apply, showToast]);

  const page = useMemo(() => internalPageFromUrl(activeTab?.url ?? ''), [activeTab?.url]);
  const canGoBack = Boolean(activeTab && activeTab.historyIndex > 0);
  const canGoForward = Boolean(activeTab && activeTab.historyIndex < activeTab.history.length - 1);
  const blockedToday = state.shieldStats.daily[dayKey()] ?? 0;
  const privateTabs = state.tabs.filter((tab) => tab.private).length;

  return {
    state,
    settings: state.settings,
    tabs: state.tabs,
    activeTab,
    activeShield,
    page,
    canGoBack,
    canGoForward,
    reloadTick,
    loading,
    toast,
    showToast,
    vpnRegion,
    effectiveVpnIp,
    blockedToday,
    privateTabs,
    navigate,
    openInternal,
    goBack,
    goForward,
    reload,
    finishLoading: () => setLoading(false),
    goHome,
    backOrHome,
    setActiveTab,
    openNewTab,
    closeTab,
    closePrivateTabs,
    reopenClosedTab,
    toggleReader,
    updateSettings,
    updateSettingsValue,
    setSearchEngine,
    setSiteShield,
    resetSiteShield,
    isBookmarked,
    toggleBookmark,
    removeBookmark,
    removeHistoryEntry,
    clearHistory,
    resetShieldStats,
    connectVpn,
    disconnectVpn,
    setVpnRegion,
    updateVpn,
    toggleSplitTunnel,
    claimAdReward,
    tipCreator,
    toggleRewards,
    toggleAutoContribute,
    createSandboxWallet,
    setWalletNetwork,
    addToPlaylist,
    removeFromPlaylist,
    notifyFileSaved,
    resetBrowser,
    dismissToast: () => setToast(null),
  };
}

/** Stable pseudo "exit IP" for auto-select; the page shows it as the tunnel IP. */
const VPN_REGIONS_FALLBACK_IP = '104.28.14.61';

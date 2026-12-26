import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Gift,
  Globe2,
  Home,
  LockKeyhole,
  Menu as MenuIcon,
  Plus,
  RotateCw,
  Search,
  Shield,
  ShieldCheck,
  Star,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { searchEngineById, titleForUrl } from './model';
import { bridge, isDesktopShell } from './bridge';
import { hostLabel, isYoutubeUrl, isVimeoUrl } from './format';
import {
  BookmarksPanel,
  DownloadsPanel,
  HistoryPanel,
  MediaPanel,
  MenuPanel,
  RewardsPanel,
  SettingsModal,
  ShieldsPanel,
  VpnPanel,
  type MenuAction,
} from './Panels';
import { StartPage } from './StartPage';
import type {
  AppInfo,
  DesktopSettings,
  MediaAvailability,
  MediaJobProgress,
  NativeDownload,
  PanelId,
} from './types';
import { useDesktopState } from './useDesktopState';
import { WebViewPane, type HTMLWebViewElementLike } from './WebViewPane';

const GITHUB_URL = 'https://github.com/nosenseofthehumor-web/emulator-';

export function DesktopBrowser() {
  const controller = useDesktopState();
  const {
    tabs,
    activeTab,
    settings,
    bookmarks,
    history,
    rewards,
    vpn,
    disabledShieldHosts,
    totalBlocked,
  } = controller;

  const webviewRef = useRef<HTMLWebViewElementLike | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const activeIdRef = useRef(activeTab?.id ?? '');
  activeIdRef.current = activeTab?.id ?? '';
  const navigateTab = controller.navigateTab;
  const updateTab = controller.updateTab;
  const recordNavigation = controller.recordNavigation;
  const setShieldStats = controller.setShieldStats;
  const openTab = controller.openTab;
  const closeTab = controller.closeTab;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;


  const [panel, setPanel] = useState<PanelId>(null);
  const [addressDraft, setAddressDraft] = useState(activeTab?.url ?? '');
  const [addressFocused, setAddressFocused] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [mediaAvailability, setMediaAvailability] = useState<MediaAvailability | null>(null);
  const [downloads, setDownloads] = useState<NativeDownload[]>([]);
  const [mediaJobs, setMediaJobs] = useState<MediaJobProgress[]>([]);
  const [mediaInitialUrl, setMediaInitialUrl] = useState('');
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'warn' } | null>(null);

  const notify = useCallback((message: string, tone: 'ok' | 'warn' = 'ok') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    document.title = activeTab?.title ? `${activeTab.title} — Vela Browser` : 'Vela Browser';
  }, [activeTab?.title]);

  useEffect(() => {
    if (!addressFocused) setAddressDraft(activeTab?.url ?? '');
  }, [activeTab?.url, addressFocused]);

  useEffect(() => {
    void bridge.info().then(setAppInfo).catch(() => {});
    void bridge.media.available().then(setMediaAvailability).catch(() => {});
    void bridge.downloads.list().then(setDownloads).catch(() => {});
  }, []);

  useEffect(() => {
    const unsubscribe = bridge.downloads.onUpdate((payload) => {
      if ('clear' in payload) {
        setDownloads([]);
        return;
      }
      setDownloads((current) => {
        const rest = current.filter((item) => item.id !== payload.id);
        return [payload, ...rest].slice(0, 60);
      });
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const unsubscribe = bridge.media.onProgress((job) => {
      setMediaJobs((current) => {
        const next = current.filter((item) => item.id !== job.id);
        return [job, ...next].slice(0, 20);
      });
      if (job.status === 'completed') {
        notify(`Saved “${job.title}” to the Vela Browser downloads folder`);
      } else if (job.status === 'failed') {
        notify(job.error || 'Media extraction failed', 'warn');
      }
    });
    return unsubscribe;
  }, [notify]);

  const openTabRef = useRef(openTab);
  openTabRef.current = openTab;
  const activePrivateRef = useRef(false);
  activePrivateRef.current = Boolean(activeTab?.private);

  useEffect(() => {
    const unsubscribe = bridge.onOpenUrl((url) => {
      if (!/^https?:\/\//i.test(url)) return;
      openTabRef.current(activePrivateRef.current, url);
      setPanel(null);
    });
    return unsubscribe;
  }, []);

  // Push shield preferences into the Chromium network stack.
  useEffect(() => {
    void bridge.shields.set({
      enabled: settings.shieldsEnabled,
      httpsUpgrade: settings.httpsUpgrade,
      youtubeAds: settings.youtubeAds,
      disabledHosts: disabledShieldHosts,
    });
  }, [settings.shieldsEnabled, settings.httpsUpgrade, settings.youtubeAds, disabledShieldHosts]);

  const handleInternal = useCallback(
    (raw: string) => {
      const page = raw
        .replace(/^vela:\/\//i, '')
        .replace(/^\/+|\/+$/g, '')
        .split(/[/?#]/)[0]
        .toLowerCase();
      if (page === 'newtab' || page === '') {
        updateTab(activeIdRef.current, {
          url: '',
          title: 'New tab',
          loading: false,
          errorText: undefined,
          blocked: 0,
          blockedHosts: [],
          canGoBack: false,
          canGoForward: false,
        });
        setPanel(null);
        return;
      }
      const map: Record<string, PanelId> = {
        settings: 'settings',
        downloads: 'downloads',
        history: 'history',
        bookmarks: 'bookmarks',
        vpn: 'vpn',
        rewards: 'rewards',
        shields: 'shields',
        about: 'settings',
        media: 'media',
      };
      setPanel(map[page] ?? 'settings');
    },
    [updateTab]
  );

  const go = useCallback(
    (raw: string) => {
      const input = raw.trim();
      if (!input) return;
      if (input.startsWith('vela://')) {
        handleInternal(input);
        return;
      }
      const tabId = activeIdRef.current;
      const target = navigateTab(tabId, input);
      if (!target) return;
      const view = webviewRef.current;
      if (view) {
        try {
          void view.loadURL(target);
        } catch {
          /* the pane will mount with the URL instead */
        }
      }
      setPanel(null);
      setAddressDraft(target);
      setAddressFocused(false);
      addressInputRef.current?.blur();
    },
    [handleInternal, navigateTab]
  );

  const openTabWith = useCallback(
    (privateTab = false, url = '') => {
      openTab(privateTab, url);
      setPanel(null);
      if (!url) {
        setTimeout(() => addressInputRef.current?.focus(), 30);
      }
    },
    [openTab]
  );

  const closeTabById = useCallback(
    (id: string) => {
      closeTab(id);
    },
    [closeTab]
  );

  const submitAddress = (event: FormEvent) => {
    event.preventDefault();
    go(addressDraft);
  };

  const reload = useCallback(() => {
    const view = webviewRef.current;
    if (!view) return;
    try {
      view.reload();
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (!modifier) {
        if (event.key === 'F5') {
          event.preventDefault();
          reload();
        }
        if (event.key === 'Escape') setPanel(null);
        return;
      }
      switch (event.key.toLowerCase()) {
        case 't':
          event.preventDefault();
          if (event.shiftKey) openTabWith(true);
          else openTabWith(false);
          break;
        case 'w':
          event.preventDefault();
          if (activeIdRef.current) closeTabById(activeIdRef.current);
          break;
        case 'l':
          event.preventDefault();
          addressInputRef.current?.focus();
          addressInputRef.current?.select();
          break;
        case 'r':
          event.preventDefault();
          reload();
          break;
        case 'j':
          event.preventDefault();
          setPanel('downloads');
          break;
        case 'h':
          event.preventDefault();
          setPanel('history');
          break;
        case 'o':
          if (event.shiftKey) {
            event.preventDefault();
            setPanel('bookmarks');
          }
          break;
        case ',':
          event.preventDefault();
          setPanel('settings');
          break;
        case '=':
        case '+':
          event.preventDefault();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeTabById, openTabWith, reload]);

  /* ---- webview event callbacks (stable) ---------------------------------- */

  const handleNavigate = useCallback(
    (url: string) => {
      const id = activeIdRef.current;
      if (id && /^https?:\/\//i.test(url)) recordNavigation(id, url);
    },
    [recordNavigation]
  );

  const handleTitle = useCallback(
    (title: string) => {
      const id = activeIdRef.current;
      if (id && title.trim()) updateTab(id, { title: title.trim() });
    },
    [updateTab]
  );

  const handleFavicon = useCallback(
    (favicon: string) => {
      const id = activeIdRef.current;
      if (id) updateTab(id, { favicon });
    },
    [updateTab]
  );

  const handleLoading = useCallback(
    (loading: boolean) => {
      const id = activeIdRef.current;
      if (id) updateTab(id, { loading });
    },
    [updateTab]
  );

  const handleNavState = useCallback(
    (nav: { canGoBack: boolean; canGoForward: boolean }) => {
      const id = activeIdRef.current;
      if (id) updateTab(id, nav);
    },
    [updateTab]
  );

  const handleFail = useCallback(
    (message: string) => {
      const id = activeIdRef.current;
      if (id) updateTab(id, { errorText: message, loading: false });
    },
    [updateTab]
  );

  const handleShieldStats = useCallback(
    (blocked: number, hosts: string[]) => {
      const id = activeIdRef.current;
      if (id) setShieldStats(id, blocked, hosts);
    },
    [setShieldStats]
  );

  const handleRetry = useCallback(() => {
    const view = webviewRef.current;
    if (view) {
      try {
        view.reload();
        return;
      } catch {
        /* fall through */
      }
    }
    const tab = activeTabRef.current;
    if (tab?.url) {
      updateTab(tab.id, { errorText: undefined, loading: true });
      void navigateTab(tab.id, tab.url);
    }
  }, [navigateTab, updateTab]);

  /* ---- derived ----------------------------------------------------------- */

  const engine = searchEngineById(settings.searchEngine);
  const isStartPage = !activeTab?.url;
  const isBookmarked = Boolean(activeTab?.url && bookmarks.some((bookmark) => bookmark.url === activeTab.url));
  const activeHost = hostLabel(activeTab?.url ?? '');
  const siteDisabled = activeHost ? disabledShieldHosts.includes(activeHost) : false;
  const activeDownloads =
    downloads.filter((download) => download.state === 'progressing').length +
    mediaJobs.filter((job) => job.status === 'downloading').length;

  const suggestions = useMemo(() => {
    const query = addressDraft.trim().toLowerCase();
    if (!query) return history.slice(0, 5);
    const seen = new Set<string>();
    return [...bookmarks, ...history]
      .filter((entry) => {
        if (seen.has(entry.url)) return false;
        const matches =
          entry.url.toLowerCase().includes(query) || entry.title.toLowerCase().includes(query);
        if (matches) seen.add(entry.url);
        return matches;
      })
      .slice(0, 5);
  }, [addressDraft, bookmarks, history]);

  const openMediaPanel = () => {
    const url = activeTab?.url && /^https?:\/\//i.test(activeTab.url) ? activeTab.url : '';
    setMediaInitialUrl(url);
    setPanel('media');
  };

  const handleMenuAction = (action: MenuAction) => {
    switch (action) {
      case 'new-tab':
        openTabWith(false);
        break;
      case 'new-private':
        openTabWith(true);
        break;
      case 'bookmarks':
        setPanel('bookmarks');
        break;
      case 'history':
        setPanel('history');
        break;
      case 'downloads':
        setPanel('downloads');
        break;
      case 'media':
        openMediaPanel();
        break;
      case 'vpn':
        setPanel('vpn');
        break;
      case 'rewards':
        setPanel('rewards');
        break;
      case 'settings':
        setPanel('settings');
        break;
      case 'open-downloads':
        if (appInfo?.downloadDir) void bridge.openPath(appInfo.downloadDir);
        break;
      case 'github':
        void bridge.openExternal(GITHUB_URL);
        break;
      case 'about':
        setPanel('settings');
        break;
      default:
        break;
    }
  };

  const applySettings = (patch: Partial<DesktopSettings>) => {
    controller.updateSettings(patch);
    if (patch.shieldsEnabled === false) notify('Shields disabled', 'warn');
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0f1115] text-slate-200">
      {/* Tab strip ---------------------------------------------------------- */}
      <div className="flex h-10 shrink-0 items-end gap-1 bg-[#0b0d11] px-2 pt-1.5">
        <div className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const active = tab.id === activeTab?.id;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={active}
                tabIndex={0}
                onClick={() => controller.selectTab(tab.id)}
                onAuxClick={(event) => {
                  if (event.button === 1) closeTabById(tab.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') controller.selectTab(tab.id);
                }}
                className={`group flex h-8 min-w-[140px] max-w-[220px] shrink-0 cursor-default items-center gap-2 rounded-t-lg border border-b-0 px-2.5 text-[11px] transition ${
                  active
                    ? 'border-white/[0.07] bg-[#0f1115] text-slate-100'
                    : 'border-transparent bg-[#12151a] text-slate-400 hover:bg-[#171b21] hover:text-slate-200'
                }`}
                title={tab.title}
              >
                {tab.private ? (
                  <LockKeyhole className="h-3 w-3 shrink-0 text-purple-400" />
                ) : tab.favicon ? (
                  <img src={tab.favicon} alt="" className="h-3.5 w-3.5 shrink-0 rounded-sm" />
                ) : tab.loading ? (
                  <span className="h-3 w-3 shrink-0 animate-spin rounded-full border border-slate-500 border-t-transparent" />
                ) : (
                  <Globe2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                )}
                <span className="min-w-0 flex-1 truncate">{tab.title || 'New tab'}</span>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeTabById(tab.id);
                  }}
                  className={`shrink-0 rounded p-0.5 transition hover:bg-white/15 ${
                    active ? 'text-slate-500 hover:text-slate-200' : 'text-transparent group-hover:text-slate-500'
                  }`}
                  aria-label="Close tab"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => openTabWith(false)}
            className="mb-0.5 ml-1 rounded-lg p-1.5 text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
            title="New tab (Ctrl+T)"
            aria-label="New tab"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {activeTab?.private && (
          <div className="mb-1 mr-1 flex items-center gap-1 rounded-full border border-purple-400/30 bg-purple-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-purple-300">
            <LockKeyhole className="h-2.5 w-2.5" /> Private
          </div>
        )}
        {!isDesktopShell && (
          <div className="mb-1 mr-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300">
            Web preview
          </div>
        )}
      </div>

      {/* Toolbar ------------------------------------------------------------ */}
      <div className="relative z-30 flex h-12 shrink-0 items-center gap-1 border-b border-white/[0.06] bg-[#12151a] px-2">
        <button
          type="button"
          disabled={!activeTab?.canGoBack}
          onClick={() => {
            try {
              webviewRef.current?.goBack();
            } catch {
              /* ignore */
            }
          }}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!activeTab?.canGoForward}
          onClick={() => {
            try {
              webviewRef.current?.goForward();
            } catch {
              /* ignore */
            }
          }}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
          aria-label="Forward"
        >
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={activeTab?.loading ? () => webviewRef.current?.stop() : reload}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-100"
          aria-label={activeTab?.loading ? 'Stop' : 'Reload'}
        >
          {activeTab?.loading ? <X className="h-4 w-4" /> : <RotateCw className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() =>
            controller.updateTab(activeIdRef.current, {
              url: '',
              title: 'New tab',
              loading: false,
              errorText: undefined,
              blocked: 0,
              blockedHosts: [],
            })
          }
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-100"
          aria-label="New tab page"
        >
          <Home className="h-3.5 w-3.5" />
        </button>

        <form onSubmit={submitAddress} className="relative mx-auto min-w-0 flex-1 max-w-3xl px-1">
          <div
            className={`flex h-8 items-center gap-1.5 rounded-xl border bg-[#0c0f13] px-2 transition ${
              addressFocused ? 'border-[#2DD4BF]/50 bg-[#0e1217]' : 'border-white/[0.07] hover:border-white/15'
            }`}
          >
            {settings.showShieldBadge ? (
              <button
                type="button"
                onClick={() => setPanel(panel === 'shields' ? null : 'shields')}
                className={`flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[10px] transition hover:bg-white/10 ${
                  !settings.shieldsEnabled || siteDisabled
                    ? 'text-slate-500'
                    : (activeTab?.blocked ?? 0) > 0
                      ? 'text-[#2DD4BF]'
                      : 'text-slate-400'
                }`}
                title={`Shields${activeHost ? ` · ${activeHost}` : ''}`}
              >
                {settings.shieldsEnabled && !siteDisabled ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <Shield className="h-3.5 w-3.5" />
                )}
                {activeTab?.blocked ? <span>{activeTab.blocked > 99 ? '99+' : activeTab.blocked}</span> : null}
              </button>
            ) : (
              <Shield className="ml-1 h-3.5 w-3.5 shrink-0 text-slate-500" />
            )}

            {isStartPage ? (
              <Search className="h-3 w-3 shrink-0 text-slate-600" />
            ) : activeTab?.url.startsWith('https://') ? (
              <LockKeyhole className="h-3 w-3 shrink-0 text-emerald-500" />
            ) : (
              <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" />
            )}

            <input
              ref={addressInputRef}
              value={addressDraft}
              onChange={(event) => setAddressDraft(event.target.value)}
              onFocus={(event) => {
                setAddressFocused(true);
                event.currentTarget.select();
              }}
              onBlur={() => {
                window.setTimeout(() => setAddressFocused(false), 120);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setAddressDraft(activeTab?.url ?? '');
                  event.currentTarget.blur();
                }
              }}
              placeholder={isStartPage ? `Search ${engine.label} or enter a URL` : ''}
              className="min-w-0 flex-1 bg-transparent text-[12px] text-slate-200 placeholder:text-slate-600 focus:outline-none"
              spellCheck={false}
              aria-label="Address and search bar"
            />

            {activeTab?.url && /^https?:\/\//i.test(activeTab.url) && (
              <button
                type="button"
                onClick={() => controller.toggleBookmark(activeTab.url, activeTab.title)}
                className={`shrink-0 rounded-md p-1 transition hover:bg-white/10 ${
                  isBookmarked ? 'text-[#2DD4BF]' : 'text-slate-500'
                }`}
                title={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
              >
                <Star className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-[#2DD4BF]' : ''}`} />
              </button>
            )}
          </div>

          {addressFocused && (suggestions.length > 0 || addressDraft.trim()) && (
            <div className="absolute left-1 right-1 top-9 z-50 overflow-hidden rounded-xl border border-white/10 bg-[#14171d] shadow-2xl">
              {addressDraft.trim() && !/^https?:\/\//i.test(addressDraft.trim()) && (
                <button
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    go(addressDraft);
                  }}
                  className="flex w-full items-center gap-2 border-b border-white/[0.06] px-3 py-2 text-left text-[12px] text-slate-300 hover:bg-white/[0.06]"
                >
                  <Search className="h-3.5 w-3.5 text-[#2DD4BF]" />
                  <span className="min-w-0 flex-1 truncate">
                    Search {engine.label} for <span className="font-medium text-white">{addressDraft.trim()}</span>
                  </span>
                </button>
              )}
              {suggestions.map((entry) => (
                <button
                  key={entry.url}
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    go(entry.url);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] text-slate-300 hover:bg-white/[0.06]"
                >
                  {entry.url === entry.url && entry.title ? (
                    <Globe2 className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{entry.title}</span>
                    <span className="block truncate text-[10px] text-slate-600">{hostLabel(entry.url)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </form>

        <button
          type="button"
          onClick={openMediaPanel}
          className={`flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] transition hover:bg-white/[0.07] ${
            activeTab?.url && (isYoutubeUrl(activeTab.url) || isVimeoUrl(activeTab.url))
              ? 'text-[#2DD4BF]'
              : 'text-slate-400 hover:text-slate-100'
          }`}
          title="Extract video or audio"
        >
          <Video className="h-4 w-4" />
          <span className="hidden xl:inline">Media</span>
        </button>

        <button
          type="button"
          onClick={() => setPanel(panel === 'downloads' ? null : 'downloads')}
          className="relative flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-100"
          title="Downloads (Ctrl+J)"
        >
          <Download className="h-4 w-4" />
          {activeDownloads > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2DD4BF] px-1 text-[9px] font-bold text-[#04211f]">
              {activeDownloads}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setPanel(panel === 'rewards' ? null : 'rewards')}
          className="hidden h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-100 sm:flex"
          title="Vela Rewards"
        >
          <Gift className="h-4 w-4 text-amber-400" />
          <span className="font-mono text-[10px]">{rewards.bat.toFixed(2)}</span>
        </button>

        <button
          type="button"
          onClick={() => setPanel(panel === 'vpn' ? null : 'vpn')}
          className={`flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] transition ${
            vpn.status === 'connected'
              ? 'bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/15'
              : 'text-slate-400 hover:bg-white/[0.07] hover:text-slate-100'
          }`}
          title="VPN and proxy"
        >
          <Zap className="h-4 w-4" />
          <span className="hidden lg:inline">{vpn.status === 'connected' ? 'Tunnel' : 'VPN'}</span>
        </button>

        <button
          type="button"
          onClick={() => setPanel(panel === 'menu' ? null : 'menu')}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-100"
          aria-label="Menu"
          title="Menu"
        >
          <MenuIcon className="h-4 w-4" />
        </button>
      </div>

      {/* Page area ---------------------------------------------------------- */}
      <div className="relative min-h-0 flex-1">
        {activeTab && !isStartPage ? (
          <WebViewPane
            key={activeTab.id}
            tab={activeTab}
            webviewRef={webviewRef}
            onNavigate={handleNavigate}
            onTitle={handleTitle}
            onFavicon={handleFavicon}
            onLoading={handleLoading}
            onNavState={handleNavState}
            onFail={handleFail}
            onShieldStats={handleShieldStats}
            onRetry={handleRetry}
          />
        ) : (
          <StartPage
            engine={settings.searchEngine}
            showNews={settings.showNews}
            totalBlocked={totalBlocked}
            downloadsCount={downloads.length}
            bookmarks={bookmarks}
            history={history}
            vpn={vpn}
            rewards={rewards}
            appInfo={appInfo}
            onSearch={(query) => go(query)}
            onOpen={(url) => go(url)}
            onOpenPanel={(next) => setPanel(next)}
            onEngineChange={controller.setSearchEngine}
          />
        )}

        {panel === 'shields' && (
          <ShieldsPanel
            host={activeHost}
            blocked={activeTab?.blocked ?? 0}
            blockedHosts={activeTab?.blockedHosts ?? []}
            enabled={settings.shieldsEnabled}
            httpsUpgrade={settings.httpsUpgrade}
            youtubeAds={settings.youtubeAds}
            siteDisabled={siteDisabled}
            onToggleEnabled={() => applySettings({ shieldsEnabled: !settings.shieldsEnabled })}
            onToggleHttps={() => applySettings({ httpsUpgrade: !settings.httpsUpgrade })}
            onToggleYoutubeAds={() => applySettings({ youtubeAds: !settings.youtubeAds })}
            onToggleSite={() => {
              if (activeHost) controller.toggleShieldForHost(activeHost);
            }}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === 'menu' && (
          <MenuPanel
            onAction={handleMenuAction}
            onClose={() => setPanel(null)}
            privateTab={Boolean(activeTab?.private)}
            mediaAvailable={Boolean(mediaAvailability?.ytDlp)}
          />
        )}

        {panel === 'downloads' && (
          <DownloadsPanel
            downloads={downloads}
            mediaJobs={mediaJobs}
            downloadDir={appInfo?.downloadDir ?? ''}
            onAction={(id, action) => {
              void bridge.downloads.action(id, action);
            }}
            onCancelMedia={(id) => {
              void bridge.media.cancel(id);
            }}
            onOpenPath={(path) => {
              void bridge.openPath(path);
            }}
            onClear={() => {
              void bridge.downloads.clear();
              setMediaJobs([]);
            }}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === 'rewards' && (
          <RewardsPanel
            rewards={rewards}
            onClaim={() => {
              const amount = controller.claimReward();
              notify(`Sample ad watched · +${amount.toFixed(2)} BAT`);
            }}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === 'history' && (
          <HistoryPanel
            history={history}
            onOpen={(url) => go(url)}
            onClear={() => {
              controller.clearHistory();
              notify('History cleared');
            }}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === 'bookmarks' && (
          <BookmarksPanel
            bookmarks={bookmarks}
            onOpen={(url) => go(url)}
            onRemove={(id) => controller.removeBookmark(id)}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === 'media' && (
          <MediaPanel
            initialUrl={mediaInitialUrl}
            availability={mediaAvailability}
            jobs={mediaJobs}
            onJobStarted={(job) => {
              setMediaJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
              setPanel('media');
            }}
            onAvailabilityChanged={(next) => {
              setMediaAvailability(next);
              void bridge.info().then(setAppInfo).catch(() => {});
            }}
            onOpenDownloads={() => setPanel('downloads')}
            onToast={(message) => notify(message)}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === 'vpn' && (
          <VpnPanel
            vpn={vpn}
            onConnect={() => void controller.connectVpn()}
            onDisconnect={() => {
              void controller.disconnectVpn();
              notify('Tunnel disconnected');
            }}
            onRegion={controller.setVpnRegion}
            onOptions={controller.setVpnOptions}
            onApplyProxy={controller.applyProxy}
            onToast={(message) => notify(message)}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === 'settings' && (
          <SettingsModal
            settings={settings}
            appInfo={appInfo}
            downloadDir={appInfo?.downloadDir ?? ''}
            shieldsEnabled={settings.shieldsEnabled}
            onUpdate={applySettings}
            onSearchEngine={controller.setSearchEngine}
            onClearData={() => {
              controller.clearBrowsingData();
              notify('Browsing data cleared');
            }}
            onOpenPath={(path) => {
              void bridge.openPath(path);
            }}
            onOpenExternal={(url) => {
              void bridge.openExternal(url);
            }}
            onOpenMedia={openMediaPanel}
            onClose={() => setPanel(null)}
          />
        )}

        {toast && (
          <div className="pointer-events-none fixed bottom-9 right-5 z-[60] max-w-sm">
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12px] shadow-2xl backdrop-blur ${
                toast.tone === 'warn'
                  ? 'border-amber-400/30 bg-amber-950/90 text-amber-100'
                  : 'border-white/10 bg-[#171b22]/95 text-slate-200'
              }`}
            >
              {toast.tone === 'warn' ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 text-amber-400" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-emerald-400" />
              )}
              <span className="leading-snug">{toast.message}</span>
            </div>
          </div>
        )}
      </div>

      {/* Status bar --------------------------------------------------------- */}
      <div className="flex h-6 shrink-0 items-center gap-4 border-t border-white/[0.06] bg-[#0b0d11] px-3 text-[10px] text-slate-600">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="h-3 w-3 text-[#2DD4BF]" />
          {settings.shieldsEnabled ? `${(activeTab?.blocked ?? 0).toLocaleString()} blocked here` : 'Shields off'}
          <span className="text-slate-700">·</span>
          <span>{totalBlocked.toLocaleString()} total</span>
        </span>
        {activeHost && <span className="truncate">{activeHost}</span>}
        <span className="ml-auto flex items-center gap-3">
          {vpn.proxyEnabled && <span className="text-emerald-500">proxy on</span>}
          <span className={mediaAvailability?.ytDlp ? 'text-emerald-500' : 'text-slate-600'}>
            yt-dlp {mediaAvailability?.ytDlp ? 'ready' : 'missing'}
          </span>
          <span className="flex items-center gap-1">
            <Zap className={`h-2.5 w-2.5 ${vpn.status === 'connected' ? 'text-emerald-400' : 'text-slate-700'}`} />
            {vpn.status === 'connected' ? 'tunnel' : 'direct'}
          </span>
          <span>v{appInfo?.version ?? '0.1.0'}</span>
        </span>
      </div>
    </div>
  );
}

import { useEffect, useRef, type RefObject } from 'react';
import { bridge } from './bridge';
import type { Tab } from './types';

const WebView = 'webview' as unknown as React.ElementType;

interface WebViewPaneProps {
  tab: Tab;
  webviewRef: RefObject<HTMLWebViewElementLike | null>;
  onNavigate: (url: string) => void;
  onTitle: (title: string) => void;
  onFavicon: (url: string) => void;
  onLoading: (loading: boolean) => void;
  onNavState: (state: { canGoBack: boolean; canGoForward: boolean }) => void;
  onFail: (message: string) => void;
  onShieldStats: (blocked: number, hosts: string[]) => void;
  onRetry: () => void;
}

export type HTMLWebViewElementLike = HTMLElement & {
  src: string;
  getURL: () => string;
  getTitle: () => string;
  getWebContentsId: () => number;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  stop: () => void;
  loadURL: (url: string) => Promise<void>;
  focus: () => void;
};

/**
 * One Chromium guest per tab. The element is uncontrolled after mount: in-tab
 * navigation stays inside Chromium, and parent state follows its events.
 */
export function WebViewPane({
  tab,
  webviewRef,
  onNavigate,
  onTitle,
  onFavicon,
  onLoading,
  onNavState,
  onFail,
  onShieldStats,
  onRetry,
}: WebViewPaneProps) {
  const initialUrl = useRef(tab.url);

  useEffect(() => {
    const view = webviewRef.current;
    if (!view) return;

    let alive = true;

    const syncNav = () => {
      try {
        onNavState({ canGoBack: view.canGoBack(), canGoForward: view.canGoForward() });
      } catch {
        /* guest not attached yet */
      }
    };

    const refreshStats = async (delay = 500) => {
      window.setTimeout(async () => {
        if (!alive) return;
        try {
          const id = view.getWebContentsId();
          if (typeof id !== 'number' || id < 0) return;
          const stats = await bridge.shields.stats(id);
          if (alive) onShieldStats(stats.blocked, stats.hosts);
        } catch {
          /* guest may be torn down mid-flight */
        }
      }, delay);
    };

    const handleStart = () => onLoading(true);
    const handleStop = () => {
      onLoading(false);
      syncNav();
      const current = view.getURL();
      if (current) onNavigate(current);
      refreshStats(600);
    };
    const handleNavigate = (event: ElectronDidNavigateEventLike) => {
      onNavigate(event.url);
      syncNav();
      refreshStats(700);
    };
    const handleInPage = (event: ElectronDidNavigateEventLike) => {
      onNavigate(event.url);
      syncNav();
    };
    const handleTitle = (event: ElectronPageTitleEventLike) => {
      if (event.title) onTitle(event.title);
    };
    const handleFavicon = (event: ElectronFaviconEventLike) => {
      const icon = event.favicons?.[0];
      if (icon) onFavicon(icon);
    };
    const handleFail = (event: ElectronDidFailLoadEventLike) => {
      if (event.errorCode === -3) return; // aborted navigation
      if (!event.isMainFrame) return;
      onFail(event.errorDescription || `Could not load ${event.validatedURL}`);
    };
    const listener = (name: string, handler: (event: never) => void) => {
      view.addEventListener(name, handler as EventListener);
    };

    listener('did-start-loading', handleStart as never);
    listener('did-stop-loading', handleStop as never);
    listener('did-navigate', handleNavigate as never);
    listener('did-navigate-in-page', handleInPage as never);
    listener('page-title-updated', handleTitle as never);
    listener('page-favicon-updated', handleFavicon as never);
    listener('did-fail-load', handleFail as never);

    // Give the guest a moment to finish attaching before reading its state.
    const readyTimer = window.setTimeout(() => {
      if (!alive) return;
      try {
        const current = view.getURL();
        if (current) onNavigate(current);
        onTitle(view.getTitle());
        syncNav();
        refreshStats(300);
      } catch {
        /* ignore */
      }
    }, 350);

    return () => {
      alive = false;
      window.clearTimeout(readyTimer);
      view.removeEventListener('did-start-loading', handleStart as EventListener);
      view.removeEventListener('did-stop-loading', handleStop as EventListener);
      view.removeEventListener('did-navigate', handleNavigate as EventListener);
      view.removeEventListener('did-navigate-in-page', handleInPage as EventListener);
      view.removeEventListener('page-title-updated', handleTitle as EventListener);
      view.removeEventListener('page-favicon-updated', handleFavicon as EventListener);
      view.removeEventListener('did-fail-load', handleFail as EventListener);
    };
  }, [webviewRef, onNavigate, onTitle, onFavicon, onLoading, onNavState, onFail, onShieldStats]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-white">
      <WebView
        ref={webviewRef as never}
        src={initialUrl.current}
        partition={tab.private ? 'vela-private' : undefined}
        allowpopups="true"
        webpreferences="contextIsolation=yes, nodeIntegration=no, sandbox=yes"
        style={{ width: '100%', height: '100%', display: 'flex' }}
      />
      {tab.loading && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-transparent">
          <div className="h-full w-1/3 animate-[vela-progress_1.1s_ease-in-out_infinite] bg-[#2DD4BF]" />
        </div>
      )}
      {tab.errorText && !tab.loading && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0f1115]/95 p-8 text-center">
          <div className="max-w-md">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-2xl">
              ⚠
            </div>
            <h2 className="text-lg font-semibold text-slate-100">This page didn’t load</h2>
            <p className="mt-2 break-words text-sm leading-relaxed text-slate-400">{tab.errorText}</p>
            <p className="mt-2 text-xs text-slate-500">{tab.url}</p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="rounded-lg bg-[#2DD4BF] px-4 py-2 text-sm font-semibold text-[#04211f] hover:bg-[#5EEAD4]"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => bridge.openExternal(tab.url)}
                className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-300 hover:bg-white/5"
              >
                Open in default browser
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface ElectronDidNavigateEventLike extends Event {
  url: string;
}

interface ElectronPageTitleEventLike extends Event {
  title: string;
}

interface ElectronFaviconEventLike extends Event {
  favicons: string[];
}

interface ElectronDidFailLoadEventLike extends Event {
  errorCode: number;
  errorDescription: string;
  validatedURL: string;
  isMainFrame: boolean;
}

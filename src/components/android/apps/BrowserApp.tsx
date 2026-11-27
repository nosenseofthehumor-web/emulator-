import React, { useState } from 'react';
import { Globe, RotateCw } from 'lucide-react';

interface BrowserAppProps {
  dark: boolean;
}

const PRESETS = [
  { label: 'Example.org', url: 'https://example.org' },
  { label: 'Wikipedia Mobile', url: 'https://en.m.wikipedia.org' },
  { label: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
];

export const BrowserApp: React.FC<BrowserAppProps> = ({ dark }) => {
  const [urlInput, setUrlInput] = useState('https://example.org');
  const [activeUrl, setActiveUrl] = useState('https://example.org');
  const [reloadKey, setReloadKey] = useState(0);

  const navigate = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    setUrlInput(normalized);
    setActiveUrl(normalized);
    setReloadKey((k) => k + 1);
  };

  return (
    <div className={`h-full flex flex-col ${dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          navigate(urlInput);
        }}
        className={`px-2.5 py-2 border-b flex items-center gap-1.5 ${dark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}
      >
        <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          className={`flex-1 px-2 py-1 rounded-md text-xs font-mono outline-none border ${
            dark
              ? 'bg-slate-950 border-slate-800 text-slate-100 focus:border-emerald-500'
              : 'bg-white border-slate-200 text-slate-900 focus:border-emerald-600'
          }`}
        />
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          aria-label="Reload page"
          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
      </form>

      <div className={`px-2.5 py-1.5 border-b flex items-center gap-1.5 overflow-x-auto thin-scrollbar ${dark ? 'border-slate-800' : 'border-slate-100'}`}>
        {PRESETS.map((p) => (
          <button
            key={p.url}
            type="button"
            onClick={() => navigate(p.url)}
            className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 ${
              activeUrl === p.url
                ? 'bg-emerald-600 text-white'
                : dark
                  ? 'bg-slate-800 text-slate-300'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex-1 relative bg-white">
        <iframe
          key={`${activeUrl}-${reloadKey}`}
          src={activeUrl}
          title="Android WebView"
          sandbox="allow-scripts allow-forms allow-same-origin"
          className="w-full h-full border-0"
        />
      </div>
      <div className={`px-3 py-1.5 text-[10px] border-t flex items-center justify-between gap-2 ${dark ? 'border-slate-800 bg-slate-900 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
        <span className="truncate">Sites with X-Frame-Options (e.g. Google) block iframe embedding.</span>
        <a
          href={activeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap shrink-0 hover:underline"
        >
          Open Tab
        </a>
      </div>
    </div>
  );
};

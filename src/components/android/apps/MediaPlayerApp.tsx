import React, { useEffect, useMemo, useState } from 'react';
import { Film, Music, Play } from 'lucide-react';
import type { VirtualFileMeta } from '../../../types/emulator';
import { formatBytes, getVirtualFileBlob } from '../../../utils/virtualFs';

interface MediaPlayerAppProps {
  files: VirtualFileMeta[];
  dark: boolean;
  initialFileId?: string | null;
}

export const MediaPlayerApp: React.FC<MediaPlayerAppProps> = ({
  files,
  dark,
  initialFileId,
}) => {
  const mediaFiles = useMemo(
    () => files.filter((f) => f.category === 'audio' || f.category === 'video'),
    [files]
  );
  const [activeId, setActiveId] = useState<string | null>(initialFileId ?? null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);

  const activeFile = useMemo(
    () => mediaFiles.find((m) => m.id === activeId) || null,
    [mediaFiles, activeId]
  );

  useEffect(() => {
    if (initialFileId) setActiveId(initialFileId);
  }, [initialFileId]);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    if (!activeId) {
      setMediaUrl(null);
      return;
    }
    getVirtualFileBlob(activeId).then((rec) => {
      if (cancelled || !rec) return;
      url = URL.createObjectURL(rec.blob);
      setMediaUrl(url);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [activeId]);

  return (
    <div className={`h-full flex flex-col ${dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'}`}>
      <div className={`px-3.5 py-2.5 border-b ${dark ? 'border-slate-800' : 'border-slate-200'}`}>
        <h2 className="text-sm font-semibold">Media Player</h2>
        <p className="text-[11px] text-slate-500 tabular-nums">
          {mediaFiles.length} tracks &amp; clips in /sdcard
        </p>
      </div>

      {activeFile && mediaUrl && (
        <div className={`p-3 border-b ${dark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}>
          <div className="text-xs font-medium truncate mb-2">{activeFile.name}</div>
          {activeFile.category === 'video' ? (
            <video src={mediaUrl} controls className="w-full rounded-lg bg-black max-h-48" />
          ) : (
            <audio src={mediaUrl} controls className="w-full h-9" />
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto thin-scrollbar p-3 space-y-1.5">
        {mediaFiles.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4">
            <Music className="w-8 h-8 text-slate-400 mb-2" />
            <p className="text-xs font-medium">No audio or video files</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Drop MP3, WAV, MP4, or WebM files onto the emulator to stream locally.
            </p>
          </div>
        ) : (
          mediaFiles.map((item) => {
            const isPlaying = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveId(item.id)}
                className={`w-full p-2.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                  isPlaying
                    ? 'border-emerald-600 bg-emerald-600/10'
                    : dark
                      ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded bg-amber-600/15 text-amber-600 flex items-center justify-center shrink-0">
                    {item.category === 'video' ? <Film className="w-4 h-4" /> : <Music className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{item.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{formatBytes(item.size)}</div>
                  </div>
                </div>
                <Play className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

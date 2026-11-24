import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, Image as ImageIcon, RotateCw } from 'lucide-react';
import type { VirtualFileMeta } from '../../../types/emulator';
import { formatBytes, getVirtualFileBlob } from '../../../utils/virtualFs';

interface GalleryAppProps {
  files: VirtualFileMeta[];
  dark: boolean;
  initialFileId?: string | null;
  onDownloadToPc: (file: VirtualFileMeta) => void;
}

export const GalleryApp: React.FC<GalleryAppProps> = ({
  files,
  dark,
  initialFileId,
  onDownloadToPc,
}) => {
  const images = useMemo(() => files.filter((f) => f.category === 'image'), [files]);
  const [activeId, setActiveId] = useState<string | null>(initialFileId ?? null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);

  const activeFile = useMemo(() => images.find((i) => i.id === activeId) || null, [images, activeId]);

  useEffect(() => {
    if (initialFileId) setActiveId(initialFileId);
  }, [initialFileId]);

  // Memory-safe on-demand Blob URL loading with strict revocation
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    if (!activeId) {
      setPreviewUrl(null);
      return;
    }

    getVirtualFileBlob(activeId).then((rec) => {
      if (cancelled || !rec) return;
      objectUrl = URL.createObjectURL(rec.blob);
      setPreviewUrl(objectUrl);
      setRotation(0);
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeId]);

  if (activeFile && previewUrl) {
    return (
      <div className="h-full flex flex-col bg-slate-950 text-slate-100">
        <div className="px-3 py-2.5 flex items-center justify-between border-b border-slate-800">
          <button
            type="button"
            onClick={() => setActiveId(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            All Photos
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800"
              aria-label="Rotate image"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onDownloadToPc(activeFile)}
              className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800"
              aria-label="Download image to PC"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
          <img
            src={previewUrl}
            alt={activeFile.name}
            referrerPolicy="no-referrer"
            style={{ transform: `rotate(${rotation}deg)` }}
            className="max-w-full max-h-full object-contain transition-transform duration-150 rounded"
          />
        </div>
        <div className="px-3.5 py-2 border-t border-slate-800 text-[11px] text-slate-400 flex justify-between font-mono">
          <span className="truncate max-w-[190px]">{activeFile.name}</span>
          <span>{formatBytes(activeFile.size)}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`h-full flex flex-col ${dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'}`}>
      <div className={`px-3.5 py-2.5 border-b ${dark ? 'border-slate-800' : 'border-slate-200'}`}>
        <h2 className="text-sm font-semibold">Gallery</h2>
        <p className="text-[11px] text-slate-500 tabular-nums">
          {images.length} images in /sdcard/Pictures
        </p>
      </div>
      <div className="flex-1 overflow-y-auto thin-scrollbar p-3">
        {images.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4">
            <ImageIcon className="w-8 h-8 text-slate-400 mb-2" />
            <p className="text-xs font-medium">No photos yet</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Drop PNG, JPG, or WebP files onto the phone to view them here.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {images.map((img) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setActiveId(img.id)}
                className={`w-full p-2.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                  dark
                    ? 'bg-slate-900 border-slate-800 hover:border-emerald-600'
                    : 'bg-slate-50 border-slate-200 hover:border-emerald-600'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded bg-teal-600/15 text-teal-600 flex items-center justify-center shrink-0">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{img.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{formatBytes(img.size)}</div>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-emerald-600 shrink-0">View</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  FolderInput,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { BuiltInAppId, VirtualFileMeta } from '../../types/emulator';
import { formatBytes } from '../../utils/virtualFs';

interface TransferWorkbenchProps {
  files: VirtualFileMeta[];
  onFilesDropped: (fileList: FileList) => void;
  onRequestUpload: () => void;
  onOpenFileInPhone: (file: VirtualFileMeta, targetApp: BuiltInAppId) => void;
  onInstallApkFromVfs: (file: VirtualFileMeta) => void;
  onDownloadToPc: (file: VirtualFileMeta) => void;
  onDeleteFile: (file: VirtualFileMeta) => void;
  expanded?: boolean;
}

const FOLDER_FILTERS = [
  'All',
  '/sdcard/Apps',
  '/sdcard/Pictures',
  '/sdcard/Music',
  '/sdcard/Movies',
  '/sdcard/Documents',
  '/sdcard/Download',
];

export const TransferWorkbench: React.FC<TransferWorkbenchProps> = ({
  files,
  onFilesDropped,
  onRequestUpload,
  onOpenFileInPhone,
  onInstallApkFromVfs,
  onDownloadToPc,
  onDeleteFile,
  expanded = false,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [folderFilter, setFolderFilter] = useState('All');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    return files.filter((f) => {
      const folderOk = folderFilter === 'All' || f.folder === folderFilter;
      const qOk = !query.trim() || f.name.toLowerCase().includes(query.toLowerCase());
      return folderOk && qOk;
    });
  }, [files, folderFilter, query]);

  const totalBytes = useMemo(() => files.reduce((acc, f) => acc + f.size, 0), [files]);

  const renderCategoryIcon = (cat: VirtualFileMeta['category']) => {
    switch (cat) {
      case 'apk':
        return <FileArchive className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      case 'image':
        return <FileImage className="w-4 h-4 text-teal-600 dark:text-teal-400" />;
      case 'audio':
        return <FileAudio className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
      case 'video':
        return <FileVideo className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'document':
        return <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
      default:
        return <FileCode2 className="w-4 h-4 text-slate-500" />;
    }
  };

  const handleOpenInPhone = (file: VirtualFileMeta) => {
    if (file.category === 'apk') onInstallApkFromVfs(file);
    else if (file.category === 'image') onOpenFileInPhone(file, 'gallery');
    else if (file.category === 'audio' || file.category === 'video') onOpenFileInPhone(file, 'media');
    else if (file.category === 'document') onOpenFileInPhone(file, 'notes');
    else onOpenFileInPhone(file, 'files');
  };

  return (
    <div className="space-y-4">
      {/* Drag-and-drop dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragActive(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            onFilesDropped(e.dataTransfer.files);
          }
        }}
        className={`rounded-xl border-2 border-dashed p-5 transition-colors text-center ${
          dragActive
            ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
            : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50'
        }`}
      >
        <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center mx-auto mb-3">
          <UploadCloud className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        </div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Drag &amp; Drop Files from PC
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
          Drop <span className="font-mono">.apk</span> packages to install, or drop photos, audio,
          video, and documents to store in <span className="font-mono">/sdcard</span>.
        </p>
        <div className="mt-3.5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={onRequestUpload}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderInput className="w-3.5 h-3.5" />
            Choose Files
          </button>
        </div>
      </div>

      {/* Directory Header & Filters */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Virtual Storage Bridge
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {files.length} files · {formatBytes(totalBytes)} paged in IndexedDB
            </p>
          </div>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files..."
            className="w-40 sm:w-48 px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto thin-scrollbar pb-1">
          {FOLDER_FILTERS.map((dir) => {
            const label = dir === 'All' ? 'All Folders' : dir.replace('/sdcard/', '');
            const active = folderFilter === dir;
            return (
              <button
                key={dir}
                type="button"
                onClick={() => setFolderFilter(dir)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* File Table */}
      <div
        className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${
          expanded ? 'max-h-[460px]' : 'max-h-[320px]'
        } overflow-y-auto thin-scrollbar`}
      >
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No files match this filter. Drag files onto the dropzone above to transfer them.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((file) => (
              <div
                key={file.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    {renderCategoryIcon(file.category)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {file.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {file.folder} · {formatBytes(file.size)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenInPhone(file)}
                    title={file.category === 'apk' ? 'Install APK' : 'Open inside emulator'}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {file.category === 'apk' ? 'Install' : 'Open'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownloadToPc(file)}
                    title="Export to PC"
                    aria-label={`Download ${file.name} to PC`}
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteFile(file)}
                    title="Delete file"
                    aria-label={`Delete ${file.name}`}
                    className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Download,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BuiltInAppId, VirtualFileMeta } from '../../../types/emulator';
import { formatBytes } from '../../../utils/virtualFs';

interface FilesAppProps {
  files: VirtualFileMeta[];
  dark: boolean;
  onOpenFileInApp: (file: VirtualFileMeta, targetApp: BuiltInAppId) => void;
  onInstallApkFromVfs: (file: VirtualFileMeta) => void;
  onDownloadToPc: (file: VirtualFileMeta) => void;
  onDeleteFile: (file: VirtualFileMeta) => void;
  onRequestUpload: () => void;
}

const FOLDERS = [
  'All Files',
  '/sdcard/Download',
  '/sdcard/Pictures',
  '/sdcard/Music',
  '/sdcard/Movies',
  '/sdcard/Documents',
  '/sdcard/Apps',
];

export const FilesApp: React.FC<FilesAppProps> = ({
  files,
  dark,
  onOpenFileInApp,
  onInstallApkFromVfs,
  onDownloadToPc,
  onDeleteFile,
  onRequestUpload,
}) => {
  const [selectedFolder, setSelectedFolder] = useState<string>('All Files');
  const [query, setQuery] = useState('');

  const filteredFiles = useMemo(() => {
    return files.filter((f) => {
      const folderOk = selectedFolder === 'All Files' || f.folder === selectedFolder;
      const qOk = !query.trim() || f.name.toLowerCase().includes(query.toLowerCase());
      return folderOk && qOk;
    });
  }, [files, selectedFolder, query]);

  const totalBytes = useMemo(() => files.reduce((acc, f) => acc + f.size, 0), [files]);

  const handleOpen = (file: VirtualFileMeta) => {
    if (file.category === 'apk') {
      onInstallApkFromVfs(file);
    } else if (file.category === 'image') {
      onOpenFileInApp(file, 'gallery');
    } else if (file.category === 'audio' || file.category === 'video') {
      onOpenFileInApp(file, 'media');
    } else if (file.category === 'document') {
      onOpenFileInApp(file, 'notes');
    } else {
      onDownloadToPc(file);
    }
  };

  const renderIcon = (cat: VirtualFileMeta['category']) => {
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

  return (
    <div className={`h-full flex flex-col ${dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'}`}>
      <div className={`px-3.5 py-2.5 border-b ${dark ? 'border-slate-800' : 'border-slate-200'}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Files</h2>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {files.length} items · {formatBytes(totalBytes)} on /sdcard
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestUpload}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Import
          </button>
        </div>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter /sdcard files..."
          className={`mt-2 w-full px-2.5 py-1.5 rounded-lg text-xs border outline-none ${
            dark
              ? 'bg-slate-900 border-slate-800 text-slate-100 placeholder:text-slate-500 focus:border-emerald-500'
              : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600'
          }`}
        />
      </div>

      <div className={`flex items-center gap-1 px-3 py-2 overflow-x-auto thin-scrollbar border-b ${dark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-100 bg-slate-50'}`}>
        {FOLDERS.map((folder) => {
          const short = folder === 'All Files' ? 'All' : folder.replace('/sdcard/', '');
          const active = selectedFolder === folder;
          return (
            <button
              key={folder}
              type="button"
              onClick={() => setSelectedFolder(folder)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-emerald-600 text-white'
                  : dark
                    ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
            >
              {short}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto thin-scrollbar divide-y divide-slate-100 dark:divide-slate-800/80">
        {filteredFiles.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center">
            <Folder className="w-8 h-8 text-slate-400 mb-2" />
            <p className="text-xs font-medium">No files in this directory</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Drag and drop files from your PC onto this screen to transfer them.
            </p>
          </div>
        ) : (
          filteredFiles.map((file) => (
            <div
              key={file.id}
              className={`px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                dark ? 'hover:bg-slate-900' : 'hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => handleOpen(file)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${dark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                  {renderIcon(file.category)}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{file.name}</div>
                  <div className="text-[11px] text-slate-500 font-mono truncate">
                    {file.folder} · {formatBytes(file.size)}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onDownloadToPc(file)}
                  title="Transfer back to PC"
                  aria-label={`Download ${file.name} to PC`}
                  className={`p-1.5 rounded-md transition-colors ${dark ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-200' : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'}`}
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteFile(file)}
                  title="Delete from /sdcard"
                  aria-label={`Delete ${file.name}`}
                  className={`p-1.5 rounded-md transition-colors ${dark ? 'text-slate-400 hover:bg-red-950/60 hover:text-red-400' : 'text-slate-500 hover:bg-red-50 hover:text-red-600'}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, FilePlus2, FileText, Save } from 'lucide-react';
import type { VirtualFileMeta } from '../../../types/emulator';
import { formatBytes, getVirtualFileBlob } from '../../../utils/virtualFs';

interface NotesAppProps {
  files: VirtualFileMeta[];
  dark: boolean;
  initialFileId?: string | null;
  onSaveTextFile: (id: string | null, name: string, content: string) => Promise<void>;
}

export const NotesApp: React.FC<NotesAppProps> = ({
  files,
  dark,
  initialFileId,
  onSaveTextFile,
}) => {
  const docFiles = useMemo(
    () =>
      files.filter(
        (f) =>
          f.category === 'document' &&
          !f.name.toLowerCase().endsWith('.pdf')
      ),
    [files]
  );

  const [editingId, setEditingId] = useState<string | null>(initialFileId ?? null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [fileName, setFileName] = useState('note.txt');
  const [content, setContent] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (initialFileId) {
      setCreatingNew(false);
      setEditingId(initialFileId);
    }
  }, [initialFileId]);

  useEffect(() => {
    if (!editingId) return;
    let cancelled = false;
    getVirtualFileBlob(editingId).then(async (rec) => {
      if (cancelled || !rec) return;
      setFileName(rec.name);
      const txt = await rec.blob.text();
      if (!cancelled) setContent(txt.slice(0, 120000));
    });
    return () => {
      cancelled = true;
    };
  }, [editingId]);

  const handleSave = async () => {
    const cleanName = fileName.trim() || `note_${Date.now()}.txt`;
    await onSaveTextFile(creatingNew ? null : editingId, cleanName, content);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1500);
    if (creatingNew) {
      setCreatingNew(false);
      setEditingId(null);
    }
  };

  if (editingId || creatingNew) {
    return (
      <div className={`h-full flex flex-col ${dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'}`}>
        <div className={`px-3 py-2 border-b flex items-center justify-between gap-2 ${dark ? 'border-slate-800' : 'border-slate-200'}`}>
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setCreatingNew(false);
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-emerald-600"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
          >
            <Save className="w-3.5 h-3.5" />
            {savedNotice ? 'Saved' : 'Save'}
          </button>
        </div>
        <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
          <input
            type="text"
            value={fileName}
            onChange={(e) => setFileName(e.target.value)}
            disabled={!creatingNew}
            className={`w-full text-xs font-mono bg-transparent outline-none ${dark ? 'text-slate-200' : 'text-slate-800'}`}
          />
        </div>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Write note or edit transferred document..."
          className={`flex-1 p-3 text-xs font-mono leading-relaxed resize-none outline-none bg-transparent ${
            dark ? 'text-slate-200' : 'text-slate-800'
          }`}
        />
      </div>
    );
  }

  return (
    <div className={`h-full flex flex-col ${dark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'}`}>
      <div className={`px-3.5 py-2.5 border-b flex items-center justify-between ${dark ? 'border-slate-800' : 'border-slate-200'}`}>
        <div>
          <h2 className="text-sm font-semibold">Notes</h2>
          <p className="text-[11px] text-slate-500 tabular-nums">{docFiles.length} text files</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreatingNew(true);
            setEditingId(null);
            setFileName(`note_${new Date().toISOString().slice(11, 16).replace(':', '')}.txt`);
            setContent('');
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          New
        </button>
      </div>
      <div className="flex-1 overflow-y-auto thin-scrollbar p-3 space-y-1.5">
        {docFiles.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4">
            <FileText className="w-8 h-8 text-slate-400 mb-2" />
            <p className="text-xs font-medium">No notes or documents</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Drop TXT, MD, JSON, or CSV files from PC or create a new note.
            </p>
          </div>
        ) : (
          docFiles.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => {
                setCreatingNew(false);
                setEditingId(doc.id);
              }}
              className={`w-full p-2.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                dark
                  ? 'bg-slate-900 border-slate-800 hover:border-emerald-600'
                  : 'bg-slate-50 border-slate-200 hover:border-emerald-600'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">{doc.name}</div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {doc.folder} · {formatBytes(doc.size)}
                </div>
              </div>
              <span className="text-[11px] text-emerald-600 font-medium shrink-0">Edit</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

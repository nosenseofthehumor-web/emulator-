import React, { useRef, useState } from 'react';
import type { InstalledApp, MemorySettings, VirtualFileMeta } from '../../../types/emulator';
import { formatBytes, getVirtualFileBlob } from '../../../utils/virtualFs';

interface TerminalAppProps {
  files: VirtualFileMeta[];
  apps: InstalledApp[];
  memorySettings: MemorySettings;
  deviceName: string;
  androidVersion: string;
}

export const TerminalApp: React.FC<TerminalAppProps> = ({
  files,
  apps,
  memorySettings,
  deviceName,
  androidVersion,
}) => {
  const [cwd, setCwd] = useState('/sdcard');
  const [input, setInput] = useState('');
  const [lines, setLines] = useState<string[]>([
    `DroidPocket Shell (${androidVersion})`,
    'Type "help" for available commands.',
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);

  const pushLines = (out: string[]) => {
    setLines((prev) => [...prev.slice(-120), ...out]);
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 20);
  };

  const runCommand = async (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    const [bin, ...args] = cmd.split(/\s+/);
    const promptLine = `shell@droidpocket:${cwd}$ ${cmd}`;

    switch (bin) {
      case 'clear':
        setLines([]);
        return;
      case 'help':
        pushLines([
          promptLine,
          'Commands: ls, cd <dir>, cat <file>, pm list packages, dumpsys meminfo, df -h, uname -a, clear',
        ]);
        return;
      case 'pwd':
        pushLines([promptLine, cwd]);
        return;
      case 'uname':
        pushLines([promptLine, `Linux localhost 6.1.75-android14-lite #1 SMP PREEMPT (${deviceName})`]);
        return;
      case 'cd': {
        const target = args[0] || '/sdcard';
        if (target === '..' || target === '/sdcard' || target === '~') {
          setCwd('/sdcard');
          pushLines([promptLine]);
        } else {
          const normalized = target.startsWith('/') ? target : `${cwd}/${target}`;
          setCwd(normalized.replace(/\/+$/, ''));
          pushLines([promptLine]);
        }
        return;
      }
      case 'ls': {
        if (cwd === '/sdcard') {
          const dirs = ['Apps', 'Documents', 'Download', 'Movies', 'Music', 'Pictures'];
          const inRoot = files.filter((f) => f.folder === '/sdcard').map((f) => f.name);
          pushLines([promptLine, ...dirs.map((d) => `${d}/`), ...inRoot]);
        } else {
          const matched = files.filter((f) => f.folder === cwd);
          pushLines([
            promptLine,
            ...(matched.length > 0
              ? matched.map((f) => `${formatBytes(f.size).padEnd(9)} ${f.name}`)
              : ['(empty directory)']),
          ]);
        }
        return;
      }
      case 'cat': {
        const target = args[0];
        if (!target) {
          pushLines([promptLine, 'cat: missing filename']);
          return;
        }
        const match = files.find(
          (f) =>
            f.name === target &&
            (cwd === '/sdcard' || f.folder === cwd)
        );
        if (!match) {
          pushLines([promptLine, `cat: ${target}: No such file`]);
          return;
        }
        const rec = await getVirtualFileBlob(match.id);
        if (!rec) return;
        const txt = await rec.blob.text();
        pushLines([promptLine, ...txt.slice(0, 1600).split('\n')]);
        return;
      }
      case 'pm': {
        if (args[0] === 'list' && args[1] === 'packages') {
          pushLines([promptLine, ...apps.map((a) => `package:${a.packageName} (${a.state})`)]);
        } else {
          pushLines([promptLine, 'usage: pm list packages']);
        }
        return;
      }
      case 'dumpsys': {
        const activeRam = apps
          .filter((a) => a.state === 'active')
          .reduce((acc, a) => acc + a.estimatedRamMb, 0);
        const hibernatedCount = apps.filter((a) => a.state === 'hibernated').length;
        pushLines([
          promptLine,
          `RAM Ceiling: ${memorySettings.ramLimitMb} MB`,
          `Active App Heap: ${activeRam} MB (Base OS: 64 MB)`,
          `Hibernated Snapshots: ${hibernatedCount} (0 MB DOM footprint)`,
          `Auto-Hibernate: ${memorySettings.autoHibernate ? 'ENABLED' : 'DISABLED'}`,
        ]);
        return;
      }
      case 'df': {
        const used = files.reduce((acc, f) => acc + f.size, 0);
        pushLines([
          promptLine,
          'Filesystem       Used       Mount',
          `/dev/indexeddb   ${formatBytes(used).padEnd(10)} /sdcard`,
        ]);
        return;
      }
      default:
        pushLines([promptLine, `sh: ${bin}: command not found (try "help")`]);
    }
  };

  return (
    <div className="h-full flex flex-col bg-slate-950 text-emerald-300 font-mono text-[11px]">
      <div className="px-3 py-2 border-b border-slate-800 text-slate-400 flex items-center justify-between">
        <span>Android Shell</span>
        <span>{cwd}</span>
      </div>
      <div className="flex-1 overflow-y-auto thin-scrollbar p-3 space-y-1 leading-relaxed">
        {lines.map((line, idx) => (
          <div key={idx} className="whitespace-pre-wrap break-all">
            {line}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const val = input;
          setInput('');
          void runCommand(val);
        }}
        className="px-3 py-2 border-t border-slate-800 flex items-center gap-1.5 bg-slate-900"
      >
        <span className="text-emerald-500 shrink-0">$</span>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="ls, pm list packages, dumpsys meminfo..."
          className="flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-600"
        />
      </form>
    </div>
  );
};

import { useState, useEffect, useRef } from "react";
import { FolderOpen, FileText, Terminal as TerminalIcon, ChevronRight, ChevronDown, X } from "lucide-react";
import { useExecuteCommand, useListFiles, useReadFile, type FileEntry } from "@workspace/api-client-react";

export function RightPanel() {
  const [tab, setTab] = useState<"files" | "terminal">("terminal");
  const [isOpen, setIsOpen] = useState(true);

  if (!isOpen) {
    return (
      <div className="w-12 h-full border-l border-border/40 bg-card/30 backdrop-blur-sm flex flex-col items-center py-4 gap-3">
        <button onClick={() => { setIsOpen(true); setTab("files"); }} className="p-2 text-muted-foreground/50 hover:text-primary transition-colors rounded-xl hover:bg-white/5" title="Файлы">
          <FolderOpen size={18} />
        </button>
        <button onClick={() => { setIsOpen(true); setTab("terminal"); }} className="p-2 text-muted-foreground/50 hover:text-primary transition-colors rounded-xl hover:bg-white/5" title="Терминал">
          <TerminalIcon size={18} />
        </button>
      </div>
    );
  }

  return (
    <div className="w-80 h-full border-l border-border/40 bg-card/20 backdrop-blur-sm flex flex-col">
      {/* Tab bar */}
      <div className="flex h-12 border-b border-border/30 shrink-0 items-center px-2 gap-1">
        <button
          onClick={() => setTab("files")}
          className={`flex flex-1 h-8 items-center justify-center gap-1.5 text-xs font-medium rounded-xl transition-all ${
            tab === "files"
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground/60 hover:bg-white/5 hover:text-muted-foreground"
          }`}
          data-testid="tab-files"
        >
          <FolderOpen size={13} /> Файлы
        </button>
        <button
          onClick={() => setTab("terminal")}
          className={`flex flex-1 h-8 items-center justify-center gap-1.5 text-xs font-medium rounded-xl transition-all ${
            tab === "terminal"
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground/60 hover:bg-white/5 hover:text-muted-foreground"
          }`}
          data-testid="tab-terminal"
        >
          <TerminalIcon size={13} /> Терминал
        </button>
        <button
          onClick={() => setIsOpen(false)}
          className="p-1.5 text-muted-foreground/40 hover:text-muted-foreground hover:bg-white/5 rounded-xl transition-all ml-1"
          title="Свернуть"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex-1 overflow-hidden">
        {tab === "terminal" ? <TerminalView /> : <FileExplorer />}
      </div>
    </div>
  );
}

function FileExplorer() {
  const [currentPath, setCurrentPath] = useState("/home/runner/workspace");
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileEntry | null>(null);
  const [fileContent, setFileContent] = useState<string | null>(null);
  const listFiles = useListFiles();
  const readFile = useReadFile();

  useEffect(() => { loadFiles(currentPath); }, [currentPath]);

  const loadFiles = (path: string) => {
    listFiles.mutate({ data: { path } }, {
      onSuccess: (data) => setFiles(data),
    });
  };

  const handleClick = (file: FileEntry) => {
    if (file.type === "directory") {
      setCurrentPath(file.path);
      setSelectedFile(null);
    } else {
      setSelectedFile(file);
      readFile.mutate({ data: { path: file.path } }, {
        onSuccess: (d) => setFileContent(d.content),
      });
    }
  };

  const goUp = () => {
    const parts = currentPath.split("/");
    if (parts.length > 3) { parts.pop(); setCurrentPath(parts.join("/")); setSelectedFile(null); }
  };

  return (
    <div className="flex flex-col h-full text-[12px] font-mono">
      {selectedFile ? (
        <>
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border/20 bg-black/10 shrink-0">
            <button onClick={() => setSelectedFile(null)} className="p-1 hover:bg-white/10 rounded-lg transition-colors">
              <ChevronDown size={12} className="rotate-90 text-muted-foreground" />
            </button>
            <span className="text-foreground/80 truncate text-[11px]">{selectedFile.name}</span>
          </div>
          <div className="flex-1 overflow-auto p-3 bg-black/30">
            <pre className="text-[11px] text-foreground/70 leading-relaxed">
              <code>{fileContent === null ? "Загрузка..." : fileContent}</code>
            </pre>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border/20 bg-black/10 shrink-0">
            <button
              onClick={goUp}
              disabled={currentPath === "/home/runner/workspace"}
              className="p-1 hover:bg-white/10 rounded-lg disabled:opacity-30 transition-colors"
              title="Вверх"
            >
              <ChevronRight size={12} className="rotate-180 text-muted-foreground" />
            </button>
            <span className="text-muted-foreground/60 truncate flex-1 text-[11px]">
              {currentPath.replace("/home/runner/workspace", "~")}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {listFiles.isPending
              ? <div className="text-muted-foreground/40 text-center mt-6">Загрузка...</div>
              : files.length === 0
              ? <div className="text-muted-foreground/40 text-center mt-6">Папка пуста</div>
              : files.map(f => (
                <div
                  key={f.path}
                  onClick={() => handleClick(f)}
                  className="flex items-center gap-2 px-2 py-1.5 hover:bg-white/5 rounded-xl cursor-pointer group transition-all"
                  data-testid={`file-entry-${f.name}`}
                >
                  {f.type === "directory"
                    ? <FolderOpen size={12} className="text-accent/70 shrink-0" />
                    : <FileText size={12} className="text-muted-foreground/50 shrink-0" />
                  }
                  <span className="truncate text-foreground/70 group-hover:text-foreground transition-colors">{f.name}</span>
                  {f.size !== null && f.size !== undefined && f.type !== "directory" && (
                    <span className="ml-auto text-[10px] text-muted-foreground/30 shrink-0">
                      {f.size > 1024 ? `${(f.size / 1024).toFixed(1)}кб` : `${f.size}б`}
                    </span>
                  )}
                </div>
              ))
            }
          </div>
        </>
      )}
    </div>
  );
}

function TerminalView() {
  const [history, setHistory] = useState<{ cmd: string; out: string; code?: number }[]>([]);
  const [cmd, setCmd] = useState("");
  const executeCommand = useExecuteCommand();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history]);

  const handleRun = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && cmd.trim()) {
      const c = cmd.trim();
      setCmd("");
      executeCommand.mutate({ data: { command: c } }, {
        onSuccess: (res) => {
          setHistory(prev => [...prev, {
            cmd: c,
            out: [res.stdout, res.stderr].filter(Boolean).join("\n"),
            code: res.exitCode,
          }]);
        },
        onError: (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          setHistory(prev => [...prev, { cmd: c, out: `Ошибка: ${msg}`, code: 1 }]);
        },
      });
    }
  };

  return (
    <div className="flex flex-col h-full bg-black/40 font-mono text-[12px]">
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {history.length === 0 && (
          <div className="text-muted-foreground/30 text-[11px] pt-2">Введите команду и нажмите Enter</div>
        )}
        {history.map((h, i) => (
          <div key={i} className="space-y-1">
            <div className="text-primary/80 font-medium">$ {h.cmd}</div>
            {h.out && (
              <div className={`whitespace-pre-wrap text-[11px] leading-relaxed ${h.code && h.code !== 0 ? "text-red-400/80" : "text-foreground/60"}`}>
                {h.out}
              </div>
            )}
            {h.code !== undefined && h.code !== 0 && (
              <div className="text-red-500/50 text-[10px]">код выхода: {h.code}</div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="flex items-center gap-2 px-3 py-2.5 border-t border-border/20">
        <span className="text-primary/70 font-bold">$</span>
        <input
          value={cmd}
          onChange={e => setCmd(e.target.value)}
          onKeyDown={handleRun}
          className="flex-1 bg-transparent border-none outline-none text-foreground/80 placeholder:text-muted-foreground/30 text-[12px]"
          placeholder="npm run build"
          autoFocus
          disabled={executeCommand.isPending}
          data-testid="input-terminal-command"
        />
        {executeCommand.isPending && (
          <span className="text-primary/50 text-[10px] animate-pulse">выполняю...</span>
        )}
      </div>
    </div>
  );
}

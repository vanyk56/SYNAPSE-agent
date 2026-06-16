import { useState, useEffect, useRef } from "react";
import { FolderOpen, FileText, Terminal as TerminalIcon, ChevronRight, ChevronDown, X, FolderPlus } from "lucide-react";
import { useExecuteCommand, useListFiles, useReadFile, useWriteFile, type FileEntry } from "@workspace/api-client-react";

const CHAT_WORKSPACE = (chatId: number | null) =>
  chatId ? `/home/runner/workspace/chat-workspaces/chat-${chatId}` : "/home/runner/workspace/chat-workspaces";

export function RightPanel({ chatId }: { chatId: number | null }) {
  const [tab, setTab] = useState<"files" | "terminal">("terminal");
  const [isOpen, setIsOpen] = useState(true);

  if (!isOpen) {
    return (
      <div className="w-12 h-full flex flex-col items-center py-4 gap-3">
        <button onClick={() => { setIsOpen(true); setTab("files"); }}
          className="p-2 text-muted-foreground/40 hover:text-primary transition-colors rounded-xl hover:bg-white/5" title="Файлы">
          <FolderOpen size={18} />
        </button>
        <button onClick={() => { setIsOpen(true); setTab("terminal"); }}
          className="p-2 text-muted-foreground/40 hover:text-primary transition-colors rounded-xl hover:bg-white/5" title="Терминал">
          <TerminalIcon size={18} />
        </button>
      </div>
    );
  }

  return (
    <div className="w-80 h-full flex flex-col" style={{ background: "rgba(0,0,0,0.18)", backdropFilter: "blur(8px)" }}>
      {/* Tab bar — no visible borders */}
      <div className="flex h-11 shrink-0 items-center px-2 gap-1 mt-1">
        <button
          onClick={() => setTab("files")}
          className={`flex flex-1 h-8 items-center justify-center gap-1.5 text-xs font-medium rounded-xl transition-all ${
            tab === "files" ? "bg-primary/15 text-primary" : "text-muted-foreground/50 hover:bg-white/5 hover:text-muted-foreground"
          }`}
          data-testid="tab-files"
        >
          <FolderOpen size={13} /> Файлы
        </button>
        <button
          onClick={() => setTab("terminal")}
          className={`flex flex-1 h-8 items-center justify-center gap-1.5 text-xs font-medium rounded-xl transition-all ${
            tab === "terminal" ? "bg-primary/15 text-primary" : "text-muted-foreground/50 hover:bg-white/5 hover:text-muted-foreground"
          }`}
          data-testid="tab-terminal"
        >
          <TerminalIcon size={13} /> Терминал
        </button>
        <button
          onClick={() => setIsOpen(false)}
          className="p-1.5 text-muted-foreground/30 hover:text-muted-foreground hover:bg-white/5 rounded-xl transition-all ml-1"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex-1 overflow-hidden">
        {tab === "terminal"
          ? <TerminalView chatId={chatId} />
          : <FileExplorer chatId={chatId} />
        }
      </div>
    </div>
  );
}

/* ─────────────── File Explorer ─────────────── */
function FileExplorer({ chatId }: { chatId: number | null }) {
  const chatRoot = CHAT_WORKSPACE(chatId);
  const [currentPath, setCurrentPath] = useState(chatRoot);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileEntry | null>(null);
  const [fileContent, setFileContent] = useState<string | null>(null);
  const listFiles = useListFiles();
  const readFile = useReadFile();
  const writeFile = useWriteFile();

  // Reset when chat changes
  useEffect(() => {
    setCurrentPath(chatRoot);
    setSelectedFile(null);
    setFileContent(null);
  }, [chatRoot]);

  useEffect(() => { loadFiles(currentPath); }, [currentPath]);

  const loadFiles = (p: string) => {
    listFiles.mutate({ data: { path: p } }, {
      onSuccess: d => setFiles(d),
      onError: () => setFiles([]),
    });
  };

  const ensureWorkspace = () => {
    writeFile.mutate({ data: { path: `${chatRoot}/.keep`, content: "" } }, {
      onSuccess: () => loadFiles(chatRoot),
    });
  };

  const handleClick = (f: FileEntry) => {
    if (f.type === "directory") {
      setCurrentPath(f.path);
      setSelectedFile(null);
    } else {
      setSelectedFile(f);
      readFile.mutate({ data: { path: f.path } }, {
        onSuccess: d => setFileContent(d.content),
      });
    }
  };

  const goUp = () => {
    const parts = currentPath.split("/");
    if (parts.length > 4) {
      parts.pop();
      setCurrentPath(parts.join("/"));
      setSelectedFile(null);
    }
  };

  const noWorkspace = !listFiles.isPending && files.length === 0 && !selectedFile;

  return (
    <div className="flex flex-col h-full font-mono text-[12px]">
      {selectedFile ? (
        <>
          <div className="flex items-center gap-2 px-3 py-2 shrink-0">
            <button onClick={() => setSelectedFile(null)} className="p-1 hover:bg-white/8 rounded-lg transition-colors">
              <ChevronDown size={12} className="rotate-90 text-muted-foreground/60" />
            </button>
            <span className="text-foreground/70 truncate text-[11px]">{selectedFile.name}</span>
          </div>
          <div className="flex-1 overflow-auto p-3 bg-black/25">
            <pre className="text-[11px] text-foreground/60 leading-relaxed">
              <code>{fileContent === null ? "Загрузка..." : fileContent}</code>
            </pre>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 px-3 py-2 shrink-0">
            <button onClick={goUp} disabled={currentPath === chatRoot}
              className="p-1 hover:bg-white/8 rounded-lg disabled:opacity-20 transition-colors" title="Вверх">
              <ChevronRight size={12} className="rotate-180 text-muted-foreground/60" />
            </button>
            <span className="text-muted-foreground/40 truncate flex-1 text-[11px]">
              {currentPath.replace("/home/runner/workspace/chat-workspaces", "~")}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-2">
            {listFiles.isPending && (
              <div className="text-muted-foreground/30 text-center mt-8 text-[11px]">Загрузка...</div>
            )}
            {noWorkspace && (
              <div className="flex flex-col items-center gap-3 mt-12 text-center px-4">
                <FolderOpen size={28} className="text-muted-foreground/20" />
                <p className="text-[11px] text-muted-foreground/30 leading-relaxed">
                  Рабочая папка чата пуста
                </p>
                <button onClick={ensureWorkspace}
                  className="flex items-center gap-1.5 text-[11px] px-3 py-1.5 rounded-xl bg-primary/15 text-primary hover:bg-primary/25 transition-colors">
                  <FolderPlus size={11} /> Создать папку
                </button>
              </div>
            )}
            {files.map(f => (
              <div key={f.path} onClick={() => handleClick(f)}
                className="flex items-center gap-2 px-2 py-1.5 hover:bg-white/5 rounded-xl cursor-pointer group transition-all"
                data-testid={`file-entry-${f.name}`}>
                {f.type === "directory"
                  ? <FolderOpen size={12} className="text-accent/60 shrink-0" />
                  : <FileText size={12} className="text-muted-foreground/40 shrink-0" />
                }
                <span className="truncate text-foreground/60 group-hover:text-foreground/90 transition-colors">{f.name}</span>
                {f.size !== null && f.size !== undefined && f.type !== "directory" && (
                  <span className="ml-auto text-[10px] text-muted-foreground/25 shrink-0">
                    {f.size > 1024 ? `${(f.size / 1024).toFixed(1)}кб` : `${f.size}б`}
                  </span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ─────────────── Terminal ─────────────── */
function TerminalView({ chatId }: { chatId: number | null }) {
  const chatRoot = CHAT_WORKSPACE(chatId);
  const [history, setHistory] = useState<{ cmd: string; out: string; code?: number }[]>([]);
  const [cmd, setCmd] = useState("");
  const [cwd, setCwd] = useState(chatRoot);
  const executeCommand = useExecuteCommand();
  const writeFile = useWriteFile();
  const bottomRef = useRef<HTMLDivElement>(null);

  // Reset when chat changes
  useEffect(() => {
    setCwd(CHAT_WORKSPACE(chatId));
    setHistory([]);
  }, [chatId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history]);

  const handleRun = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || !cmd.trim()) return;
    const c = cmd.trim();
    setCmd("");

    // Handle cd locally
    if (c.startsWith("cd ")) {
      const target = c.slice(3).trim();
      const newCwd = target.startsWith("/") ? target : `${cwd}/${target}`;
      // Ensure workspace exists first
      writeFile.mutate({ data: { path: `${chatRoot}/.keep`, content: "" } }, {
        onSuccess: () => {
          executeCommand.mutate({ data: { command: `cd "${newCwd}" && pwd`, cwd } }, {
            onSuccess: res => {
              if (res.exitCode === 0) setCwd(res.stdout.trim());
              setHistory(prev => [...prev, { cmd: c, out: res.stdout.trim(), code: res.exitCode }]);
            },
          });
        },
      });
      return;
    }

    // Ensure workspace dir exists before running
    writeFile.mutate({ data: { path: `${chatRoot}/.keep`, content: "" } }, {
      onSuccess: () => {
        executeCommand.mutate({ data: { command: c, cwd } }, {
          onSuccess: res => {
            setHistory(prev => [...prev, {
              cmd: c,
              out: [res.stdout, res.stderr].filter(Boolean).join("\n"),
              code: res.exitCode,
            }]);
          },
          onError: err => {
            setHistory(prev => [...prev, { cmd: c, out: `Ошибка: ${err instanceof Error ? err.message : String(err)}`, code: 1 }]);
          },
        });
      },
    });
  };

  const displayCwd = cwd.replace("/home/runner/workspace/chat-workspaces", "~");

  return (
    <div className="flex flex-col h-full font-mono text-[12px] bg-black/35">
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {history.length === 0 && (
          <div className="text-muted-foreground/25 text-[11px] pt-2 leading-relaxed">
            {chatId
              ? `Рабочая папка: chat-${chatId}\nВведите команду и нажмите Enter`
              : "Выберите чат для работы"
            }
          </div>
        )}
        {history.map((h, i) => (
          <div key={i} className="space-y-1">
            <div className="text-primary/70">$ {h.cmd}</div>
            {h.out && (
              <div className={`whitespace-pre-wrap text-[11px] leading-relaxed ${
                h.code && h.code !== 0 ? "text-red-400/70" : "text-foreground/50"
              }`}>{h.out}</div>
            )}
            {h.code !== undefined && h.code !== 0 && (
              <div className="text-red-500/40 text-[10px]">код выхода: {h.code}</div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="flex items-center gap-2 px-3 py-2.5" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <span className="text-primary/50 shrink-0 text-[10px] max-w-[80px] truncate" title={displayCwd}>{displayCwd} $</span>
        <input
          value={cmd}
          onChange={e => setCmd(e.target.value)}
          onKeyDown={handleRun}
          className="flex-1 bg-transparent border-none outline-none text-foreground/70 placeholder:text-muted-foreground/25 text-[12px]"
          placeholder={chatId ? "npm install" : "выберите чат..."}
          autoFocus
          disabled={executeCommand.isPending || !chatId}
          data-testid="input-terminal-command"
        />
        {executeCommand.isPending && <span className="text-primary/40 text-[10px] animate-pulse shrink-0">выполняю...</span>}
      </div>
    </div>
  );
}

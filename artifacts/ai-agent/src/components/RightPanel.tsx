import { useState, useEffect } from "react";
import { FolderOpen, FileText, Terminal as TerminalIcon, ChevronRight, ChevronDown, X } from "lucide-react";
import { useExecuteCommand, useListFiles, useReadFile, type FileEntry } from "@workspace/api-client-react";

export function RightPanel() {
  const [tab, setTab] = useState<"files" | "terminal">("terminal");
  const [isOpen, setIsOpen] = useState(true);

  if (!isOpen) {
    return (
      <div className="w-12 h-full border-l border-border bg-card flex flex-col items-center py-4 gap-4">
        <button onClick={() => { setIsOpen(true); setTab("files"); }} className="p-2 text-muted-foreground hover:text-primary transition-colors" title="Файлы">
          <FolderOpen size={20} />
        </button>
        <button onClick={() => { setIsOpen(true); setTab("terminal"); }} className="p-2 text-muted-foreground hover:text-primary transition-colors" title="Терминал">
          <TerminalIcon size={20} />
        </button>
      </div>
    );
  }

  return (
    <div className="w-80 h-full border-l border-border bg-card flex flex-col">
      <div className="flex h-14 border-b border-border shrink-0 items-center pr-2">
        <button
          onClick={() => setTab("files")}
          className={`flex-1 flex h-full items-center justify-center gap-2 text-sm font-medium transition-colors ${
            tab === "files" ? "text-primary border-b-2 border-primary bg-background" : "text-muted-foreground hover:bg-muted/30"
          }`}
          data-testid="tab-files"
        >
          <FolderOpen size={15} /> Файлы
        </button>
        <button
          onClick={() => setTab("terminal")}
          className={`flex-1 flex h-full items-center justify-center gap-2 text-sm font-medium transition-colors ${
            tab === "terminal" ? "text-primary border-b-2 border-primary bg-background" : "text-muted-foreground hover:bg-muted/30"
          }`}
          data-testid="tab-terminal"
        >
          <TerminalIcon size={15} /> Терминал
        </button>
        <button onClick={() => setIsOpen(false)} className="p-2 text-muted-foreground hover:text-foreground ml-1" title="Свернуть">
          <X size={15} />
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

  useEffect(() => {
    loadFiles(currentPath);
  }, [currentPath]);

  const loadFiles = (path: string) => {
    listFiles.mutate({ data: { path } }, {
      onSuccess: (data) => setFiles(data),
    });
  };

  const handleFileClick = (file: FileEntry) => {
    if (file.type === "directory") {
      setCurrentPath(file.path);
      setSelectedFile(null);
    } else {
      setSelectedFile(file);
      readFile.mutate({ data: { path: file.path } }, {
        onSuccess: (data) => setFileContent(data.content),
      });
    }
  };

  const goUp = () => {
    const parts = currentPath.split("/");
    if (parts.length > 2) {
      parts.pop();
      setCurrentPath(parts.join("/"));
      setSelectedFile(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-background font-mono text-[13px]">
      {selectedFile ? (
        <div className="flex flex-col h-full">
          <div className="flex items-center gap-2 p-2 border-b border-border bg-card shrink-0">
            <button onClick={() => setSelectedFile(null)} className="p-1 hover:bg-muted rounded" title="Назад">
              <ChevronDown size={14} className="rotate-90" />
            </button>
            <span className="font-medium text-foreground truncate text-xs">{selectedFile.name}</span>
          </div>
          <div className="flex-1 overflow-auto p-3 bg-[hsl(222_47%_5%)]">
            <pre className="text-xs text-foreground/80 leading-relaxed">
              <code>{fileContent === null ? "Загрузка..." : fileContent}</code>
            </pre>
          </div>
        </div>
      ) : (
        <div className="flex flex-col h-full">
          <div className="p-2 border-b border-border text-muted-foreground flex items-center gap-2 shrink-0 bg-card">
            <button
              onClick={goUp}
              className="hover:text-foreground disabled:opacity-30 transition-colors"
              disabled={currentPath === "/home/runner/workspace"}
              title="Вверх"
            >
              <ChevronRight size={14} className="rotate-180" />
            </button>
            <span className="truncate flex-1 text-xs" title={currentPath}>
              {currentPath.replace("/home/runner/workspace", "~")}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {listFiles.isPending ? (
              <div className="text-muted-foreground text-center mt-4 text-xs">Загрузка...</div>
            ) : files.length === 0 ? (
              <div className="text-muted-foreground text-center mt-4 text-xs">Папка пуста</div>
            ) : (
              files.map(f => (
                <div
                  key={f.path}
                  onClick={() => handleFileClick(f)}
                  className="flex items-center gap-2 p-1.5 hover:bg-muted/40 rounded cursor-pointer group"
                  data-testid={`file-entry-${f.name}`}
                >
                  {f.type === "directory" ? (
                    <FolderOpen size={13} className="text-accent shrink-0" />
                  ) : (
                    <FileText size={13} className="text-muted-foreground shrink-0" />
                  )}
                  <span className="truncate text-foreground/80 group-hover:text-primary transition-colors">{f.name}</span>
                  {f.size !== null && f.size !== undefined && f.type !== "directory" && (
                    <span className="ml-auto text-[10px] text-muted-foreground shrink-0">
                      {f.size > 1024 ? `${(f.size / 1024).toFixed(1)}кб` : `${f.size}б`}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TerminalView() {
  const [history, setHistory] = useState<{ cmd: string; out: string; code?: number }[]>([]);
  const [cmd, setCmd] = useState("");
  const executeCommand = useExecuteCommand();
  const bottomRef = useState<HTMLDivElement | null>(null);

  const handleRun = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && cmd.trim()) {
      const currentCmd = cmd.trim();
      setCmd("");

      executeCommand.mutate({ data: { command: currentCmd } }, {
        onSuccess: (res) => {
          setHistory(prev => [...prev, {
            cmd: currentCmd,
            out: [res.stdout, res.stderr].filter(Boolean).join("\n"),
            code: res.exitCode,
          }]);
        },
        onError: (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          setHistory(prev => [...prev, { cmd: currentCmd, out: `Ошибка: ${msg}`, code: 1 }]);
        },
      });
    }
  };

  return (
    <div className="flex flex-col h-full bg-[hsl(222_47%_4%)] font-mono text-[13px]">
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {history.length === 0 && (
          <div className="text-muted-foreground text-xs pt-2">
            Введите команду и нажмите Enter
          </div>
        )}
        {history.map((h, i) => (
          <div key={i} className="space-y-1">
            <div className="text-primary font-medium">$ {h.cmd}</div>
            {h.out && (
              <div className={`whitespace-pre-wrap text-xs leading-relaxed ${h.code && h.code !== 0 ? "text-red-400" : "text-foreground/80"}`}>
                {h.out}
              </div>
            )}
            {h.code !== undefined && h.code !== 0 && (
              <div className="text-red-500 text-[10px]">код выхода: {h.code}</div>
            )}
          </div>
        ))}
        <div ref={(el) => { if (el) { el.scrollIntoView({ behavior: "smooth" }); } }} />
      </div>
      <div className="flex items-center gap-2 px-3 py-2 shrink-0 border-t border-border/30">
        <span className="text-primary font-bold">$</span>
        <input
          value={cmd}
          onChange={e => setCmd(e.target.value)}
          onKeyDown={handleRun}
          className="flex-1 bg-transparent border-none outline-none text-foreground/90 placeholder:text-muted-foreground/50 text-xs"
          placeholder="npm run build"
          autoFocus
          disabled={executeCommand.isPending}
          data-testid="input-terminal-command"
        />
        {executeCommand.isPending && <span className="text-primary text-[10px] animate-pulse">выполняю...</span>}
      </div>
    </div>
  );
}

import { useState, useEffect } from "react";
import { FolderOpen, FileCode, Terminal as TerminalIcon, FileText, ChevronRight, ChevronDown, X } from "lucide-react";
import { useExecuteCommand, useListFiles, useReadFile, FileEntry } from "@workspace/api-client-react";

export function RightPanel() {
  const [tab, setTab] = useState<"files" | "terminal">("terminal");
  const [isOpen, setIsOpen] = useState(true);

  if (!isOpen) {
    return (
      <div className="w-12 h-full border-l border-border bg-card flex flex-col items-center py-4 gap-4">
        <button onClick={() => { setIsOpen(true); setTab("files"); }} className="p-2 text-muted-foreground hover:text-primary transition-colors">
          <FolderOpen size={20} />
        </button>
        <button onClick={() => { setIsOpen(true); setTab("terminal"); }} className="p-2 text-muted-foreground hover:text-primary transition-colors">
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
        >
          <FolderOpen size={16} /> Files
        </button>
        <button
          onClick={() => setTab("terminal")}
          className={`flex-1 flex h-full items-center justify-center gap-2 text-sm font-medium transition-colors ${
            tab === "terminal" ? "text-primary border-b-2 border-primary bg-background" : "text-muted-foreground hover:bg-muted/30"
          }`}
        >
          <TerminalIcon size={16} /> Terminal
        </button>
        <button onClick={() => setIsOpen(false)} className="p-2 text-muted-foreground hover:text-foreground ml-1">
          <X size={16} />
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
      onSuccess: (data) => {
        setFiles(data.sort((a, b) => {
          if (a.type === 'directory' && b.type !== 'directory') return -1;
          if (a.type !== 'directory' && b.type === 'directory') return 1;
          return a.name.localeCompare(b.name);
        }));
      }
    });
  };

  const handleFileClick = (file: FileEntry) => {
    if (file.type === 'directory') {
      setCurrentPath(file.path);
      setSelectedFile(null);
    } else {
      setSelectedFile(file);
      readFile.mutate({ data: { path: file.path } }, {
        onSuccess: (data) => setFileContent(data.content)
      });
    }
  };

  const goUp = () => {
    const parts = currentPath.split('/');
    if (parts.length > 2) {
      parts.pop();
      setCurrentPath(parts.join('/'));
      setSelectedFile(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-background font-mono text-[13px]">
      {selectedFile ? (
        <div className="flex flex-col h-full">
          <div className="flex items-center gap-2 p-2 border-b border-border bg-card shrink-0">
            <button onClick={() => setSelectedFile(null)} className="p-1 hover:bg-muted rounded">
              <ChevronDown size={14} className="rotate-90" />
            </button>
            <span className="font-medium text-foreground truncate">{selectedFile.name}</span>
          </div>
          <div className="flex-1 overflow-auto p-4 bg-black text-foreground">
            <pre className="text-xs"><code>{fileContent === null ? 'Loading...' : fileContent}</code></pre>
          </div>
        </div>
      ) : (
        <div className="flex flex-col h-full">
          <div className="p-2 border-b border-border text-muted-foreground flex items-center gap-2 shrink-0 bg-card">
            <button onClick={goUp} className="hover:text-foreground" disabled={currentPath === '/home/runner/workspace'}>
              <ChevronRight size={14} className="rotate-180" />
            </button>
            <span className="truncate flex-1" title={currentPath}>{currentPath}</span>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {listFiles.isPending ? (
              <div className="text-muted-foreground text-center mt-4">Loading...</div>
            ) : files.length === 0 ? (
              <div className="text-muted-foreground text-center mt-4">Empty directory</div>
            ) : (
              files.map(f => (
                <div 
                  key={f.path} 
                  onClick={() => handleFileClick(f)}
                  className="flex items-center gap-2 p-1.5 hover:bg-muted/50 rounded cursor-pointer group"
                >
                  {f.type === 'directory' ? (
                    <FolderOpen size={14} className="text-accent shrink-0" />
                  ) : (
                    <FileText size={14} className="text-muted-foreground shrink-0" />
                  )}
                  <span className="truncate text-foreground group-hover:text-primary transition-colors">{f.name}</span>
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
  const [history, setHistory] = useState<{cmd: string, out: string, code?: number}[]>([]);
  const [cmd, setCmd] = useState("");
  const executeCommand = useExecuteCommand();

  const handleRun = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && cmd.trim()) {
      const currentCmd = cmd.trim();
      setCmd("");
      
      executeCommand.mutate({ data: { command: currentCmd } }, {
        onSuccess: (res) => {
          setHistory(prev => [...prev, { cmd: currentCmd, out: res.stdout || res.stderr, code: res.exitCode }]);
        },
        onError: (err: any) => {
          setHistory(prev => [...prev, { cmd: currentCmd, out: `Error: ${err.message}`, code: 1 }]);
        }
      });
    }
  };

  return (
    <div className="flex flex-col h-full bg-black font-mono text-[13px] p-2">
      <div className="flex-1 overflow-y-auto space-y-3 p-2">
        {history.map((h, i) => (
          <div key={i} className="space-y-1">
            <div className="text-primary font-medium">$ {h.cmd}</div>
            {h.out && <div className={`whitespace-pre-wrap ${h.code && h.code !== 0 ? 'text-destructive' : 'text-foreground'}`}>{h.out}</div>}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 p-2 shrink-0 border-t border-border/30">
        <span className="text-primary font-medium">$</span>
        <input 
          value={cmd}
          onChange={e => setCmd(e.target.value)}
          onKeyDown={handleRun}
          className="flex-1 bg-transparent border-none outline-none text-foreground"
          placeholder="npm run build"
          autoFocus
        />
      </div>
    </div>
  );
}

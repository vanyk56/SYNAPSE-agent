import { useState, useRef, useEffect, useCallback } from "react";
import {
  useListMessages, useGetChat,
  getListMessagesQueryKey, getGetChatQueryKey, useWriteFile
} from "@workspace/api-client-react";
import { useStreamChat } from "@/hooks/use-stream-chat";
import { Send, Paperclip, Copy, Check, Loader2, Zap, FileCode, Terminal } from "lucide-react";

/* ─────────────── Octopus animation ─────────────── */
function OctopusIcon({ swimming, size = 64 }: { swimming: boolean; size?: number }) {
  return (
    <div className={swimming ? "octopus-swimming" : "octopus-idle"} style={{ width: size, height: size }}>
      <div className={swimming ? "octopus-swimming-inner" : ""}>
        <img src="/synapse-icon.webp" alt="Synapse" style={{ width: size, height: size }} className="rounded-2xl" />
      </div>
    </div>
  );
}

/* ─────────────── Completion burst ─────────────── */
function CompletionBurst() {
  const colors = ["hsl(25 95% 58%)", "hsl(213 94% 68%)", "hsl(25 80% 70%)", "hsl(213 70% 75%)"];
  return (
    <div className="completion-overlay absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
      <div className="relative flex items-center justify-center">
        {/* Rings */}
        {[0, 1, 2].map(i => (
          <div key={i} className={`absolute rounded-full border-2 ${["burst-ring", "burst-ring-2", "burst-ring-3"][i]}`}
            style={{ width: 80, height: 80, borderColor: colors[i % 2], opacity: 0 }} />
        ))}
        {/* Sparkles */}
        {Array.from({ length: 8 }).map((_, i) => {
          const angle = (i / 8) * 360;
          const dist = 60 + (i % 3) * 15;
          return (
            <div key={i} className="burst-sparkle absolute"
              style={{
                width: 8, height: 8, borderRadius: "50%",
                background: colors[i % colors.length],
                transform: `rotate(${angle}deg) translateX(${dist}px)`,
                animationDelay: `${i * 0.06}s`,
                opacity: 0,
              }} />
          );
        })}
        {/* Center icon */}
        <div className="relative z-10">
          <img src="/synapse-icon.webp" alt="" className="w-16 h-16 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

/* ─────────────── Code block ─────────────── */
function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative my-3 rounded-2xl overflow-hidden border border-white/8">
      <div className="flex items-center justify-between bg-black/30 px-3 py-1.5">
        <span className="text-[10px] text-muted-foreground/60 font-mono uppercase tracking-wider">{lang || "код"}</span>
        <button onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
          className="flex items-center gap-1 text-[10px] text-muted-foreground/50 hover:text-foreground transition-colors">
          {copied ? <><Check size={10} className="text-green-400" /> Скопировано</> : <><Copy size={10} /> Копировать</>}
        </button>
      </div>
      <pre className="bg-black/50 p-3 overflow-x-auto text-xs text-foreground/80 font-mono leading-relaxed">{code}</pre>
    </div>
  );
}

/* ─────────────── Parsed action badge ─────────────── */
function ActionBadge({ type, label }: { type: "file" | "cmd"; label: string }) {
  return (
    <div className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-xl font-mono my-1 border ${
      type === "file"
        ? "bg-accent/10 border-accent/20 text-accent"
        : "bg-primary/10 border-primary/20 text-primary"
    }`}>
      {type === "file" ? <FileCode size={10} /> : <Terminal size={10} />}
      {label}
    </div>
  );
}

/* ─────────────── Message renderer ─────────────── */
function MessageContent({ content }: { content: string }) {
  const parts: { type: "text" | "code" | "file" | "cmd"; content: string; lang?: string; label?: string }[] = [];
  let remaining = content;

  // Strip and label create_file / run_command tags
  remaining = remaining.replace(/<create_file\s+path="([^"]+)">([\s\S]*?)<\/create_file>/g, (_, p, body) => {
    parts.push({ type: "file", content: body, label: p });
    return `\n__FILE_ACTION_${parts.length - 1}__\n`;
  });
  remaining = remaining.replace(/<run_command>([\s\S]*?)<\/run_command>/g, (_, cmd) => {
    parts.push({ type: "cmd", content: cmd.trim(), label: cmd.trim() });
    return `\n__CMD_ACTION_${parts.length - 1}__\n`;
  });

  // Parse code blocks from remaining text
  const result: { type: "text" | "code" | "file" | "cmd"; content: string; lang?: string; label?: string }[] = [];
  const re = /```(\w*)\n?([\s\S]*?)```/g;
  let last = 0; let m;
  while ((m = re.exec(remaining)) !== null) {
    if (m.index > last) {
      const seg = remaining.slice(last, m.index);
      result.push(...splitActionPlaceholders(seg, parts));
    }
    result.push({ type: "code", content: m[2].trimEnd(), lang: m[1] || undefined });
    last = m.index + m[0].length;
  }
  if (last < remaining.length) result.push(...splitActionPlaceholders(remaining.slice(last), parts));
  if (!result.length) result.push({ type: "text", content });

  return (
    <>
      {result.map((p, i) => {
        if (p.type === "code") return <CodeBlock key={i} code={p.content} lang={p.lang} />;
        if (p.type === "file") return <ActionBadge key={i} type="file" label={p.label || p.content} />;
        if (p.type === "cmd")  return <ActionBadge key={i} type="cmd"  label={p.label || p.content} />;
        return <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed">{p.content}</p>;
      })}
    </>
  );
}

function splitActionPlaceholders(
  text: string,
  parts: { type: "text" | "code" | "file" | "cmd"; content: string; lang?: string; label?: string }[]
) {
  const re = /__(?:FILE|CMD)_ACTION_(\d+)__/g;
  const segs: typeof parts = [];
  let last = 0; let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) segs.push({ type: "text", content: text.slice(last, m.index) });
    segs.push(parts[parseInt(m[1])]);
    last = m.index + m[0].length;
  }
  if (last < text.length) segs.push({ type: "text", content: text.slice(last) });
  return segs;
}

/* ─────────────── Main ChatArea ─────────────── */
export function ChatArea({ chatId }: { chatId: number | null }) {
  const { data: messages } = useListMessages(chatId || 0, {
    query: { enabled: !!chatId, queryKey: getListMessagesQueryKey(chatId || 0) }
  });
  const { data: chat } = useGetChat(chatId || 0, { query: { enabled: !!chatId, queryKey: getGetChatQueryKey(chatId || 0) } });
  const { streamMessage, isStreaming, streamContent, streamStatus, lastFullContent } = useStreamChat(chatId);
  const writeFile = useWriteFile();

  const [input, setInput] = useState("");
  const [showCompletion, setShowCompletion] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prevStreamingRef = useRef(false);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamContent]);

  // Detect stream completion → show burst + auto-execute actions
  useEffect(() => {
    if (prevStreamingRef.current && !isStreaming && lastFullContent) {
      setShowCompletion(true);
      setTimeout(() => setShowCompletion(false), 2400);
      autoExecute(lastFullContent);
    }
    prevStreamingRef.current = isStreaming;
  }, [isStreaming, lastFullContent]);

  const autoExecute = useCallback((content: string) => {
    // Auto-create files
    const fileRe = /<create_file\s+path="([^"]+)">([\s\S]*?)<\/create_file>/g;
    let m;
    while ((m = fileRe.exec(content)) !== null) {
      const [, filePath, fileContent] = m;
      writeFile.mutate({ data: { path: filePath, content: fileContent } });
    }
    // Run commands are shown as badges but NOT auto-executed for safety
  }, [writeFile]);

  const handleSend = () => {
    if (!input.trim() || isStreaming) return;
    const content = input;
    setInput("");
    streamMessage(content);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") handleSend();
  };

  /* ── Empty state ── */
  if (!chatId) {
    return (
      <div className="synapse-bg flex-1 flex flex-col items-center justify-center text-muted-foreground p-8">
        <div className="flex flex-col items-center gap-5">
          <OctopusIcon swimming={false} size={72} />
          <h2 className="synapse-logo-text text-2xl font-bold tracking-widest uppercase">SYNAPSE AGENT</h2>
          <p className="max-w-xs text-center text-sm leading-relaxed text-muted-foreground/50">
            Создайте новый чат, чтобы начать
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="synapse-bg flex-1 flex flex-col h-full overflow-hidden relative">

      {/* Completion burst overlay */}
      {showCompletion && <CompletionBurst />}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        {messages?.length === 0 && !isStreaming && (
          <div className="flex flex-col items-center justify-center h-full gap-4 py-20">
            <OctopusIcon swimming={false} size={56} />
            <p className="text-muted-foreground/30 text-sm">Начните диалог с агентом</p>
          </div>
        )}

        {messages?.map(msg => (
          <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[82%] rounded-2xl px-4 py-3 ${
              msg.role === "user"
                ? "bg-primary/12 border border-primary/15 text-foreground"
                : "bg-black/18 border border-white/6 backdrop-blur-sm border-l-2 border-l-accent/50"
            }`}>
              <MessageContent content={msg.content} />
              {msg.role === "assistant" && msg.tokensUsed > 0 && (
                <div className="mt-2 flex justify-end">
                  <span className="text-[10px] text-muted-foreground/35 bg-black/15 px-2 py-0.5 rounded-full">
                    {msg.tokensUsed.toLocaleString("ru")} тк
                  </span>
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Streaming message */}
        {isStreaming && (
          <div className="flex justify-start">
            <div className="max-w-[82%] rounded-2xl px-4 py-3 bg-black/18 border border-white/6 backdrop-blur-sm border-l-2 border-l-accent/50">
              {streamContent
                ? <MessageContent content={streamContent} />
                : (
                  <div className="flex items-center gap-2 py-1">
                    <OctopusIcon swimming size={32} />
                    <div className="flex gap-1 ml-1">
                      <span className="pulse-dot" />
                      <span className="pulse-dot d1" />
                      <span className="pulse-dot d2" />
                    </div>
                  </div>
                )
              }
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-accent/60">
                <Loader2 size={10} className="animate-spin" />
                <span>{streamStatus || "Думаю..."}</span>
                {isStreaming && (
                  <div className="ml-auto">
                    <OctopusIcon swimming size={18} />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input bar */}
      <div className="px-5 pb-4 pt-2 shrink-0">
        <div className="relative flex items-center bg-black/20 border border-white/8 rounded-2xl backdrop-blur-sm focus-within:border-primary/25 transition-colors">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 ml-3 p-2 text-muted-foreground/40 hover:text-muted-foreground/70 transition-colors rounded-xl"
            title="Прикрепить файл"
          >
            <Paperclip size={15} />
          </button>
          <input ref={fileInputRef} type="file" className="hidden" multiple />

          <textarea
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Спросить SYNAPSE"
            disabled={isStreaming}
            className="flex-1 bg-transparent border-none outline-none px-2 py-3.5 text-sm text-foreground placeholder:text-muted-foreground/35 resize-none min-h-[52px] max-h-[180px] font-sans disabled:opacity-50"
            rows={1}
            style={{ fieldSizing: "content" } as React.CSSProperties}
            data-testid="input-message"
          />

          <button
            onClick={handleSend}
            disabled={!input.trim() || isStreaming}
            className="shrink-0 mr-3 p-2.5 bg-primary disabled:bg-primary/25 text-primary-foreground rounded-xl transition-all hover:bg-primary/90 disabled:cursor-not-allowed"
            data-testid="button-send"
          >
            {isStreaming ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          </button>
        </div>

        {/* Bottom stats instead of ⌘Enter */}
        <div className="mt-1.5 flex items-center justify-center gap-4 text-[10px] text-muted-foreground/30">
          <span className="flex items-center gap-1">
            <Zap size={9} />
            {(chat?.totalTokens || 0).toLocaleString("ru")} токенов
          </span>
          <span>{chat?.messageCount || 0} сообщений</span>
          <span className="font-mono">{chat?.model?.split("/")[1] || "—"}</span>
          <span className="opacity-50">⌘Enter для отправки</span>
        </div>
      </div>
    </div>
  );
}

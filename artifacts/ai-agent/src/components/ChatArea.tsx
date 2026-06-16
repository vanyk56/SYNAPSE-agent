import { useState, useRef, useEffect } from "react";
import { useListMessages, useGetChat, getListMessagesQueryKey } from "@workspace/api-client-react";
import { useStreamChat } from "@/hooks/use-stream-chat";
import { Send, Paperclip, Copy, Check, Loader2 } from "lucide-react";

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative my-3 rounded-2xl overflow-hidden border border-border/40">
      <div className="flex items-center justify-between bg-black/30 px-3 py-1.5 border-b border-border/30">
        <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">{lang || "код"}</span>
        <button
          onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {copied ? <><Check size={10} className="text-green-400" /> Скопировано</> : <><Copy size={10} /> Копировать</>}
        </button>
      </div>
      <pre className="bg-black/40 p-3 overflow-x-auto text-xs text-foreground/90 font-mono leading-relaxed">{code}</pre>
    </div>
  );
}

function MessageContent({ content }: { content: string }) {
  const parts: { type: "text" | "code"; content: string; lang?: string }[] = [];
  const re = /```(\w*)\n?([\s\S]*?)```/g;
  let last = 0, m;
  while ((m = re.exec(content)) !== null) {
    if (m.index > last) parts.push({ type: "text", content: content.slice(last, m.index) });
    parts.push({ type: "code", content: m[2].trimEnd(), lang: m[1] || undefined });
    last = m.index + m[0].length;
  }
  if (last < content.length) parts.push({ type: "text", content: content.slice(last) });
  if (!parts.length) parts.push({ type: "text", content });
  return (
    <>
      {parts.map((p, i) =>
        p.type === "code"
          ? <CodeBlock key={i} code={p.content} lang={p.lang} />
          : <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed">{p.content}</p>
      )}
    </>
  );
}

export function ChatArea({ chatId }: { chatId: number | null }) {
  const { data: messages } = useListMessages(chatId || 0, {
    query: { enabled: !!chatId, queryKey: getListMessagesQueryKey(chatId || 0) }
  });
  const { data: chat } = useGetChat(chatId || 0, { query: { enabled: !!chatId } });
  const { streamMessage, isStreaming, streamContent, streamStatus } = useStreamChat(chatId);
  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamContent]);

  const handleSend = () => {
    if (!input.trim() || isStreaming) return;
    const content = input;
    setInput("");
    streamMessage(content);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") handleSend();
  };

  if (!chatId) {
    return (
      <div className="synapse-bg flex-1 flex flex-col items-center justify-center text-muted-foreground p-8">
        <img src="/synapse-icon.webp" alt="Synapse" className="w-16 h-16 rounded-2xl mb-5 opacity-70" />
        <h2 className="synapse-logo-text text-2xl font-bold mb-3 tracking-widest uppercase">SYNAPSE AGENT</h2>
        <p className="max-w-sm text-center text-sm leading-relaxed opacity-60">
          Создайте новый чат, чтобы начать
        </p>
      </div>
    );
  }

  return (
    <div className="synapse-bg flex-1 flex flex-col h-full overflow-hidden">

      {/* Slim info bar */}
      <div className="flex items-center justify-end px-4 py-2 border-b border-border/30 bg-black/10 shrink-0 gap-4">
        <span className="text-xs text-muted-foreground/60">{chat?.messageCount || 0} сообщ.</span>
        <span className="text-xs text-muted-foreground/60">{(chat?.totalTokens || 0).toLocaleString("ru")} токенов</span>
        <span className="text-xs text-muted-foreground/60 font-mono">{chat?.model?.split("/")[1] || ""}</span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        {messages?.length === 0 && !isStreaming && (
          <div className="text-center text-muted-foreground/40 text-sm py-16">
            Начните диалог с агентом
          </div>
        )}

        {messages?.map(msg => (
          <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[82%] rounded-2xl px-4 py-3 relative ${
              msg.role === "user"
                ? "bg-primary/15 border border-primary/20 text-foreground"
                : "bg-black/20 border border-white/8 backdrop-blur-sm border-l-2 border-l-accent/60"
            }`}>
              <MessageContent content={msg.content} />
              {msg.role === "assistant" && msg.tokensUsed > 0 && (
                <div className="mt-2 flex justify-end">
                  <span className="text-[10px] text-muted-foreground/50 bg-black/20 px-2 py-0.5 rounded-full border border-white/5">
                    {msg.tokensUsed.toLocaleString("ru")} токенов
                  </span>
                </div>
              )}
            </div>
          </div>
        ))}

        {isStreaming && (
          <div className="flex justify-start">
            <div className="max-w-[82%] rounded-2xl px-4 py-3 bg-black/20 border border-white/8 backdrop-blur-sm border-l-2 border-l-accent/60">
              {streamContent
                ? <MessageContent content={streamContent} />
                : (
                  <div className="flex items-center gap-1.5 py-1">
                    <span className="pulse-dot" />
                    <span className="pulse-dot d1" />
                    <span className="pulse-dot d2" />
                  </div>
                )
              }
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-accent/70">
                <Loader2 size={10} className="animate-spin" />
                <span>{streamStatus || "Думаю..."}</span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input bar */}
      <div className="px-5 pb-5 pt-3 shrink-0">
        <div className="relative flex items-center bg-black/25 border border-white/10 rounded-2xl backdrop-blur-sm focus-within:border-primary/30 transition-colors">
          {/* Paperclip */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 ml-3 p-2 text-muted-foreground/50 hover:text-muted-foreground transition-colors rounded-xl"
            title="Прикрепить файл"
            data-testid="button-attach-file"
          >
            <Paperclip size={16} />
          </button>
          <input ref={fileInputRef} type="file" className="hidden" multiple />

          {/* Textarea */}
          <textarea
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Спросить SYNAPSE"
            disabled={isStreaming}
            className="flex-1 bg-transparent border-none outline-none px-2 py-3.5 text-sm text-foreground placeholder:text-muted-foreground/40 resize-none min-h-[52px] max-h-[180px] font-sans"
            rows={1}
            style={{ fieldSizing: "content" } as React.CSSProperties}
            data-testid="input-message"
          />

          {/* Send — vertically centered */}
          <button
            onClick={handleSend}
            disabled={!input.trim() || isStreaming}
            className="shrink-0 mr-3 p-2.5 bg-primary disabled:bg-primary/30 text-primary-foreground rounded-xl transition-all hover:bg-primary/90 disabled:cursor-not-allowed"
            data-testid="button-send"
          >
            <Send size={14} />
          </button>
        </div>
        <div className="mt-1.5 text-center text-[10px] text-muted-foreground/30">
          ⌘Enter для отправки
        </div>
      </div>
    </div>
  );
}

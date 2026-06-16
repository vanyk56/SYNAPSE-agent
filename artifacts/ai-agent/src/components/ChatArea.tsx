import { useState, useRef, useEffect } from "react";
import { useListMessages, useGetChat, useListModels, useUpdateChat, getListChatsQueryKey } from "@workspace/api-client-react";
import { useStreamChat } from "@/hooks/use-stream-chat";
import { Send, Terminal, Loader2, Copy, Check } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="relative my-2 rounded-lg overflow-hidden border border-border/60">
      <div className="flex items-center justify-between bg-[hsl(222_47%_6%)] px-3 py-1.5 border-b border-border/40">
        <span className="text-[11px] text-muted-foreground font-mono">{lang || "код"}</span>
        <button onClick={handleCopy} className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1 text-[11px]">
          {copied ? <><Check size={11} className="text-green-400" /> Скопировано</> : <><Copy size={11} /> Копировать</>}
        </button>
      </div>
      <pre className="bg-[hsl(222_47%_5%)] p-3 overflow-x-auto text-xs text-foreground font-mono leading-relaxed">{code}</pre>
    </div>
  );
}

function MessageContent({ content }: { content: string }) {
  const parts: { type: "text" | "code"; content: string; lang?: string }[] = [];
  const codeBlockRegex = /```(\w*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;
  while ((match = codeBlockRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: "text", content: content.slice(lastIndex, match.index) });
    }
    parts.push({ type: "code", content: match[2].trimEnd(), lang: match[1] || undefined });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < content.length) {
    parts.push({ type: "text", content: content.slice(lastIndex) });
  }
  if (parts.length === 0) parts.push({ type: "text", content });

  return (
    <>
      {parts.map((part, i) =>
        part.type === "code" ? (
          <CodeBlock key={i} code={part.content} lang={part.lang} />
        ) : (
          <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed">{part.content}</p>
        )
      )}
    </>
  );
}

export function ChatArea({ chatId }: { chatId: number | null }) {
  const { data: messages } = useListMessages(chatId || 0, { query: { enabled: !!chatId } });
  const { data: chat } = useGetChat(chatId || 0, { query: { enabled: !!chatId } });
  const { data: models } = useListModels();
  const updateChat = useUpdateChat();
  const queryClient = useQueryClient();
  const { streamMessage, isStreaming, streamContent, streamStatus } = useStreamChat(chatId);
  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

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
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      handleSend();
    }
  };

  const handleModelChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (chatId) {
      updateChat.mutate({ id: chatId, data: { model: e.target.value } }, {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: getListChatsQueryKey() })
      });
    }
  };

  if (!chatId) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8">
        <img src="/synapse-icon.webp" alt="Synapse" className="w-16 h-16 rounded-2xl mb-5 opacity-80" />
        <h2 className="text-2xl font-bold mb-2 synapse-gradient-text">SYNAPSE AGENT</h2>
        <p className="max-w-md text-center text-sm leading-relaxed">
          Создайте новый чат в боковой панели, чтобы начать общение с агентом.<br />
          Агент умеет писать код, создавать файлы и запускать команды.
        </p>
        <style>{`
          .synapse-gradient-text {
            background: linear-gradient(90deg, hsl(25 95% 55%) 0%, hsl(213 94% 65%) 50%, hsl(25 95% 55%) 100%);
            background-size: 200% auto;
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
            animation: text-shimmer 3s linear infinite;
          }
          @keyframes text-shimmer {
            0% { background-position: 0% center; }
            100% { background-position: 200% center; }
          }
        `}</style>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-background h-full overflow-hidden">
      <div className="h-14 border-b border-border flex items-center px-4 justify-between bg-card shrink-0">
        <select
          className="bg-input border border-border text-foreground text-sm rounded px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary"
          value={chat?.model || "anthropic/claude-3.5-sonnet"}
          onChange={handleModelChange}
          data-testid="select-model"
        >
          {models?.map(m => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>

        <div className="text-xs text-muted-foreground flex gap-4">
          <span>{chat?.messageCount || 0} сообщений</span>
          <span>{chat?.totalTokens.toLocaleString("ru") || 0} токенов</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {messages?.length === 0 && !isStreaming && (
          <div className="text-center text-muted-foreground text-sm py-12">
            Начните диалог с агентом
          </div>
        )}

        {messages?.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-xl p-4 relative ${
              msg.role === "user"
                ? "bg-primary/10 border border-primary/20 text-foreground"
                : "bg-card border border-border border-l-2 border-l-accent"
            }`}>
              <MessageContent content={msg.content} />
              {msg.role === "assistant" && msg.tokensUsed > 0 && (
                <div className="mt-2 flex justify-end">
                  <span className="text-[10px] text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-full border border-border">
                    {msg.tokensUsed.toLocaleString("ru")} токенов
                  </span>
                </div>
              )}
            </div>
          </div>
        ))}

        {isStreaming && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-xl p-4 bg-card border border-border border-l-2 border-l-accent">
              {streamContent ? (
                <MessageContent content={streamContent} />
              ) : (
                <div className="flex items-center gap-2 text-muted-foreground text-sm">
                  <span className="pulse-dot" />
                  <span className="pulse-dot delay-150" />
                  <span className="pulse-dot delay-300" />
                </div>
              )}
              <div className="mt-2 flex items-center gap-2 text-xs text-accent">
                <Loader2 size={11} className="animate-spin" />
                <span>{streamStatus || "Думаю..."}</span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className="p-4 border-t border-border bg-background shrink-0">
        <div className="relative">
          <textarea
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Скажи Synapse что построить..."
            className="w-full bg-input border border-border rounded-xl pl-4 pr-12 py-3 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary resize-none min-h-[56px] max-h-[200px] text-sm text-foreground placeholder:text-muted-foreground font-sans"
            rows={1}
            style={{ fieldSizing: "content" } as React.CSSProperties}
            data-testid="input-message"
            disabled={isStreaming}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || isStreaming}
            className="absolute right-2 bottom-2 p-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-40 hover:bg-primary/90 transition-colors"
            data-testid="button-send"
          >
            <Send size={15} />
          </button>
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
          <span>Прикрепи файлы или перетащи их сюда</span>
          <span>⌘Enter для отправки</span>
        </div>
      </div>

      <style>{`
        .pulse-dot {
          display: inline-block;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: hsl(25 95% 53%);
          animation: pulse-bounce 1.2s ease-in-out infinite;
        }
        .pulse-dot.delay-150 { animation-delay: 0.15s; background: hsl(213 94% 60%); }
        .pulse-dot.delay-300 { animation-delay: 0.30s; }
        @keyframes pulse-bounce {
          0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
          40% { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
}

import { useState, useRef, useEffect } from "react";
import { useListMessages, useGetChat, useListModels, useUpdateChat, getListChatsQueryKey } from "@workspace/api-client-react";
import { useStreamChat } from "@/hooks/use-stream-chat";
import { Send, Terminal, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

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
        <Terminal size={48} className="mb-4 opacity-20" />
        <h2 className="text-2xl font-bold mb-2">Orbit AI Console</h2>
        <p className="max-w-md text-center">Start a new chat from the sidebar to begin interacting with the agent.</p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-background h-full overflow-hidden">
      {/* Header */}
      <div className="h-14 border-b border-border flex items-center px-4 justify-between bg-card shrink-0">
        <select 
          className="bg-input border border-border text-foreground text-sm rounded px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary"
          value={chat?.model || "anthropic/claude-3.5-sonnet"}
          onChange={handleModelChange}
        >
          {models?.map(m => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
        
        <div className="text-xs text-muted-foreground flex gap-4">
          <span>{chat?.messageCount || 0} msgs</span>
          <span>{chat?.totalTokens.toLocaleString() || 0} tokens</span>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {messages?.map((msg, i) => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-lg p-4 relative ${
              msg.role === 'user' 
                ? 'bg-primary/10 border border-primary/20 text-foreground' 
                : 'bg-card border border-border border-l-2 border-l-accent'
            }`}>
              <div className="whitespace-pre-wrap font-sans text-sm">{msg.content}</div>
              {msg.role === 'assistant' && msg.tokensUsed > 0 && (
                <div className="absolute -bottom-2 -right-2 bg-muted text-muted-foreground text-[10px] px-2 py-0.5 rounded shadow-sm border border-border">
                  {msg.tokensUsed} tkn
                </div>
              )}
            </div>
          </div>
        ))}

        {isStreaming && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg p-4 relative bg-card border border-border border-l-2 border-l-accent">
              <div className="whitespace-pre-wrap font-sans text-sm">{streamContent}</div>
              <div className="mt-3 flex items-center gap-2 text-xs text-accent">
                <Loader2 size={12} className="animate-spin" />
                <span>{streamStatus || 'Thinking...'}</span>
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="p-4 border-t border-border bg-background shrink-0">
        <div className="relative">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Tell Orbit what to build..."
            className="w-full bg-input border border-border rounded-lg pl-4 pr-12 py-3 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary resize-none min-h-[56px] max-h-[200px] text-sm text-foreground placeholder:text-muted-foreground font-sans"
            rows={1}
            style={{ fieldSizing: "content" } as React.CSSProperties}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || isStreaming}
            className="absolute right-2 bottom-2 p-2 bg-primary text-primary-foreground rounded-md disabled:opacity-50 hover:bg-primary/90 transition-colors"
          >
            <Send size={16} />
          </button>
        </div>
        <div className="mt-2 flex justify-between text-xs text-muted-foreground">
          <span>Attach files or drag and drop</span>
          <span>Press ⌘Enter to send</span>
        </div>
      </div>
    </div>
  );
}

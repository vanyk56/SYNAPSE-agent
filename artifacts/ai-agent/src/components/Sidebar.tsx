import { Plus, Trash, Settings } from "lucide-react";
import { useListChats, useCreateChat, useDeleteChat, getListChatsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { SettingsDialog } from "./SettingsDialog";
import { useState } from "react";

export function Sidebar({ activeChatId, onSelectChat }: { activeChatId: number | null; onSelectChat: (id: number | null) => void }) {
  const { data: chats } = useListChats();
  const createChat = useCreateChat();
  const deleteChat = useDeleteChat();
  const queryClient = useQueryClient();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleNewChat = () => {
    createChat.mutate({ data: { title: "Новый чат", model: "anthropic/claude-3.5-sonnet" } }, {
      onSuccess: (chat) => {
        onSelectChat(chat.id);
        queryClient.invalidateQueries({ queryKey: getListChatsQueryKey() });
      }
    });
  };

  const handleDelete = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    deleteChat.mutate({ id }, {
      onSuccess: () => {
        if (activeChatId === id) onSelectChat(null);
        queryClient.invalidateQueries({ queryKey: getListChatsQueryKey() });
      }
    });
  };

  return (
    <>
      <div className="flex flex-col h-full bg-sidebar text-sidebar-foreground border-r border-sidebar-border w-64 select-none">
        
        <div className="p-4 border-b border-sidebar-border">
          <div className="flex items-center gap-2.5">
            <img src="/synapse-icon.webp" alt="Synapse" className="w-8 h-8 rounded-lg shrink-0" />
            <div>
              <h1 className="text-sm font-bold tracking-widest uppercase synapse-logo">SYNAPSE</h1>
              <p className="text-[10px] text-muted-foreground tracking-wider uppercase leading-none mt-0.5">AGENT</p>
            </div>
          </div>
        </div>

        <div className="p-3">
          <button
            onClick={handleNewChat}
            disabled={createChat.isPending}
            className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground py-2 rounded-md font-medium hover:bg-primary/90 transition-colors text-sm"
            data-testid="button-new-chat"
          >
            <Plus size={15} />
            Новый чат
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 space-y-0.5">
          {chats?.length === 0 && (
            <div className="text-center text-muted-foreground text-xs py-8 px-4 leading-relaxed">
              Нет чатов. Нажмите<br />«Новый чат» чтобы начать.
            </div>
          )}
          {chats?.map(chat => (
            <div
              key={chat.id}
              onClick={() => onSelectChat(chat.id)}
              className={`group relative p-3 rounded cursor-pointer transition-all ${
                activeChatId === chat.id
                  ? "bg-card border-l-2 border-primary pl-2 shadow-md text-foreground"
                  : "hover:bg-muted/30 text-muted-foreground hover:text-foreground"
              }`}
              data-testid={`chat-item-${chat.id}`}
            >
              <div className="font-medium truncate pr-6 text-sm">{chat.title || "Без названия"}</div>
              <div className="flex justify-between mt-1 text-[11px] opacity-60">
                <span>{format(new Date(chat.createdAt), "d MMM, HH:mm", { locale: ru })}</span>
                <span>{chat.totalTokens.toLocaleString("ru")} тк</span>
              </div>

              <button
                onClick={(e) => handleDelete(e, chat.id)}
                className="absolute right-2 top-3 opacity-0 group-hover:opacity-100 hover:text-destructive transition-opacity"
                data-testid={`button-delete-chat-${chat.id}`}
              >
                <Trash size={13} />
              </button>
            </div>
          ))}
        </div>

        <div
          onClick={() => setSettingsOpen(true)}
          className="p-4 border-t border-sidebar-border text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-2 transition-colors hover:bg-muted/20 group"
          data-testid="button-open-settings"
        >
          <Settings size={15} className="group-hover:text-primary transition-colors" />
          <span className="text-sm font-medium">Настройки</span>
        </div>
      </div>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <style>{`
        .synapse-logo {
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
    </>
  );
}

import { Plus, Trash, Settings, Sun, Moon } from "lucide-react";
import { useListChats, useCreateChat, useDeleteChat, getListChatsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { SettingsDialog } from "./SettingsDialog";
import { useState } from "react";
import { useTheme } from "@/App";

export function Sidebar({ activeChatId, onSelectChat }: { activeChatId: number | null; onSelectChat: (id: number | null) => void }) {
  const { data: chats } = useListChats();
  const createChat = useCreateChat();
  const deleteChat = useDeleteChat();
  const queryClient = useQueryClient();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { theme, toggle } = useTheme();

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
      <div className="synapse-sidebar-bg flex flex-col h-full border-r border-sidebar-border w-60 select-none text-sidebar-foreground">

        {/* Logo */}
        <div className="px-4 py-4 border-b border-sidebar-border/50">
          <div className="flex items-center gap-2.5">
            <img src="/synapse-icon.webp" alt="Synapse" className="w-7 h-7 rounded-xl shrink-0" />
            <span className="synapse-logo-text text-base font-bold tracking-widest uppercase">
              SYNAPSE AGENT
            </span>
          </div>
        </div>

        {/* New Chat */}
        <div className="p-3">
          <button
            onClick={handleNewChat}
            disabled={createChat.isPending}
            className="w-full flex items-center justify-center gap-2 bg-primary/90 hover:bg-primary text-primary-foreground py-2 rounded-xl font-semibold text-sm transition-all shadow-sm"
            data-testid="button-new-chat"
          >
            <Plus size={15} />
            Новый чат
          </button>
        </div>

        {/* Chat list */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-1 space-y-0.5">
          {(!chats || chats.length === 0) && (
            <div className="text-center text-muted-foreground text-xs py-8 px-3 leading-relaxed">
              Нет чатов.<br />Нажмите «Новый чат».
            </div>
          )}
          {chats?.map(chat => (
            <div
              key={chat.id}
              onClick={() => onSelectChat(chat.id)}
              className={`group relative px-3 py-2.5 rounded-xl cursor-pointer transition-all ${
                activeChatId === chat.id
                  ? "bg-white/10 border-l-2 border-primary shadow-sm text-foreground"
                  : "hover:bg-white/5 text-muted-foreground hover:text-sidebar-foreground"
              }`}
              data-testid={`chat-item-${chat.id}`}
            >
              <div className="font-medium truncate pr-6 text-sm">{chat.title || "Без названия"}</div>
              <div className="flex justify-between mt-0.5 text-[11px] opacity-50">
                <span>{format(new Date(chat.createdAt), "d MMM, HH:mm", { locale: ru })}</span>
                <span>{chat.totalTokens.toLocaleString("ru")} тк</span>
              </div>
              <button
                onClick={(e) => handleDelete(e, chat.id)}
                className="absolute right-2 top-2.5 opacity-0 group-hover:opacity-60 hover:!opacity-100 hover:text-destructive transition-all"
                data-testid={`button-delete-chat-${chat.id}`}
              >
                <Trash size={13} />
              </button>
            </div>
          ))}
        </div>

        {/* Bottom bar */}
        <div className="border-t border-sidebar-border/50 p-2 flex items-center gap-1">
          <button
            onClick={() => setSettingsOpen(true)}
            className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl text-muted-foreground hover:text-sidebar-foreground hover:bg-white/5 transition-all"
            data-testid="button-open-settings"
          >
            <Settings size={14} />
            <span className="text-sm">Настройки</span>
          </button>
          <button
            onClick={toggle}
            className="p-2 rounded-xl text-muted-foreground hover:text-sidebar-foreground hover:bg-white/5 transition-all"
            title={theme === "dark" ? "Светлая тема" : "Тёмная тема"}
            data-testid="button-toggle-theme"
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </div>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}

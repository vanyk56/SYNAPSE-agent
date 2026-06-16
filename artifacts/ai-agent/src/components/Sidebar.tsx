import { Plus, Trash, Settings } from "lucide-react";
import { useListChats, useCreateChat, useDeleteChat, getListChatsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";

export function Sidebar({ activeChatId, onSelectChat }: { activeChatId: number | null; onSelectChat: (id: number | null) => void }) {
  const { data: chats } = useListChats();
  const createChat = useCreateChat();
  const deleteChat = useDeleteChat();
  const queryClient = useQueryClient();

  const handleNewChat = () => {
    createChat.mutate({ data: { title: "New Chat", model: "anthropic/claude-3.5-sonnet" } }, {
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
    <div className="flex flex-col h-full bg-sidebar text-sidebar-foreground border-r border-sidebar-border w-64 select-none">
      <div className="p-4 border-b border-sidebar-border">
        <h1 className="text-xl font-bold tracking-tight text-primary">ORBIT AI</h1>
      </div>
      
      <div className="p-3">
        <button 
          onClick={handleNewChat}
          className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground py-2 rounded-md font-medium hover:bg-primary/90 transition-colors"
        >
          <Plus size={16} /> New Chat
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 space-y-1">
        {chats?.map(chat => (
          <div 
            key={chat.id}
            onClick={() => onSelectChat(chat.id)}
            className={`group relative p-3 rounded cursor-pointer transition-all ${
              activeChatId === chat.id 
                ? "bg-card border-l-2 border-primary pl-2 shadow-md" 
                : "hover:bg-muted/50 text-muted-foreground hover:text-foreground"
            }`}
          >
            <div className="font-medium truncate pr-6">{chat.title || "Untitled Chat"}</div>
            <div className="flex justify-between mt-1 text-xs opacity-70">
              <span>{format(new Date(chat.createdAt), "MMM d, h:mm a")}</span>
              <span>{chat.totalTokens.toLocaleString()} tkns</span>
            </div>
            
            <button 
              onClick={(e) => handleDelete(e, chat.id)}
              className="absolute right-2 top-3 opacity-0 group-hover:opacity-100 hover:text-destructive transition-opacity"
            >
              <Trash size={14} />
            </button>
          </div>
        ))}
      </div>

      <div className="p-4 border-t border-sidebar-border text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-2 transition-colors">
        <Settings size={16} />
        <span className="text-sm font-medium">Settings</span>
      </div>
    </div>
  );
}

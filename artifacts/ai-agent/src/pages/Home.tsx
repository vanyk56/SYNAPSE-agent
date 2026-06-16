import { useState } from "react";
import { Sidebar } from "@/components/Sidebar";
import { ChatArea } from "@/components/ChatArea";
import { RightPanel } from "@/components/RightPanel";

export function Home() {
  const [activeChatId, setActiveChatId] = useState<number | null>(null);

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden">
      <Sidebar activeChatId={activeChatId} onSelectChat={setActiveChatId} />
      <ChatArea chatId={activeChatId} />
      {/* Right panel only visible when a chat is active */}
      {activeChatId !== null && <RightPanel chatId={activeChatId} />}
    </div>
  );
}

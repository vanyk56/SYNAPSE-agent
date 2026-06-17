import { useState, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getListMessagesQueryKey, getListChatsQueryKey } from '@workspace/api-client-react';

export function useStreamChat(chatId: number | null, onFilesCreated?: () => void) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamContent, setStreamContent] = useState('');
  const [streamStatus, setStreamStatus] = useState<string | null>(null);
  const [lastFullContent, setLastFullContent] = useState<string | null>(null);
  const contentRef = useRef('');
  const queryClient = useQueryClient();

  const streamMessage = useCallback(async (content: string, images?: string[]) => {
    if (!chatId) return;
    setIsStreaming(true);
    setStreamContent('');
    setStreamStatus('Думаю...');
    setLastFullContent(null);
    contentRef.current = '';

    try {
      const response = await fetch(`/api/chats/${chatId}/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, images: images?.length ? images : undefined })
      });

      if (!response.body) throw new Error('No response body');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (!raw || raw === '[DONE]') continue;

          try {
            const event = JSON.parse(raw);

            if (event.type === 'chunk' && event.content) {
              contentRef.current += event.content;
              setStreamContent(contentRef.current);
            } else if (event.type === 'status' && event.status) {
              setStreamStatus(event.status);
            } else if (event.type === 'model') {
              // model sync — handled via query invalidation
            } else if (event.type === 'title') {
              // Chat was auto-renamed — refresh sidebar immediately
              queryClient.invalidateQueries({ queryKey: getListChatsQueryKey() });
            } else if (event.type === 'files_created') {
              // Server created files — trigger file panel refresh
              onFilesCreated?.();
            } else if (event.type === 'done') {
              setLastFullContent(contentRef.current);
              setIsStreaming(false);
              setStreamStatus(null);
              setStreamContent('');
              queryClient.invalidateQueries({ queryKey: getListMessagesQueryKey(chatId) });
              queryClient.invalidateQueries({ queryKey: getListChatsQueryKey() });
            } else if (event.type === 'error') {
              setIsStreaming(false);
              setStreamStatus(null);
              setStreamContent('');
              queryClient.invalidateQueries({ queryKey: getListMessagesQueryKey(chatId) });
              queryClient.invalidateQueries({ queryKey: getListChatsQueryKey() });
            } else if (event.type === 'user_message') {
              queryClient.invalidateQueries({ queryKey: getListMessagesQueryKey(chatId) });
            }
          } catch { /* ignore parse errors */ }
        }
      }
    } catch {
      setIsStreaming(false);
      setStreamStatus(null);
      setStreamContent('');
    }
  }, [chatId, queryClient, onFilesCreated]);

  return { isStreaming, streamContent, streamStatus, streamMessage, lastFullContent };
}

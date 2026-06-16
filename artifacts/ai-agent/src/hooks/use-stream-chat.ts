import { useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getListMessagesQueryKey, getListChatsQueryKey } from '@workspace/api-client-react';

export function useStreamChat(chatId: number | null) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamContent, setStreamContent] = useState('');
  const [streamStatus, setStreamStatus] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const streamMessage = useCallback(async (content: string) => {
    if (!chatId) return;
    setIsStreaming(true);
    setStreamContent('');
    setStreamStatus('Thinking...');

    try {
      const response = await fetch(`/api/chats/${chatId}/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content })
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
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line);
            if (event.type === 'chunk' && event.content) {
              setStreamContent(prev => prev + event.content);
            } else if (event.type === 'status' && event.status) {
              setStreamStatus(event.status);
            } else if (event.type === 'done') {
              setIsStreaming(false);
              setStreamStatus(null);
              queryClient.invalidateQueries({ queryKey: getListMessagesQueryKey(chatId) });
              queryClient.invalidateQueries({ queryKey: getListChatsQueryKey() });
            } else if (event.type === 'error') {
              setIsStreaming(false);
              setStreamStatus(null);
              console.error(event.content);
            }
          } catch (e) {
            console.error('Error parsing event', e);
          }
        }
      }
    } catch (error) {
      console.error('Stream error:', error);
      setIsStreaming(false);
      setStreamStatus(null);
    }
  }, [chatId, queryClient]);

  return { isStreaming, streamContent, streamStatus, streamMessage };
}

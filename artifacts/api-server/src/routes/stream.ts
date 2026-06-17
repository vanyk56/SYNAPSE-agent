import { Router } from "express";
import { db, chatsTable, messagesTable, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import path from "path";
import fs from "fs/promises";

const router = Router();

const WORKSPACE_ROOT = process.env.WORKSPACE_ROOT || "/home/runner/workspace";

const AGENT_SYSTEM_PROMPT = `You are SYNAPSE AGENT — an expert AI coding agent. You have the ability to create files and run commands in the user's workspace.

IMPORTANT: When creating files, ALWAYS use this EXACT format with complete file contents:
<create_file path="filename.ext">
complete file contents here
</create_file>

When you want to suggest running a terminal command, use:
<run_command>
command here
</run_command>

Rules:
- Always write complete, working file contents inside <create_file> tags — never truncate or use placeholders
- Files are saved to the chat workspace directory automatically
- Explain what you're doing step by step before and after creating files
- Use markdown code blocks (\`\`\`lang) for displaying code snippets in your explanation
- Be concise but thorough`;

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

async function getApiKey(): Promise<string | null> {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  try {
    const rows = await db.select().from(settingsTable).where(eq(settingsTable.key, "openrouter_key"));
    return rows[0]?.value || null;
  } catch {
    return null;
  }
}

function safePath(p: string, chatRoot: string): string {
  // If absolute — resolve as-is; if relative — resolve relative to chatRoot
  const resolved = path.isAbsolute(p) ? path.resolve(p) : path.resolve(chatRoot, p);
  // Allow writes anywhere inside workspace root
  if (!resolved.startsWith(path.resolve(WORKSPACE_ROOT))) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

router.post("/chats/:id/stream", async (req, res) => {
  const chatId = parseInt(req.params.id);
  const { content } = req.body;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.flushHeaders();

  const send = (data: object) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const [chat] = await db.select().from(chatsTable).where(eq(chatsTable.id, chatId));
    if (!chat) {
      send({ type: "error", content: "Чат не найден" });
      res.end();
      return;
    }

    // Chat-specific workspace directory
    const chatRoot = path.join(WORKSPACE_ROOT, "chat-workspaces", `chat-${chatId}`);

    const [userMsg] = await db.insert(messagesTable).values({
      chatId,
      role: "user",
      content,
      tokensUsed: estimateTokens(content),
    }).returning();

    send({ type: "user_message", message: { ...userMsg, createdAt: userMsg.createdAt.toISOString() } });

    const history = await db.select().from(messagesTable)
      .where(eq(messagesTable.chatId, chatId))
      .orderBy(messagesTable.createdAt);

    const apiKey = await getApiKey();
    if (!apiKey) {
      const errContent = "Токен OpenRouter API не настроен. Пожалуйста, добавь ключ в Настройках (кнопка внизу боковой панели).";
      const [assistantMsg] = await db.insert(messagesTable).values({
        chatId,
        role: "assistant",
        content: errContent,
        tokensUsed: 0,
        status: "error",
      }).returning();
      send({ type: "chunk", content: errContent });
      send({ type: "done", tokens: 0, message: { ...assistantMsg, createdAt: assistantMsg.createdAt.toISOString() } });
      res.end();
      return;
    }

    send({ type: "status", status: "Думаю..." });

    const modelRow = await db.select().from(settingsTable).where(eq(settingsTable.key, "default_model"));
    const activeModel = modelRow[0]?.value || "anthropic/claude-3.5-sonnet";

    if (chat.model !== activeModel) {
      await db.update(chatsTable).set({ model: activeModel }).where(eq(chatsTable.id, chatId));
    }
    send({ type: "model", model: activeModel });

    const messages = [
      { role: "system", content: AGENT_SYSTEM_PROMPT },
      ...history.map(m => ({ role: m.role, content: m.content })),
    ];

    send({ type: "status", status: "Подключаюсь к AI..." });

    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://synapse-agent.replit.app",
        "X-Title": "SYNAPSE AGENT",
      },
      body: JSON.stringify({
        model: activeModel,
        messages,
        stream: true,
        max_tokens: 8192,
      }),
    });

    if (!response.ok || !response.body) {
      const errText = await response.text();
      send({ type: "error", content: `Ошибка OpenRouter: ${response.status} ${errText}` });
      res.end();
      return;
    }

    let fullContent = "";
    let tokenCount = 0;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let writingFile = false;

    send({ type: "status", status: "Генерирую ответ..." });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (!data || data === "[DONE]") continue;

        try {
          const parsed = JSON.parse(data) as {
            choices?: { delta?: { content?: string }; finish_reason?: string }[];
            usage?: { total_tokens?: number };
          };

          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullContent += delta;
            tokenCount += estimateTokens(delta);

            // Send intermediate status updates
            const inFileNow = fullContent.includes("<create_file") && !fullContent.includes("</create_file>");
            if (inFileNow && !writingFile) {
              writingFile = true;
              send({ type: "status", status: "Пишу код файла..." });
            } else if (!inFileNow && writingFile && fullContent.includes("</create_file>")) {
              writingFile = false;
              send({ type: "status", status: "Файл готов ✓" });
            } else if (fullContent.includes("<run_command>") && !fullContent.includes("</run_command>")) {
              send({ type: "status", status: "Подготавливаю команду..." });
            }

            send({ type: "chunk", content: delta });
          }

          if (parsed.usage?.total_tokens) {
            tokenCount = parsed.usage.total_tokens;
          }
        } catch { /* ignore malformed chunks */ }
      }
    }

    // Auto-create files on the server side immediately after streaming
    const fileRe = /<create_file\s+path="([^"]+)">([\s\S]*?)<\/create_file>/g;
    let fm;
    const createdFiles: string[] = [];
    while ((fm = fileRe.exec(fullContent)) !== null) {
      const [, filePath, fileContent] = fm;
      try {
        const fullFilePath = safePath(filePath, chatRoot);
        await fs.mkdir(path.dirname(fullFilePath), { recursive: true });
        await fs.writeFile(fullFilePath, fileContent, "utf-8");
        createdFiles.push(filePath);
      } catch (err) {
        req.log.error({ err, filePath }, "Failed to auto-create file");
      }
    }

    if (createdFiles.length > 0) {
      send({ type: "status", status: `Создано файлов: ${createdFiles.length}` });
      send({ type: "files_created", files: createdFiles });
    }

    const [assistantMsg] = await db.insert(messagesTable).values({
      chatId,
      role: "assistant",
      content: fullContent,
      tokensUsed: tokenCount,
      status: "done",
    }).returning();

    await db.update(chatsTable).set({ updatedAt: new Date() }).where(eq(chatsTable.id, chatId));

    send({ type: "done", tokens: tokenCount, message: { ...assistantMsg, createdAt: assistantMsg.createdAt.toISOString() } });
    res.end();
  } catch (err: unknown) {
    req.log.error(err);
    send({ type: "error", content: err instanceof Error ? err.message : "Ошибка стриминга" });
    res.end();
  }
});

export default router;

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
  const resolved = path.isAbsolute(p) ? path.resolve(p) : path.resolve(chatRoot, p);
  if (!resolved.startsWith(path.resolve(WORKSPACE_ROOT))) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

/** Generate a short 4-6 word title from the user's first message using a cheap, fast model */
async function generateTitle(userMessage: string, apiKey: string): Promise<string | null> {
  try {
    const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://synapse-agent.replit.app",
        "X-Title": "SYNAPSE AGENT",
      },
      body: JSON.stringify({
        model: "google/gemini-2.0-flash-001",
        messages: [
          {
            role: "user",
            content: `Create a short 3-5 word title in Russian for a chat that starts with this message. Reply with ONLY the title, no quotes, no punctuation at the end:\n\n"${userMessage.slice(0, 300)}"`,
          },
        ],
        max_tokens: 20,
        stream: false,
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json() as { choices?: { message?: { content?: string } }[] };
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (!raw) return null;
    // Clean quotes/punctuation and cap at 60 chars
    return raw.replace(/^["'«»]|["'«»]$/g, "").trim().slice(0, 60) || null;
  } catch {
    return null;
  }
}

router.post("/chats/:id/stream", async (req, res) => {
  const chatId = parseInt(req.params.id);
  const { content, images } = req.body as { content: string; images?: string[] };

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

    const chatRoot = path.join(WORKSPACE_ROOT, "chat-workspaces", `chat-${chatId}`);

    // Fetch API key early so we can use it for title generation too
    const apiKey = await getApiKey();

    const [userMsg] = await db.insert(messagesTable).values({
      chatId,
      role: "user",
      content,
      tokensUsed: estimateTokens(content),
    }).returning();

    send({ type: "user_message", message: { ...userMsg, createdAt: userMsg.createdAt.toISOString() } });

    // Auto-title: fire off in background if this is the first message
    const isDefaultTitle = chat.title === "Новый чат" || chat.title === "New Chat";
    if (isDefaultTitle && apiKey) {
      generateTitle(content, apiKey).then(title => {
        if (!title) return;
        return db.update(chatsTable)
          .set({ title })
          .where(eq(chatsTable.id, chatId))
          .then(() => {
            // Send title update as SSE event so sidebar refreshes immediately
            try { send({ type: "title", title }); } catch { /* stream may be closed */ }
          });
      }).catch(() => {});
    }

    if (!apiKey) {
      const errContent = "Токен OpenRouter API не настроен. Пожалуйста, добавь ключ в Настройках (кнопка внизу боковой панели).";
      const [assistantMsg] = await db.insert(messagesTable).values({
        chatId, role: "assistant", content: errContent, tokensUsed: 0, status: "error",
      }).returning();
      send({ type: "chunk", content: errContent });
      send({ type: "done", tokens: 0, message: { ...assistantMsg, createdAt: assistantMsg.createdAt.toISOString() } });
      res.end();
      return;
    }

    send({ type: "status", status: "Думаю..." });

    const history = await db.select().from(messagesTable)
      .where(eq(messagesTable.chatId, chatId))
      .orderBy(messagesTable.createdAt);

    const modelRow = await db.select().from(settingsTable).where(eq(settingsTable.key, "default_model"));
    const activeModel = modelRow[0]?.value || "anthropic/claude-3.5-sonnet";

    if (chat.model !== activeModel) {
      await db.update(chatsTable).set({ model: activeModel }).where(eq(chatsTable.id, chatId));
    }
    send({ type: "model", model: activeModel });

    // Build multimodal user content for the CURRENT message if images are attached
    type TextPart = { type: "text"; text: string };
    type ImagePart = { type: "image_url"; image_url: { url: string } };
    type MsgContent = string | (TextPart | ImagePart)[];

    const currentUserContent: MsgContent = (images && images.length > 0)
      ? [
          ...images.map((url): ImagePart => ({ type: "image_url", image_url: { url } })),
          { type: "text", text: content },
        ]
      : content;

    // All prior messages use plain text (already stored in DB as text)
    const priorHistory = history.slice(0, -1); // exclude the just-inserted user msg
    const messages: { role: string; content: MsgContent }[] = [
      { role: "system", content: AGENT_SYSTEM_PROMPT },
      ...priorHistory.map(m => ({ role: m.role, content: m.content })),
      { role: "user", content: currentUserContent },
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

    // Auto-create files on the server side after streaming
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
      chatId, role: "assistant", content: fullContent, tokensUsed: tokenCount, status: "done",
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

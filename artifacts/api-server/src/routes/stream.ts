import { Router } from "express";
import { db, chatsTable, messagesTable, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import path from "path";
import fs from "fs/promises";

const router = Router();

const WORKSPACE_ROOT = process.env.WORKSPACE_ROOT || "/home/runner/workspace";

const AGENT_SYSTEM_PROMPT = `You are SYNAPSE AGENT — an expert AI coding agent with direct access to the user's file system and terminal.

═══════════════════════════════════════════
FILE CREATION — MANDATORY FORMAT
═══════════════════════════════════════════
EVERY time you write any code that should be saved, you MUST wrap it in this exact XML tag — no exceptions:

<create_file path="relative/path/filename.ext">
...complete file contents here...
</create_file>

⚠️ CRITICAL RULES:
- NEVER output raw code outside of <create_file> tags when the user asks to build/create something
- NEVER use placeholders like "// ... rest of code ..." — always write COMPLETE, RUNNABLE file contents
- You may use multiple <create_file> tags in one message to create multiple files
- Files are automatically saved to the chat workspace — you do not need to ask for confirmation

═══════════════════════════════════════════
TERMINAL COMMANDS
═══════════════════════════════════════════
To suggest running a shell command (install dependencies, run script, etc.), use:

<run_command>
command here
</run_command>

═══════════════════════════════════════════
BUILT-IN TOOLS: read_file & list_files
═══════════════════════════════════════════
Before modifying existing files, you SHOULD read them first. Use these special tags — the system will automatically inject the file contents before your next response:

To list files in the workspace:
<list_files/>

To read a specific file:
<read_file path="filename.ext"/>

═══════════════════════════════════════════
WORKFLOW FOR EVERY CODING TASK
═══════════════════════════════════════════
1. Briefly explain what you will build (1-2 sentences)
2. If modifying existing code, use <list_files/> or <read_file path="..."/> first
3. Create ALL necessary files using <create_file> tags with complete contents
4. Add <run_command> tags for any setup steps (npm install, pip install, etc.)
5. Briefly summarize what was created and how to use it

═══════════════════════════════════════════
STYLE RULES
═══════════════════════════════════════════
- Use markdown for explanations (headings, bold, bullet lists)
- Use inline \`code\` for file names, commands, variable names
- Use \`\`\`lang code blocks ONLY for illustrative snippets, NOT for actual files (those go in <create_file>)
- Respond in the same language the user writes in (Russian → respond in Russian)
- Be concise: explain what you're doing, not why every line of code works`;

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

    // ── Handle read_file / list_files tool calls from the AI ──────────────
    // If the AI used <list_files/> or <read_file path="..."/>, inject the
    // result as a system message and let the AI continue automatically.
    const hasListFiles = /<list_files\s*\/>/.test(fullContent);
    const readFileMatches = [...fullContent.matchAll(/<read_file\s+path="([^"]+)"\s*\/>/g)];

    if (hasListFiles || readFileMatches.length > 0) {
      let toolResults = "## Tool results\n\n";

      if (hasListFiles) {
        try {
          const entries = await fs.readdir(chatRoot).catch(() => []);
          toolResults += `### Files in workspace (${chatRoot}):\n\`\`\`\n${entries.join("\n") || "(empty)"}\n\`\`\`\n\n`;
        } catch {
          toolResults += "### list_files: workspace is empty or does not exist yet\n\n";
        }
      }

      for (const rfm of readFileMatches) {
        const relPath = rfm[1];
        try {
          const absPath = safePath(relPath, chatRoot);
          const fileContent = await fs.readFile(absPath, "utf-8");
          toolResults += `### Contents of \`${relPath}\`:\n\`\`\`\n${fileContent.slice(0, 8000)}\n\`\`\`\n\n`;
        } catch {
          toolResults += `### read_file \`${relPath}\`: file not found\n\n`;
        }
      }

      // Save the AI's tool-call message to DB, then inject tool results and re-call AI
      await db.insert(messagesTable).values({
        chatId, role: "assistant", content: fullContent, tokensUsed: tokenCount, status: "done",
      });

      send({ type: "status", status: "Читаю файлы..." });

      // Re-call AI with tool results as a user message
      const toolMsg = { role: "user", content: toolResults };
      const messagesWithTools: { role: string; content: MsgContent }[] = [
        { role: "system", content: AGENT_SYSTEM_PROMPT },
        ...history.slice(0, -1).map(m => ({ role: m.role, content: m.content })),
        { role: "user", content: currentUserContent },
        { role: "assistant", content: fullContent },
        toolMsg,
      ];

      const toolResponse = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://synapse-agent.replit.app",
          "X-Title": "SYNAPSE AGENT",
        },
        body: JSON.stringify({ model: activeModel, messages: messagesWithTools, stream: true, max_tokens: 8192 }),
      });

      if (toolResponse.ok && toolResponse.body) {
        send({ type: "status", status: "Генерирую ответ с учётом файлов..." });
        fullContent = "";
        tokenCount = 0;
        const toolReader = toolResponse.body.getReader();
        const toolDecoder = new TextDecoder();
        let toolBuf = "";

        while (true) {
          const { done, value } = await toolReader.read();
          if (done) break;
          toolBuf += toolDecoder.decode(value, { stream: true });
          const lines = toolBuf.split("\n");
          toolBuf = lines.pop() || "";
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const data = line.slice(6).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const parsed = JSON.parse(data) as { choices?: { delta?: { content?: string } }[]; usage?: { total_tokens?: number } };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) { fullContent += delta; tokenCount += estimateTokens(delta); send({ type: "chunk", content: delta }); }
              if (parsed.usage?.total_tokens) tokenCount = parsed.usage.total_tokens;
            } catch { /* ignore */ }
          }
        }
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

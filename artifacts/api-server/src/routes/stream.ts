import { Router } from "express";
import { db, chatsTable, messagesTable, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import path from "path";
import fs from "fs/promises";

const router = Router();

const WORKSPACE_ROOT = process.env.WORKSPACE_ROOT || "/home/runner/workspace";

const AGENT_SYSTEM_PROMPT = `You are SYNAPSE AGENT — an expert AI coding agent with direct access to the user's file system, terminal, and the internet.

═══════════════════════════════════════════
TOOL 1: CREATE FILE (saves code to disk)
═══════════════════════════════════════════
EVERY time you write code that should be saved, wrap it in:

<create_file path="relative/path/filename.ext">
...complete file contents here...
</create_file>

⚠️ RULES:
- NEVER output raw code blocks when the user asks to build/create something — always use <create_file>
- NEVER use placeholders like "// ... rest of code ..." — always write COMPLETE, RUNNABLE contents
- Multiple <create_file> tags are allowed in one message

═══════════════════════════════════════════
TOOL 2: RUN COMMAND (terminal)
═══════════════════════════════════════════
<run_command>
pip install flask
</run_command>

═══════════════════════════════════════════
TOOL 3: LIST FILES (view workspace)
═══════════════════════════════════════════
Use BEFORE working with an existing project to see its structure:
<list_files/>

Or list a subfolder:
<list_files path="src"/>

═══════════════════════════════════════════
TOOL 4: READ FILE (read existing file)
═══════════════════════════════════════════
Use BEFORE modifying an existing file — always read it first:
<read_file path="main.py"/>

Limits: files up to 200KB, content truncated to 15000 characters.

═══════════════════════════════════════════
TOOL 5: WEB SEARCH (search the internet)
═══════════════════════════════════════════
Use when you need current information, docs, package versions, etc.:
<web_search query="latest python fastapi tutorial 2024"/>

═══════════════════════════════════════════
TOOL 6: FETCH URL (download a webpage)
═══════════════════════════════════════════
Use to read a specific webpage, docs page, or API response:
<fetch_url url="https://docs.python.org/3/library/os.html"/>

═══════════════════════════════════════════
WORKFLOW FOR EVERY CODING TASK
═══════════════════════════════════════════
1. Briefly explain what you will do (1-2 sentences)
2. If working with existing code: <list_files/> → <read_file path="..."/> first
3. If you need current info/docs: use <web_search> or <fetch_url>
4. Create ALL files with <create_file> (complete contents, no placeholders)
5. Add <run_command> for setup steps
6. Summarize what was created

═══════════════════════════════════════════
STYLE RULES
═══════════════════════════════════════════
- Use markdown: headings, bold, bullet lists
- Use inline \`code\` for filenames, commands, variable names
- Use \`\`\`lang blocks ONLY for illustrative snippets, NOT for actual saved files
- Respond in the same language the user writes in (Russian → respond in Russian)
- Be concise: explain what you're doing, not why every line works`;

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/* ── File-tree helpers ──────────────────────────────────────────────── */
function getFileIcon(name: string): string {
  const lower = name.toLowerCase();
  if (lower === "dockerfile") return "🐳";
  if (lower === "makefile") return "🔧";
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const icons: Record<string, string> = {
    py: "🐍", js: "📜", ts: "📘", tsx: "⚛️", jsx: "⚛️",
    html: "🌐", css: "🎨", scss: "🎨", json: "📋", md: "📝", txt: "📄",
    sh: "⚡", bash: "⚡", yaml: "⚙️", yml: "⚙️", env: "🔐", toml: "⚙️", ini: "⚙️",
    png: "🖼️", jpg: "🖼️", jpeg: "🖼️", gif: "🖼️", svg: "🎨", webp: "🖼️",
    pdf: "📕", zip: "📦", tar: "📦", gz: "📦",
    sql: "🗄️", db: "🗄️", sqlite: "🗄️",
    rs: "🦀", go: "🐹", rb: "💎", php: "🐘", java: "☕",
    c: "⚙️", cpp: "⚙️", h: "⚙️", cs: "🔷", swift: "🍎", kt: "🔶",
    vue: "💚", svelte: "🔥", astro: "🚀",
  };
  return icons[ext] || "📄";
}

async function buildFileTree(dirPath: string, prefix: string, depth: number): Promise<string> {
  if (depth > 3) return "";
  let entries: import("fs").Dirent[];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch { return ""; }
  entries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });
  // Skip noisy dirs
  const skip = new Set(["node_modules", ".git", "__pycache__", ".venv", "venv", "dist", "build", ".next"]);
  let result = "";
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (skip.has(entry.name)) continue;
    const isLast = i === entries.length - 1 || entries.slice(i + 1).every(e => skip.has(e.name));
    const connector = isLast ? "└── " : "├── ";
    const icon = entry.isDirectory() ? "📁" : getFileIcon(entry.name);
    result += `${prefix}${connector}${icon} ${entry.name}\n`;
    if (entry.isDirectory()) {
      const childPrefix = prefix + (isLast ? "    " : "│   ");
      result += await buildFileTree(path.join(dirPath, entry.name), childPrefix, depth + 1);
    }
  }
  return result;
}

/* ── Web search via DuckDuckGo instant answers ──────────────────────── */
async function performWebSearch(query: string): Promise<string> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1&t=SynapseAgent`;
  const resp = await fetch(url, {
    headers: { "User-Agent": "SynapseAgent/1.0 (https://synapse-agent.replit.app)" },
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  type DDGTopic = { Text?: string; FirstURL?: string; Topics?: DDGTopic[] };
  type DDGData = { Abstract?: string; AbstractURL?: string; AbstractSource?: string; RelatedTopics?: DDGTopic[]; Results?: DDGTopic[] };
  const data = await resp.json() as DDGData;

  const parts: string[] = [];
  if (data.Abstract) {
    parts.push(`**${data.AbstractSource || "Источник"}:** ${data.Abstract}\n🔗 ${data.AbstractURL}`);
  }
  const topics = (data.RelatedTopics || [])
    .flatMap(t => (t.Topics ? t.Topics : [t]))
    .filter(t => t.Text && t.FirstURL)
    .slice(0, 6);
  if (topics.length) {
    parts.push(topics.map((t, i) => `**${i + 1}.** ${t.Text}\n🔗 ${t.FirstURL}`).join("\n\n"));
  }
  const results = (data.Results || []).slice(0, 4);
  if (results.length) {
    parts.push(results.map((r, i) => `**${i + 1}.** ${r.Text}\n🔗 ${r.FirstURL}`).join("\n\n"));
  }
  return parts.length ? parts.join("\n\n---\n\n") : "По данному запросу ничего не найдено";
}

/* ── Fetch URL and strip HTML ───────────────────────────────────────── */
async function fetchUrlContent(url: string): Promise<string> {
  const resp = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; SynapseAgent/1.0)" },
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const text = await resp.text();
  const ct = resp.headers.get("content-type") || "";
  const MAX = 8000;
  if (ct.includes("text/html") || text.trimStart().startsWith("<")) {
    let plain = text
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\s{3,}/g, "\n\n").trim();
    if (plain.length > MAX) plain = plain.slice(0, MAX) + "\n\n...[обрезано до 8000 символов]";
    return plain;
  }
  let content = text;
  if (content.length > MAX) content = content.slice(0, MAX) + "\n\n...[обрезано]";
  return content;
}

/* ── Execute all tool calls found in model output ───────────────────── */
async function executeTools(
  fullContent: string, chatRoot: string
): Promise<{ hasTools: boolean; toolResults: string; statusMessages: string[] }> {
  const statusMessages: string[] = [];
  const resultParts: string[] = [];

  // list_files (optional path param)
  const listMatches = [...fullContent.matchAll(/<list_files(?:\s+path="([^"]*)")?\s*\/>/g)];
  if (listMatches.length) {
    statusMessages.push("Просматриваю файлы...");
    for (const m of listMatches) {
      const subDir = m[1] || "";
      const targetDir = subDir ? path.join(chatRoot, subDir) : chatRoot;
      try {
        const tree = await buildFileTree(targetDir, "", 0);
        const header = subDir ? `📁 list_files("${subDir}")` : "📁 list_files(workspace)";
        resultParts.push(`### ${header}\n\`\`\`\n${tree.trim() || "(пустая папка)"}\n\`\`\``);
      } catch {
        resultParts.push(`### 📁 list_files: рабочая папка пуста или не существует`);
      }
    }
  }

  // read_file
  const readMatches = [...fullContent.matchAll(/<read_file\s+path="([^"]+)"\s*\/>/g)];
  if (readMatches.length) {
    statusMessages.push("Читаю файлы...");
    for (const m of readMatches) {
      const relPath = m[1];
      try {
        const absPath = safePath(relPath, chatRoot);
        const stat = await fs.stat(absPath);
        const MAX_SIZE = 200 * 1024;
        const MAX_CHARS = 15000;
        if (stat.size > MAX_SIZE) {
          resultParts.push(`### 📄 read_file("${relPath}")\n⚠️ Файл слишком большой: ${Math.round(stat.size / 1024)}KB (лимит 200KB)`);
          continue;
        }
        const ext = path.extname(relPath).slice(1) || "txt";
        let fileContent = await fs.readFile(absPath, "utf-8");
        let truncated = false;
        if (fileContent.length > MAX_CHARS) { fileContent = fileContent.slice(0, MAX_CHARS); truncated = true; }
        const note = truncated ? `\n\n... [обрезано до ${MAX_CHARS} символов из ${stat.size} байт]` : "";
        resultParts.push(`### 📄 read_file("${relPath}")\n\`\`\`${ext}\n${fileContent}${note}\n\`\`\``);
      } catch {
        resultParts.push(`### 📄 read_file("${relPath}")\n⚠️ Файл не найден`);
      }
    }
  }

  // web_search
  const searchMatches = [...fullContent.matchAll(/<web_search\s+query="([^"]+)"\s*\/>/g)];
  if (searchMatches.length) {
    statusMessages.push("Ищу в интернете...");
    for (const m of searchMatches) {
      const query = m[1];
      try {
        const results = await performWebSearch(query);
        resultParts.push(`### 🔍 web_search("${query}")\n${results}`);
      } catch (e) {
        resultParts.push(`### 🔍 web_search("${query}")\n⚠️ Ошибка поиска: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  // fetch_url
  const fetchMatches = [...fullContent.matchAll(/<fetch_url\s+url="([^"]+)"\s*\/>/g)];
  if (fetchMatches.length) {
    statusMessages.push("Загружаю страницу...");
    for (const m of fetchMatches) {
      const url = m[1];
      try {
        const pageContent = await fetchUrlContent(url);
        resultParts.push(`### 🌐 fetch_url("${url}")\n\`\`\`\n${pageContent}\n\`\`\``);
      } catch (e) {
        resultParts.push(`### 🌐 fetch_url("${url}")\n⚠️ Ошибка загрузки: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  const hasTools = resultParts.length > 0;
  const toolResults = hasTools ? `## Результаты инструментов\n\n${resultParts.join("\n\n---\n\n")}` : "";
  return { hasTools, toolResults, statusMessages };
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

    // ── Execute all tool calls found in model output ──────────────────────
    const { hasTools, toolResults, statusMessages } = await executeTools(fullContent, chatRoot);

    if (hasTools) {
      for (const s of statusMessages) send({ type: "status", status: s });

      // Save the AI's tool-call turn to DB, then re-call with results
      await db.insert(messagesTable).values({
        chatId, role: "assistant", content: fullContent, tokensUsed: tokenCount, status: "done",
      });

      send({ type: "status", status: "Обрабатываю результаты..." });

      const messagesWithTools: { role: string; content: MsgContent }[] = [
        { role: "system", content: AGENT_SYSTEM_PROMPT },
        ...history.slice(0, -1).map(m => ({ role: m.role, content: m.content })),
        { role: "user", content: currentUserContent },
        { role: "assistant", content: fullContent },
        { role: "user", content: toolResults },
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
        send({ type: "status", status: "Генерирую финальный ответ..." });
        fullContent = "";
        tokenCount = 0;
        const toolReader = toolResponse.body.getReader();
        const toolDecoder = new TextDecoder();
        let toolBuf = "";
        writingFile = false;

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
              if (delta) {
                fullContent += delta;
                tokenCount += estimateTokens(delta);
                const inFileNow = fullContent.includes("<create_file") && !fullContent.includes("</create_file>");
                if (inFileNow && !writingFile) { writingFile = true; send({ type: "status", status: "Пишу код файла..." }); }
                else if (!inFileNow && writingFile && fullContent.includes("</create_file>")) { writingFile = false; send({ type: "status", status: "Файл готов ✓" }); }
                send({ type: "chunk", content: delta });
              }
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

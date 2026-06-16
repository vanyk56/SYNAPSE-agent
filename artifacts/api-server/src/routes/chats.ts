import { Router } from "express";
import { db, chatsTable, messagesTable } from "@workspace/db";
import { eq, desc, sql } from "drizzle-orm";

const router = Router();

router.get("/chats", async (req, res) => {
  try {
    const chats = await db
      .select({
        id: chatsTable.id,
        title: chatsTable.title,
        model: chatsTable.model,
        createdAt: chatsTable.createdAt,
        updatedAt: chatsTable.updatedAt,
        messageCount: sql<number>`cast(count(${messagesTable.id}) as int)`,
        totalTokens: sql<number>`cast(coalesce(sum(${messagesTable.tokensUsed}), 0) as int)`,
      })
      .from(chatsTable)
      .leftJoin(messagesTable, eq(messagesTable.chatId, chatsTable.id))
      .groupBy(chatsTable.id)
      .orderBy(desc(chatsTable.updatedAt));

    res.json(chats.map(c => ({
      ...c,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })));
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Failed to list chats" });
  }
});

router.post("/chats", async (req, res) => {
  try {
    const { title, model } = req.body;
    const [chat] = await db.insert(chatsTable).values({
      title: title || "New Chat",
      model: model || "anthropic/claude-3.5-sonnet",
    }).returning();

    res.status(201).json({
      ...chat,
      createdAt: chat.createdAt.toISOString(),
      updatedAt: chat.updatedAt.toISOString(),
      messageCount: 0,
      totalTokens: 0,
    });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Failed to create chat" });
  }
});

router.get("/chats/:id", async (req, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id);
    const [chat] = await db
      .select({
        id: chatsTable.id,
        title: chatsTable.title,
        model: chatsTable.model,
        createdAt: chatsTable.createdAt,
        updatedAt: chatsTable.updatedAt,
        messageCount: sql<number>`cast(count(${messagesTable.id}) as int)`,
        totalTokens: sql<number>`cast(coalesce(sum(${messagesTable.tokensUsed}), 0) as int)`,
      })
      .from(chatsTable)
      .leftJoin(messagesTable, eq(messagesTable.chatId, chatsTable.id))
      .where(eq(chatsTable.id, id))
      .groupBy(chatsTable.id);

    if (!chat) { res.status(404).json({ error: "Chat not found" }); return; }
    res.json({
      ...chat,
      createdAt: chat.createdAt.toISOString(),
      updatedAt: chat.updatedAt.toISOString(),
    });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Failed to get chat" });
  }
});

router.patch("/chats/:id", async (req, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id);
    const { title, model } = req.body;
    const [chat] = await db.update(chatsTable)
      .set({ ...(title && { title }), ...(model && { model }), updatedAt: new Date() })
      .where(eq(chatsTable.id, id))
      .returning();
    if (!chat) { res.status(404).json({ error: "Chat not found" }); return; }
    res.json({
      ...chat,
      createdAt: chat.createdAt.toISOString(),
      updatedAt: chat.updatedAt.toISOString(),
      messageCount: 0,
      totalTokens: 0,
    });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Failed to update chat" });
  }
});

router.delete("/chats/:id", async (req, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id);
    const deleted = await db.delete(chatsTable).where(eq(chatsTable.id, id)).returning();
    if (!deleted.length) { res.status(404).json({ error: "Chat not found" }); return; }
    res.status(204).send();
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Failed to delete chat" });
  }
});

router.get("/chats/:id/messages", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const messages = await db.select().from(messagesTable)
      .where(eq(messagesTable.chatId, id))
      .orderBy(messagesTable.createdAt);
    res.json(messages.map(m => ({ ...m, createdAt: m.createdAt.toISOString() })));
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Failed to list messages" });
  }
});

router.post("/chats/:id/send", async (req, res): Promise<void> => {
  try {
    const chatId = parseInt(req.params.id);
    const { content } = req.body;

    const [userMsg] = await db.insert(messagesTable).values({
      chatId,
      role: "user",
      content,
      tokensUsed: 0,
    }).returning();

    const history = await db.select().from(messagesTable)
      .where(eq(messagesTable.chatId, chatId))
      .orderBy(messagesTable.createdAt);

    const [chat] = await db.select().from(chatsTable).where(eq(chatsTable.id, chatId));

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      const [assistantMsg] = await db.insert(messagesTable).values({
        chatId,
        role: "assistant",
        content: "OPENROUTER_API_KEY is not configured. Please add it in environment secrets.",
        tokensUsed: 0,
        status: "error",
      }).returning();
      res.json({
        userMessage: { ...userMsg, createdAt: userMsg.createdAt.toISOString() },
        assistantMessage: { ...assistantMsg, createdAt: assistantMsg.createdAt.toISOString() },
      });
    }

    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: chat?.model || "anthropic/claude-3.5-sonnet",
        messages: history.map(m => ({ role: m.role, content: m.content })),
      }),
    });

    const data = await response.json() as { choices?: { message: { content: string } }[]; usage?: { total_tokens: number } };
    const assistantContent = data.choices?.[0]?.message?.content || "No response";
    const tokens = data.usage?.total_tokens || 0;

    const [assistantMsg] = await db.insert(messagesTable).values({
      chatId,
      role: "assistant",
      content: assistantContent,
      tokensUsed: tokens,
      status: "done",
    }).returning();

    await db.update(chatsTable).set({ updatedAt: new Date() }).where(eq(chatsTable.id, chatId));

    res.json({
      userMessage: { ...userMsg, createdAt: userMsg.createdAt.toISOString() },
      assistantMessage: { ...assistantMsg, createdAt: assistantMsg.createdAt.toISOString() },
    });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Failed to send message" });
  }
});

export default router;

import { generateText } from "ai";

import { getChatModel } from "./agent/model";
import { initializeDatabase, query, queryOne, execute } from "./db";

export type ChatThreadSummary = {
  id: string;
  title: string | null;
  updatedAt: string;
  createdAt: string;
};

export type ChatThreadDetail = {
  id: string;
  title: string | null;
  uiSnapshot: Record<string, unknown> | null;
  messagesJson: unknown[];
  /** messageId -> rating, for the signed-in user. */
  feedback: Record<string, "up" | "down">;
  updatedAt: string;
  createdAt: string;
};

export async function listThreads(userId: string): Promise<ChatThreadSummary[]> {
  await initializeDatabase();
  const rows = await query<{
    id: string;
    title: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `
      SELECT id, title, created_at, updated_at
      FROM chat_threads
      WHERE user_id = @user_id
      ORDER BY updated_at DESC
      LIMIT 50
    `,
    { user_id: userId },
  );
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createThread(userId: string): Promise<ChatThreadSummary> {
  await initializeDatabase();
  const row = await queryOne<{
    id: string;
    title: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `
      INSERT INTO chat_threads (user_id)
      VALUES (@user_id)
      RETURNING id, title, created_at, updated_at
    `,
    { user_id: userId },
  );
  if (!row) {
    throw new Error("Failed to create thread");
  }
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function deleteThread(userId: string, threadId: string): Promise<boolean> {
  await initializeDatabase();
  const affected = await execute(
    `DELETE FROM chat_threads WHERE id = @id AND user_id = @user_id`,
    { id: threadId, user_id: userId },
  );
  return affected > 0;
}

export async function loadThread(
  userId: string,
  threadId: string,
): Promise<ChatThreadDetail | null> {
  await initializeDatabase();
  const thread = await queryOne<{
    id: string;
    title: string | null;
    ui_snapshot: unknown;
    messages_json: unknown;
    created_at: string;
    updated_at: string;
  }>(
    `
      SELECT id, title, ui_snapshot, messages_json, created_at, updated_at
      FROM chat_threads
      WHERE id = @id AND user_id = @user_id
    `,
    { id: threadId, user_id: userId },
  );
  if (!thread) return null;

  const feedbackRows = await query<{ message_id: string; rating: "up" | "down" }>(
    `SELECT message_id, rating FROM chat_feedback WHERE thread_id = @id AND user_id = @user_id`,
    { id: threadId, user_id: userId },
  );

  return {
    id: thread.id,
    title: thread.title,
    uiSnapshot: (thread.ui_snapshot as Record<string, unknown> | null) ?? null,
    messagesJson: normalizeStoredMessages(Array.isArray(thread.messages_json) ? thread.messages_json : []),
    feedback: Object.fromEntries(feedbackRows.map((row) => [row.message_id, row.rating])),
    createdAt: thread.created_at,
    updatedAt: thread.updated_at,
  };
}

export async function saveThreadSnapshot(
  userId: string,
  threadId: string,
  data: {
    messages: unknown[];
    uiSnapshot?: Record<string, unknown> | null;
  },
): Promise<void> {
  await initializeDatabase();
  const owned = await queryOne<{ id: string }>(
    `
      UPDATE chat_threads
      SET
        messages_json = @messages_json::jsonb,
        ui_snapshot = COALESCE(@ui_snapshot::jsonb, ui_snapshot),
        updated_at = NOW()
      WHERE id = @id AND user_id = @user_id
      RETURNING id
    `,
    {
      id: threadId,
      user_id: userId,
      messages_json: JSON.stringify(data.messages),
      ui_snapshot: data.uiSnapshot === undefined ? null : JSON.stringify(data.uiSnapshot),
    },
  );
  if (!owned) {
    throw new Error("Thread not found or not owned by user");
  }
}

export async function setThreadTitle(
  userId: string,
  threadId: string,
  title: string,
): Promise<void> {
  await initializeDatabase();
  await execute(
    `
      UPDATE chat_threads
      SET title = @title, updated_at = NOW()
      WHERE id = @id AND user_id = @user_id
    `,
    { id: threadId, user_id: userId, title: title.slice(0, 200) },
  );
}

/**
 * Threads saved by the earlier CopilotKit chat hold `{ role, content }` (or GraphQL
 * `TextMessage`) records. Keep their text so old conversations still open; their tool
 * cards cannot be rebuilt and are dropped.
 */
export function normalizeStoredMessages(stored: unknown[]): unknown[] {
  const out: unknown[] = [];
  stored.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") return;
    const message = entry as Record<string, unknown>;
    if (Array.isArray(message.parts)) {
      out.push(message);
      return;
    }
    const role = message.role;
    if (role !== "user" && role !== "assistant") return;
    const content = message.content;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .map((part) => (part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text) : ""))
              .join(" ")
          : "";
    if (!text.trim()) return;
    out.push({
      id: typeof message.id === "string" ? message.id : `legacy-${index}`,
      role,
      parts: [{ type: "text", text: text.trim() }],
    });
  });
  return out;
}

function firstUserText(messages: unknown[]): string | null {
  for (const entry of messages) {
    const message = entry as { role?: string; parts?: Array<{ type?: string; text?: string }> };
    if (message?.role !== "user" || !Array.isArray(message.parts)) continue;
    const text = message.parts
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join(" ")
      .trim();
    if (text) return text;
  }
  return null;
}

/**
 * Save the whole conversation, creating the thread on first save. The client picks the
 * thread id, so a conflict with another user's thread writes nothing.
 */
export async function saveThreadMessages(userId: string, threadId: string, messages: unknown[]): Promise<void> {
  await initializeDatabase();
  const row = await queryOne<{ id: string; title: string | null }>(
    `
      INSERT INTO chat_threads (id, user_id, messages_json)
      VALUES (@id::uuid, @user_id, @messages_json::jsonb)
      ON CONFLICT (id) DO UPDATE
        SET messages_json = EXCLUDED.messages_json, updated_at = NOW()
        WHERE chat_threads.user_id = EXCLUDED.user_id
      RETURNING id, title
    `,
    { id: threadId, user_id: userId, messages_json: JSON.stringify(messages) },
  );
  if (!row || row.title) return;

  const question = firstUserText(messages);
  if (question) {
    await setThreadTitle(userId, threadId, await summarizeThreadTitle(question));
  }
}

export async function setMessageFeedback(
  userId: string,
  threadId: string,
  messageId: string,
  rating: "up" | "down" | null,
  comment?: string,
): Promise<boolean> {
  await initializeDatabase();
  const owned = await queryOne<{ id: string }>(
    `SELECT id FROM chat_threads WHERE id = @id AND user_id = @user_id`,
    { id: threadId, user_id: userId },
  );
  if (!owned) return false;

  if (rating === null) {
    await execute(
      `DELETE FROM chat_feedback WHERE thread_id = @id AND message_id = @message_id AND user_id = @user_id`,
      { id: threadId, message_id: messageId, user_id: userId },
    );
    return true;
  }
  await execute(
    `
      INSERT INTO chat_feedback (thread_id, message_id, user_id, rating, comment)
      VALUES (@id, @message_id, @user_id, @rating, @comment)
      ON CONFLICT (thread_id, message_id, user_id) DO UPDATE
        SET rating = EXCLUDED.rating,
            comment = COALESCE(EXCLUDED.comment, chat_feedback.comment),
            updated_at = NOW()
    `,
    { id: threadId, message_id: messageId, user_id: userId, rating, comment: comment?.trim() || null },
  );
  return true;
}

export async function summarizeThreadTitle(firstUserMessage: string): Promise<string> {
  const trimmed = firstUserMessage.trim().slice(0, 600);
  if (!trimmed) return "New conversation";
  const fallback = trimmed.length > 60 ? `${trimmed.slice(0, 57).trimEnd()}...` : trimmed;

  try {
    const { text } = await generateText({
      model: getChatModel(),
      instructions:
        "Write a title of 3 to 6 words for a chat that starts with the user's message. " +
        "Sentence case, no quotes, no ending punctuation. Reply with the title only.",
      prompt: trimmed,
      maxOutputTokens: 200,
      reasoning: "none",
    });
    const title = text.trim().replace(/^["'`]+|["'`.]+$/g, "").slice(0, 80);
    return title || fallback;
  } catch {
    return fallback;
  }
}

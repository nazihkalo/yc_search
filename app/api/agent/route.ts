import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  isStepCount,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
} from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";

import { withContextNotes } from "../../../lib/agent/context-notes";
import { getChatModel, resolveChatModel } from "../../../lib/agent/model";
import { buildSystemPrompt } from "../../../lib/agent/prompt";
import { agentTools, type AgentUIMessage } from "../../../lib/agent/tools";
import { questionMetadata } from "../../../lib/analytics/events";
import { captureServerEvent } from "../../../lib/analytics/server";
import { ensureUserRow, recordUsage, requirePlan } from "../../../lib/auth";
import { saveThreadMessages } from "../../../lib/chat-store";

export const runtime = "nodejs";
export const maxDuration = 120;

const bodySchema = z.object({
  id: z.uuid(),
  messages: z.array(z.unknown()).min(1).max(200),
});

const newMessageId = createIdGenerator({ prefix: "msg", size: 16 });

function describeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/api key|401|authentication/i.test(message)) {
    return "The AI provider rejected the server's API key. Check the key configured for chat.";
  }
  if (/rate limit|429|overloaded/i.test(message)) {
    return "The AI provider is busy right now. Try again in a moment.";
  }
  return "Something went wrong while answering. Try again.";
}

export async function POST(request: Request) {
  const { userId, allowed } = await requirePlan("free");
  if (!allowed || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const choice = resolveChatModel();
  if (!choice) {
    return NextResponse.json({ error: "Chat is not configured on this server." }, { status: 503 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const validated = await safeValidateUIMessages<AgentUIMessage>({
    messages: parsed.data.messages,
    tools: agentTools,
  });
  if (!validated.success) {
    return NextResponse.json({ error: "This conversation could not be read. Start a new chat." }, { status: 400 });
  }
  const messages = validated.data;
  const threadId = parsed.data.id;
  await ensureUserRow(userId).catch((error) => console.error("[agent] could not ensure user row", error));
  recordUsage(userId, "api.agent");
  const asked = messages.at(-1);
  if (asked?.role === "user") {
    const text = asked.parts.map((part) => (part.type === "text" ? part.text : "")).join(" ").trim();
    // The insert id keeps a regenerate of the same question from counting twice.
    captureServerEvent(userId, "question_submitted", {
      ...questionMetadata(text),
      question_id: asked.id,
      $insert_id: `question:${userId}:${asked.id}`,
      surface: "chat",
    });
  }

  const startedAt = Date.now();
  const result = streamText({
    model: getChatModel(),
    instructions: await buildSystemPrompt(),
    messages: await convertToModelMessages(await withContextNotes(messages), { tools: agentTools, ignoreIncompleteToolCalls: true }),
    tools: agentTools,
    stopWhen: isStepCount(12),
    reasoning: "low",
    abortSignal: request.signal,
  });
  // Keep generating if the tab closes so the finished answer is still saved.
  result.consumeStream();

  return createUIMessageStreamResponse({
    stream: toUIMessageStream<typeof agentTools, AgentUIMessage>({
      stream: result.stream,
      tools: agentTools,
      originalMessages: messages,
      generateMessageId: newMessageId,
      sendReasoning: true,
      messageMetadata: ({ part }) => {
        if (part.type === "start") return { createdAt: startedAt, model: choice.modelId };
        if (part.type === "finish") return { durationMs: Date.now() - startedAt };
        return undefined;
      },
      onError: (error) => {
        console.error("[agent] stream error:", error);
        return describeError(error);
      },
      onEnd: async ({ messages: finalMessages }) => {
        try {
          await saveThreadMessages(userId, threadId, finalMessages);
        } catch (error) {
          console.error("[agent] failed to save thread", threadId, error);
        }
      },
    }),
  });
}

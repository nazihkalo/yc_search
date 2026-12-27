"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { ArrowDown, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

import type { ChatContext } from "../../lib/agent/context";
import type { AgentUIMessage } from "../../lib/agent/tools";
import { captureEvent } from "../../lib/analytics/client";
import { questionMetadata } from "../../lib/analytics/events";
import { registerChatHandler } from "../../lib/chat-input";
import type { Overview } from "../../lib/overview";
import { AgentThinking } from "../boardui/agent-thinking";
import { ChatWelcome } from "../dashboard/chat-welcome";
import { useWorkspace } from "../dashboard/workspace-context";
import { Composer } from "./composer";
import { AssistantMessage, UserMessage, messageText, type Rating } from "./message";

type LoadedThread = { id: string; messages: AgentUIMessage[]; feedback: Record<string, Rating> };

function readableError(error: Error) {
  try {
    const parsed = JSON.parse(error.message) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {
    // not JSON
  }
  return error.message || "Something went wrong.";
}

/** Picks the conversation from `?thread=` and loads it, or starts a blank one. */
export function ChatPanel({ overview }: { overview: Overview | null }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const threadParam = searchParams.get("thread");

  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  // Threads started in this tab are already in memory; never refetch them.
  const [localIds, setLocalIds] = useState<ReadonlySet<string>>(() => new Set());
  const [loaded, setLoaded] = useState<LoadedThread | null>(null);

  // Leaving a thread ("New chat") needs a fresh id, or the old messages would come back.
  const [seenParam, setSeenParam] = useState(threadParam);
  if (seenParam !== threadParam) {
    setSeenParam(threadParam);
    if (!threadParam) setDraftId(crypto.randomUUID());
  }

  const chatId = threadParam ?? draftId;
  const needsLoad = Boolean(threadParam) && !localIds.has(chatId) && loaded?.id !== chatId;

  useEffect(() => {
    if (!threadParam || localIds.has(threadParam)) return;
    let cancelled = false;
    fetch(`/api/threads/${threadParam}`)
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          const next = new URLSearchParams(window.location.search);
          next.delete("thread");
          router.replace(`?${next.toString()}`, { scroll: false });
          return;
        }
        const payload = (await response.json()) as {
          thread?: { messagesJson?: AgentUIMessage[]; feedback?: Record<string, Rating> };
        };
        if (cancelled) return;
        setLoaded({ id: threadParam, messages: payload.thread?.messagesJson ?? [], feedback: payload.thread?.feedback ?? {} });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ id: threadParam, messages: [], feedback: {} });
      });
    return () => {
      cancelled = true;
    };
  }, [threadParam, router, localIds]);

  const claimThread = useCallback(() => {
    if (localIds.has(chatId)) return;
    setLocalIds((current) => new Set(current).add(chatId));
    const next = new URLSearchParams(window.location.search);
    if (next.get("thread") === chatId) return;
    next.set("thread", chatId);
    router.replace(`?${next.toString()}`, { scroll: false });
  }, [chatId, router, localIds]);

  if (needsLoad) {
    return (
      <div role="status" className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        Loading conversation
      </div>
    );
  }

  const initial = loaded?.id === chatId ? loaded : null;
  return (
    <ChatSession
      key={chatId}
      chatId={chatId}
      initialMessages={initial?.messages ?? []}
      initialFeedback={initial?.feedback ?? {}}
      overview={overview}
      onFirstSend={claimThread}
    />
  );
}

function ChatSession({
  chatId,
  initialMessages,
  initialFeedback,
  overview,
  onFirstSend,
}: {
  chatId: string;
  initialMessages: AgentUIMessage[];
  initialFeedback: Record<string, Rating>;
  overview: Overview | null;
  onFirstSend: () => void;
}) {
  const [transport] = useState(() => new DefaultChatTransport<AgentUIMessage>({ api: "/api/agent" }));
  const { messages, sendMessage, regenerate, stop, status, error, clearError } = useChat<AgentUIMessage>({
    id: chatId,
    messages: initialMessages,
    transport,
    onFinish: ({ message, messages: all, isAbort, isError }) => {
      // The server saves and titles the thread when the stream ends.
      setTimeout(() => window.dispatchEvent(new Event("yc-threads-changed")), 1200);
      if (isAbort) return;
      if (isError) {
        captureEvent("assistant_run_failed", { run_id: message.id, $insert_id: `run-failed:${message.id}`, reason: "agent_error" });
        return;
      }
      const question = [...all].reverse().find((entry) => entry.role === "user");
      captureEvent("assistant_run_completed", {
        run_id: message.id,
        $insert_id: `run-completed:${message.id}`,
        question_id: question?.id,
        ...questionMetadata(question ? messageText(question) : ""),
        duration_ms: message.metadata?.durationMs,
        outcome: messageText(message) ? "answer" : "empty",
        message_count: all.length,
      });
    },
  });
  const busy = status === "submitted" || status === "streaming";
  const [feedback, setFeedback] = useState(initialFeedback);

  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  const chatContext = useWorkspace()?.chatContext ?? null;
  // One question may wait for the answer in progress. It keeps the context it was asked with.
  const [queued, setQueued] = useState<{ text: string; context: ChatContext | null } | null>(null);

  const send = useCallback(
    (text: string, context: ChatContext | null = null) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (busyRef.current) {
        setQueued({ text: trimmed, context });
        return;
      }
      clearError();
      onFirstSend();
      void sendMessage({ text: trimmed, metadata: context ? { context } : undefined });
    },
    [clearError, onFirstSend, sendMessage],
  );
  // Only "ready" releases it: after an error the reader decides whether to retry first.
  useEffect(() => {
    if (status !== "ready" || !queued) return;
    const timer = setTimeout(() => {
      setQueued(null);
      void sendMessage({ text: queued.text, metadata: queued.context ? { context: queued.context } : undefined });
    }, 0);
    return () => clearTimeout(timer);
  }, [status, queued, sendMessage]);
  useEffect(() => registerChatHandler(send), [send]);

  const rate = useCallback(
    (messageId: string, rating: Rating | null, comment?: string) => {
      setFeedback((current) => {
        const next = { ...current };
        if (rating) next[messageId] = rating;
        else delete next[messageId];
        return next;
      });
      void fetch(`/api/threads/${chatId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId, rating, comment }),
      }).catch(() => undefined);
    },
    [chatId],
  );

  // Follow the stream unless the reader has scrolled up to read something.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pinned = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const onScroll = () => {
    const node = scrollRef.current;
    if (!node) return;
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    pinned.current = nearBottom;
    setShowJump(!nearBottom);
  };
  const jumpToLatest = useCallback((smooth: boolean) => {
    const node = scrollRef.current;
    if (!node) return;
    pinned.current = true;
    setShowJump(false);
    node.scrollTo({ top: node.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);
  useEffect(() => {
    const node = scrollRef.current;
    // The empty state reads from its heading down, so only follow an actual conversation.
    if (node && pinned.current && messages.length > 0) node.scrollTop = node.scrollHeight;
  }, [messages, status]);

  const empty = messages.length === 0;
  const lastMessage = messages[messages.length - 1];

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {empty ? (
          <ChatWelcome overview={overview} />
        ) : (
          <div className="mx-auto flex w-full max-w-[46rem] flex-col gap-6 px-4 pb-8 pt-6" aria-live="polite">
            {messages.map((message, index) => {
              const isLast = index === messages.length - 1;
              if (message.role === "user") {
                return (
                  <UserMessage
                    key={message.id}
                    message={message}
                    disabled={busy}
                    onEdit={(text) => {
                      clearError();
                      void sendMessage({ text, messageId: message.id, metadata: message.metadata });
                    }}
                  />
                );
              }
              // A run that failed before writing anything is explained by the error below.
              if (isLast && error && message.parts.length === 0) return null;
              return (
                <AssistantMessage
                  key={message.id}
                  message={message}
                  streaming={busy && isLast}
                  isLast={isLast}
                  rating={feedback[message.id]}
                  onRate={(rating, comment) => rate(message.id, rating, comment)}
                  onRegenerate={() => {
                    clearError();
                    void regenerate({ messageId: message.id });
                  }}
                  onFollowUp={send}
                />
              );
            })}

            {busy && lastMessage?.role === "user" ? (
              <AgentThinking />
            ) : null}

            {error ? (
              <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
                <span>{readableError(error)}</span>
                <button
                  type="button"
                  onClick={() => {
                    clearError();
                    void regenerate();
                  }}
                  className="shrink-0 rounded-md border border-destructive/40 px-2.5 py-1 text-xs font-medium hover:bg-destructive/10"
                >
                  Retry
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {showJump && !empty ? (
        <button
          type="button"
          onClick={() => jumpToLatest(true)}
          aria-label="Jump to latest"
          className="absolute bottom-32 left-1/2 inline-flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-md transition hover:bg-muted"
        >
          <ArrowDown className="size-4" />
        </button>
      ) : null}

      <Composer
        busy={busy}
        context={chatContext}
        queued={queued?.text ?? null}
        onSend={send}
        onStop={() => void stop()}
        onCancelQueued={() => setQueued(null)}
      />
    </div>
  );
}

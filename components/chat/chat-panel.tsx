"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { ArrowDown, ArrowUp, Loader2, Square } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

import type { AgentUIMessage } from "../../lib/agent/tools";
import { captureEvent } from "../../lib/analytics/client";
import { questionMetadata } from "../../lib/analytics/events";
import { registerChatHandler } from "../../lib/chat-input";
import type { Overview } from "../../lib/overview";
import { cn } from "../../lib/utils";
import { ChatWelcome } from "../dashboard/chat-welcome";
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

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || busyRef.current) return;
      clearError();
      onFirstSend();
      void sendMessage({ text: trimmed });
    },
    [clearError, onFirstSend, sendMessage],
  );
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
                      void sendMessage({ text, messageId: message.id });
                    }}
                  />
                );
              }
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
              <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                Thinking
              </p>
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
          className="absolute bottom-28 left-1/2 inline-flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-md transition hover:bg-muted"
        >
          <ArrowDown className="size-4" />
        </button>
      ) : null}

      <Composer busy={busy} onSend={send} onStop={() => void stop()} />
    </div>
  );
}

function Composer({ busy, onSend, onStop }: { busy: boolean; onSend: (text: string) => void; onStop: () => void }) {
  const [value, setValue] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    // Empty: let CSS size the single row. Measuring on mount can run before layout settles.
    field.style.height = "auto";
    if (value) field.style.height = `${Math.min(field.scrollHeight, 200)}px`;
  }, [value]);

  const submit = () => {
    if (busy || !value.trim()) return;
    onSend(value);
    setValue("");
  };

  return (
    <div className="shrink-0 px-4 pb-4 pt-1">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="mx-auto flex w-full max-w-[46rem] items-end gap-2 rounded-2xl border border-border bg-card py-2 pl-4 pr-2 shadow-sm transition focus-within:border-primary/60"
      >
        <textarea
          ref={fieldRef}
          value={value}
          rows={1}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder="Ask about YC companies or founders"
          aria-label="Message"
          className="max-h-[200px] min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
        />
        {busy ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            title="Stop"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background transition hover:opacity-85"
          >
            <Square className="size-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!value.trim()}
            aria-label="Send"
            title="Send"
            className={cn(
              "inline-flex size-9 shrink-0 items-center justify-center rounded-xl transition",
              value.trim() ? "bg-primary text-primary-foreground hover:opacity-90" : "bg-muted text-muted-foreground",
            )}
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </form>
    </div>
  );
}

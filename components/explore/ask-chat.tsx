"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";

import type { ChatContext } from "../../lib/agent/context";
import type { AgentUIMessage } from "../../lib/agent/tools";
import { AgentThinking } from "../boardui/agent-thinking";
import { AssistantMessage, type Rating } from "../chat/message";
import { readableError, reportRun } from "../chat/run";
import { DetachedWorkspace } from "../dashboard/workspace-context";
import type { Turn } from "./ask";

// The signed-in half of the ask box. It brings the whole chat with it, so the page loads it only
// when a question is typed.

export type ChatHolder = { current: Chat<AgentUIMessage> | null };
export type ToSend = { id: number; text: string; context: ChatContext };

export default function AskChat({ holder, turns, toSend, renderTurn, onSent, onBusy, onTrim, onCompany, onFollowUp }: {
  /** Kept by the box, so the conversation survives moving between popover and side panel. */
  holder: ChatHolder;
  turns: Turn[];
  toSend: ToSend | null;
  /** Everything but the chat's own answers. */
  renderTurn: (turn: Turn, index: number) => React.ReactNode;
  onSent: (id: number) => void;
  onBusy: (busy: boolean, stop: () => unknown) => void;
  /** An answer was redone, so the questions asked after it are gone. */
  onTrim: (chatTurns: number) => void;
  onCompany: (id: number) => void;
  onFollowUp: (text: string) => void;
}) {
  const [chat] = useState(() => (holder.current ??= new Chat<AgentUIMessage>({
    id: crypto.randomUUID(),
    transport: new DefaultChatTransport({ api: "/api/agent" }),
    onFinish: reportRun,
  })));
  const { messages, sendMessage, regenerate, stop, status, error, clearError } = useChat<AgentUIMessage>({ chat });
  const busy = status === "submitted" || status === "streaming";
  const [ratings, setRatings] = useState<Record<string, Rating>>({});

  const sent = useRef(0);
  useEffect(() => {
    if (!toSend || sent.current === toSend.id) return;
    sent.current = toSend.id;
    clearError();
    void sendMessage({ text: toSend.text, metadata: { context: toSend.context } });
    onSent(toSend.id);
  }, [toSend, clearError, sendMessage, onSent]);
  useEffect(() => onBusy(busy, stop), [busy, stop, onBusy]);

  const rate = (messageId: string, rating: Rating | null, comment?: string) => {
    setRatings((current) => {
      const next = { ...current };
      if (rating) next[messageId] = rating;
      else delete next[messageId];
      return next;
    });
    void fetch(`/api/threads/${chat.id}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, rating, comment }),
    }).catch(() => undefined);
  };

  /** The chat's answers, one list per question typed. */
  const answers: AgentUIMessage[][] = [];
  for (const message of messages) {
    if (message.role === "user") answers.push([]);
    else answers.at(-1)?.push(message);
  }
  let typed = -1;
  return (
    <DetachedWorkspace openCompany={onCompany}>
      {turns.map((turn, index) => {
        if (turn.kind !== "chat") return <Fragment key={turn.id}>{renderTurn(turn, index)}</Fragment>;
        typed += 1;
        const position = typed;
        const last = position === answers.length - 1;
        return (
          <Fragment key={turn.id}>
            {renderTurn(turn, index)}
            <div className="pt-3">
              {(answers[position] ?? []).map((message) => (last && error && message.parts.length === 0 ? null : (
                <AssistantMessage
                  key={message.id}
                  message={message}
                  streaming={busy && last}
                  isLast={last && index === turns.length - 1}
                  rating={ratings[message.id]}
                  onRate={(rating, comment) => rate(message.id, rating, comment)}
                  onRegenerate={() => {
                    clearError();
                    onTrim(position + 1);
                    void regenerate({ messageId: message.id });
                  }}
                  onFollowUp={onFollowUp}
                />
              )))}
              {position >= answers.length || (busy && last && answers[position].length === 0) ? <AgentThinking /> : null}
              {last && error ? (
                <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  <span>{readableError(error)}</span>
                  <button type="button" onClick={() => { clearError(); void regenerate(); }} className="shrink-0 rounded-md border border-destructive/40 px-2.5 py-1 text-xs font-medium hover:bg-destructive/10">Retry</button>
                </div>
              ) : null}
            </div>
          </Fragment>
        );
      })}
    </DetachedWorkspace>
  );
}

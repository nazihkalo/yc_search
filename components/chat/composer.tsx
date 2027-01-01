"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Building2, Compass, ListFilter, Plus, Rows3, Square, Users, X } from "lucide-react";

import type { ChatContext } from "../../lib/agent/context";
import { cn } from "../../lib/utils";
import { ComposerLight } from "../boardui/composer-light";
import { useCompanyBrief } from "./company-briefs";

const CONTEXT_ICON = { company: Building2, companies: Rows3, founders: Users, filters: ListFilter, explore: Compass } as const;

function CompanyName({ id, fallback }: { id: number; fallback?: string }) {
  const brief = useCompanyBrief(id);
  return <>{brief?.name ?? fallback ?? "this company"}</>;
}

export function ContextLabel({ context }: { context: ChatContext }) {
  const Icon = CONTEXT_ICON[context.kind];
  return (
    <>
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <span className="truncate">
        {context.kind === "company" ? <CompanyName id={context.id} fallback={context.label} /> : context.label}
      </span>
      {"total" in context && context.total !== undefined ? (
        <span className="shrink-0 tabular-nums opacity-70">{context.total.toLocaleString("en-US")}</span>
      ) : null}
    </>
  );
}

export function Composer({
  busy,
  context,
  queued,
  onSend,
  onStop,
  onCancelQueued,
}: {
  busy: boolean;
  /** What is open beside the chat. Sent with the question unless the user removes it. */
  context: ChatContext | null;
  queued: string | null;
  onSend: (text: string, context: ChatContext | null) => void;
  onStop: () => void;
  /** Takes the waiting question back so it can be edited. */
  onCancelQueued: () => void;
}) {
  const [value, setValue] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  // Removing the chip holds for that view only; opening something else offers it again.
  const contextKey = context ? JSON.stringify({ ...context, total: undefined }) : null;
  const [removedKey, setRemovedKey] = useState<string | null>(null);
  const attached = context && contextKey !== removedKey ? context : null;

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    // Empty: let CSS size the single row. Measuring on mount can run before layout settles.
    field.style.height = "auto";
    if (value) field.style.height = `${Math.min(field.scrollHeight, 200)}px`;
  }, [value]);

  const canSend = Boolean(value.trim()) && !queued;
  const submit = () => {
    if (!canSend) return;
    onSend(value, attached);
    setValue("");
  };

  return (
    <div className="shrink-0 px-4 pb-4 pt-1">
      <div className="mx-auto w-full max-w-[46rem]">
        {queued ? (
          <div role="status" className="mb-2 flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span className="shrink-0 font-medium text-foreground">Next</span>
            <span className="min-w-0 flex-1 truncate">{queued}</span>
            <button
              type="button"
              onClick={() => {
                setValue((current) => current || queued);
                onCancelQueued();
                fieldRef.current?.focus();
              }}
              className="shrink-0 rounded px-1 font-medium hover:text-foreground"
            >
              Edit
            </button>
          </div>
        ) : null}
        <ComposerLight active={busy}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className="flex flex-col p-2"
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
              placeholder={busy ? "Ask the next question" : attached?.kind === "company" ? "Ask about this company" : attached ? "Ask about these" : "Ask about YC companies or founders"}
              aria-label="Message"
              className="max-h-[200px] min-h-[36px] w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
            />
            <div className="flex min-h-8 items-center justify-between gap-2">
              {attached ? (
                <span className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md bg-muted pl-2 pr-1 text-xs text-foreground" title="Sent with your question">
                  <ContextLabel context={attached} />
                  <button
                    type="button"
                    onClick={() => setRemovedKey(contextKey)}
                    aria-label="Ask without this context"
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </span>
              ) : context ? (
                <button
                  type="button"
                  onClick={() => setRemovedKey(null)}
                  className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md border border-dashed border-border px-2 text-xs text-muted-foreground transition hover:text-foreground"
                >
                  <Plus aria-hidden="true" className="size-3 shrink-0" />
                  <ContextLabel context={context} />
                </button>
              ) : (
                <span />
              )}
              <span className="flex shrink-0 items-center gap-1.5">
                {busy ? (
                  <button
                    type="button"
                    onClick={onStop}
                    aria-label="Stop"
                    title="Stop"
                    className="inline-flex size-8 items-center justify-center rounded-lg bg-muted text-foreground transition hover:bg-border"
                  >
                    <Square aria-hidden="true" className="size-3 fill-current" />
                  </button>
                ) : null}
                {!busy || value.trim() ? (
                  <button
                    type="submit"
                    disabled={!canSend}
                    aria-label={busy ? "Send next" : "Send"}
                    title={busy ? "Send when this answer is done" : "Send"}
                    className={cn(
                      "inline-flex size-8 items-center justify-center rounded-lg transition",
                      canSend ? "bg-primary text-primary-foreground hover:opacity-90" : "bg-muted text-muted-foreground",
                    )}
                  >
                    <ArrowUp aria-hidden="true" className="size-4" />
                  </button>
                ) : null}
              </span>
            </div>
          </form>
        </ComposerLight>
      </div>
    </div>
  );
}

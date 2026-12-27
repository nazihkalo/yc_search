"use client";

import { captureEvent } from "../../lib/analytics/client";
import { questionMetadata } from "../../lib/analytics/events";
import Link from "next/link";
import { ArrowRight, ArrowUp } from "lucide-react";
import { useCallback, useState } from "react";

import { LogRow } from "../boardui/agent-log";
import { AgentThinking } from "../boardui/agent-thinking";
import { ComposerLight } from "../boardui/composer-light";
import { LogoTile } from "./logo-tile";

const DEFAULT_SUGGESTIONS = [
  "Has anyone built an AI tutor for K-12?",
  "Who's building software for plumbers and HVAC?",
  "Climate tech companies from the last two years",
];

const STORAGE_KEY = "yc_pending_question";

type Citation = {
  id: number;
  name: string;
  logoUrl: string | null;
  slug: string | null;
  batch: string | null;
  industry: string | null;
  oneLiner: string | null;
  ycProfileUrl: string | null;
  websiteUrl: string | null;
};

type Phase = "idle" | "streaming" | "done" | "rate_limited" | "error";

export function LandingChatPrompt({ suggestions = DEFAULT_SUGGESTIONS }: { suggestions?: string[] }) {
  const [question, setQuestion] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [answer, setAnswer] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const submit = useCallback(async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || phase === "streaming") return;

    // Carry the question through sign-up so the dashboard can answer it in full.
    try {
      window.localStorage.setItem(STORAGE_KEY, trimmed);
    } catch {
      // storage unavailable
    }

    const started = Date.now();
    captureEvent("preview_question_submitted", questionMetadata(trimmed));
    setPhase("streaming");
    setAnswer("");
    setCitations([]);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/landing-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });

      if (response.status === 429) {
        // Preserve the question for the sign-up flow.
        if (typeof window !== "undefined") {
          window.localStorage.setItem(STORAGE_KEY, trimmed);
        }
        captureEvent("preview_rate_limited");
        setPhase("rate_limited");
        return;
      }

      if (!response.ok || !response.body) {
        const payload = (await response.json().catch(() => null)) as { message?: string } | null;
        setErrorMessage(payload?.message ?? "Could not run that question.");
        captureEvent("preview_answer_failed", { reason: "http" });
        setPhase("error");
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const block of events) {
          const lines = block.split("\n");
          let eventName = "message";
          let dataPayload = "";
          for (const line of lines) {
            if (line.startsWith("event: ")) eventName = line.slice(7).trim();
            else if (line.startsWith("data: ")) dataPayload += line.slice(6);
          }
          if (!dataPayload) continue;
          try {
            const parsed = JSON.parse(dataPayload);
            if (eventName === "done") completed = true;
            if (eventName === "citations" && Array.isArray(parsed)) {
              setCitations(parsed as Citation[]);
            } else if (eventName === "delta" && typeof parsed === "string") {
              setAnswer((prev) => prev + parsed);
            } else if (eventName === "error" && parsed?.message) {
              setErrorMessage(String(parsed.message));
              captureEvent("preview_answer_failed", { reason: "stream" });
              setPhase("error");
              return;
            }
          } catch {
            // ignore malformed payloads
          }
        }
      }

      if (!completed) throw new Error("The response ended before completion. Please try again.");
      captureEvent("preview_answer_completed", { duration_ms: Date.now() - started });
      setPhase("done");
    } catch (error) {
      captureEvent("preview_answer_failed", { reason: "network" });
      const message = error instanceof Error ? error.message : "Network error";
      setErrorMessage(message);
      setPhase("error");
    }
  }, [phase]);

  const onSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void submit(question);
    },
    [question, submit],
  );

  const signUpHref = `/sign-up${
    question.trim() ? `?q=${encodeURIComponent(question.trim())}` : ""
  }`;

  const streaming = phase === "streaming";
  // The server sends the companies it found first, then the answer as it is written.
  const found = citations.length > 0;

  return (
    <div className="w-full">
      <ComposerLight active={streaming}>
        <form onSubmit={onSubmit} className="flex flex-col p-2.5">
          <label htmlFor="landing-question" className="sr-only">
            Ask a question about YC companies
          </label>
          <textarea
            id="landing-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void submit(question);
              }
            }}
            rows={2}
            maxLength={500}
            readOnly={streaming}
            placeholder="Has anyone in YC built an AI bookkeeper for restaurants?"
            className="block w-full resize-none bg-transparent px-2.5 py-2 text-[17px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
          />
          <div className="flex items-center justify-between gap-3 pl-2.5">
            <span className="text-xs text-muted-foreground">First question free, no account</span>
            <button
              type="submit"
              disabled={streaming || !question.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground"
            >
              Ask
              <ArrowUp className="size-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </ComposerLight>

      {phase === "idle" ? (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Example questions">
          {suggestions.map((s) => (
            <li key={s}>
              <button
                type="button"
                onClick={() => {
                  setQuestion(s);
                  void submit(s);
                }}
                className="rounded-lg border border-border px-3 py-1.5 text-left text-sm text-muted-foreground transition hover:border-foreground/30 hover:text-foreground"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {streaming || phase === "done" ? (
        <div className="mt-6 space-y-5 text-left">
          {streaming ? (
            <div>
              <AgentThinking label={!found ? "Searching the index" : answer ? "Writing the answer" : "Reading the closest matches"} />
              {found ? (
                <ol className="ml-1 mt-1">
                  <LogRow last animate>
                    <span className="text-xs leading-5 text-muted-foreground">
                      Found {citations.map((citation) => citation.name).join(", ")}
                    </span>
                  </LogRow>
                </ol>
              ) : null}
            </div>
          ) : null}

          {answer ? (
            <p aria-live="polite" className="whitespace-pre-wrap text-[16px] leading-7 text-foreground">
              {answer}
            </p>
          ) : null}

          {found && answer ? (
            <ul className="divide-y divide-border border-y border-border" aria-label="Companies cited">
              {citations.map((citation) => (
                <li key={citation.id}>
                  <Link href={`/companies/${citation.id}`} className="group flex items-center gap-3 py-2.5">
                    <LogoTile src={citation.logoUrl} name={citation.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-foreground group-hover:text-primary">{citation.name}</span>
                      {citation.oneLiner ? <span className="block truncate text-sm text-muted-foreground">{citation.oneLiner}</span> : null}
                    </span>
                    {citation.batch ? <span className="shrink-0 text-xs text-muted-foreground">{citation.batch}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}

          {phase === "done" ? (
            <ContinueNotice href={signUpHref}>Sign up to keep going. Your question carries over, with full company and founder cards.</ContinueNotice>
          ) : null}
        </div>
      ) : null}

      {phase === "rate_limited" ? (
        <div className="mt-6">
          <ContinueNotice href={signUpHref}>You&apos;ve used your free question. Sign up and we&apos;ll answer this one first.</ContinueNotice>
        </div>
      ) : null}

      {phase === "error" && errorMessage ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

function ContinueNotice({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-muted px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-foreground">{children}</p>
      <Link
        href={href}
        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background transition hover:bg-primary hover:text-primary-foreground"
      >
        Continue free
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </div>
  );
}

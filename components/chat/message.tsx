"use client";

import { useEffect, useRef, useState } from "react";
import { getToolName, isToolUIPart } from "ai";
import { Check, ChevronRight, Copy, Pencil, RefreshCw, Search, ThumbsDown, ThumbsUp } from "lucide-react";

import { parseChatContext } from "../../lib/agent/context";
import type { AgentUIMessage } from "../../lib/agent/tools";
import type { AppliedFilters, CompanyCard, FounderCard } from "../../lib/agent/types";
import { cn } from "../../lib/utils";
import { LogRow } from "../boardui/agent-log";
import { AgentThinking } from "../boardui/agent-thinking";
import { useWorkspace } from "../dashboard/workspace-context";
import {
  BlockError,
  BlockSkeleton,
  BreakdownBlock,
  CompanyProfileBlock,
  CompanySetBlock,
  FounderSetBlock,
  GraphBlock,
  VendorBlock,
} from "./blocks";
import { seedCompanyBriefs } from "./company-briefs";
import { ContextLabel } from "./composer";
import { CompanyLogo, PersonAvatar } from "./entity";
import { Markdown } from "./markdown";

type Part = AgentUIMessage["parts"][number];
type ToolPart = Extract<Part, { toolCallId: string }>;

/** Tools whose results are working material, shown as a trace line instead of a block. */
const RESEARCH_TOOLS = new Set(["search_companies", "search_founders", "get_founder"]);

const PENDING_LABEL: Record<string, string> = {
  get_company: "Loading company profile",
  show_companies: "Laying out companies",
  show_founders: "Laying out founders",
  chart_breakdown: "Counting companies",
  vendor_breakdown: "Looking up vendors",
  show_graph: "Building the map",
};

export function messageText(message: AgentUIMessage) {
  return message.parts
    .filter((part): part is Extract<Part, { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join("\n\n")
    .trim();
}

function filterChips(filters: AppliedFilters & { founderQuery?: string; hasGithub?: boolean }) {
  const chips: string[] = [];
  if (filters.query) chips.push(`"${filters.query}"`);
  if (filters.founderQuery) chips.push(`person: ${filters.founderQuery}`);
  for (const key of ["tags", "industries", "locations", "regions", "batches", "stages", "statuses"] as const) {
    const values = filters[key];
    if (values?.length) chips.push(values.join(" / "));
  }
  if (filters.tools?.length) chips.push(`uses ${filters.tools.join(" and ")}`);
  if (filters.batchFrom && filters.batchTo) chips.push(`${filters.batchFrom} to ${filters.batchTo}`);
  else if (filters.batchFrom) chips.push(`since ${filters.batchFrom}`);
  else if (filters.batchTo) chips.push(`up to ${filters.batchTo}`);
  if (filters.isHiring) chips.push("hiring");
  if (filters.ycOnly) chips.push("YC only");
  if (filters.topCompany) chips.push("top companies");
  if (filters.hasGithub) chips.push("has GitHub");
  if (filters.teamSizeMin !== undefined) chips.push(`team ≥ ${filters.teamSizeMin}`);
  if (filters.teamSizeMax !== undefined) chips.push(`team ≤ ${filters.teamSizeMax}`);
  if (filters.sort) chips.push(`sorted by ${filters.sort.replace("_", " ")}`);
  return chips;
}

type TraceStep = {
  key: string;
  label: string;
  runningLabel: string;
  chips: string[];
  running: boolean;
  failed: boolean;
  resultLabel: string | null;
  companies?: CompanyCard[];
  founders?: FounderCard[];
};

function traceStep(part: ToolPart): TraceStep {
  const name = getToolName(part);
  const isFounders = name === "search_founders";
  const input = (part.input ?? {}) as AppliedFilters & { founderQuery?: string; hasGithub?: boolean };
  const step: TraceStep = {
    key: part.toolCallId,
    ...(name === "get_founder"
      ? { label: "Read a founder's background", runningLabel: "Reading a founder's background" }
      : isFounders
        ? { label: "Searched founders", runningLabel: "Searching founders" }
        : { label: "Searched companies", runningLabel: "Searching companies" }),
    chips: name === "get_founder" ? [] : filterChips(input),
    running: part.state === "input-streaming" || part.state === "input-available",
    failed: part.state === "output-error",
    resultLabel: null,
  };
  if (part.state === "output-available") {
    if (part.type === "tool-search_founders") {
      step.chips = filterChips(part.output.filters);
      const missing = part.output.companiesWithoutFounders;
      step.resultLabel =
        `${part.output.totalFounders.toLocaleString("en-US")} found` +
        (part.output.totalFounders === 0 && missing > 0
          ? ` · ${missing.toLocaleString("en-US")} matching ${missing === 1 ? "company has" : "companies have"} no founder profiles`
          : "");
      step.founders = part.output.founders;
    } else if (part.type === "tool-search_companies") {
      step.chips = filterChips(part.output.filters);
      step.resultLabel = `${part.output.total.toLocaleString("en-US")} found`;
      step.companies = part.output.companies;
    } else if (part.type === "tool-get_founder") {
      step.resultLabel = part.output.profile?.fullName ?? "Not found";
    }
  }
  return step;
}

/** The agent's searches: a live log while it works, one line to reopen once it is done. */
function ActivityTrace({ steps, thinking, live }: { steps: TraceStep[]; thinking: boolean; live: boolean }) {
  const workspace = useWorkspace();
  const [choice, setChoice] = useState<boolean | null>(null);
  const running = thinking || steps.some((step) => step.running);
  const open = choice ?? running;
  const current = steps.find((step) => step.running);

  if (steps.length === 0) return <AgentThinking className="my-1.5" />;

  const read = steps.reduce((sum, step) => sum + (step.companies?.length ?? step.founders?.length ?? 0), 0);
  const summary =
    steps.length === 1
      ? `${steps[0].label}${steps[0].resultLabel ? ` · ${steps[0].resultLabel}` : ""}`
      : `${steps.length} steps${read > 0 ? ` · ${read.toLocaleString("en-US")} rows read` : ""}`;

  return (
    <div className="my-1.5">
      <button
        type="button"
        onClick={() => setChoice(!open)}
        aria-expanded={open}
        className="flex max-w-full items-center gap-2 rounded-md py-1 pr-2 text-left text-[13px] text-muted-foreground transition hover:text-foreground"
      >
        {running ? (
          <AgentThinking label={current ? current.runningLabel : "Reading the results"} />
        ) : (
          <>
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{summary}</span>
          </>
        )}
        <ChevronRight aria-hidden="true" className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")} />
      </button>
      {open ? (
        <ol className="ml-1">
          {steps.map((step, index) => {
            const count = step.companies?.length ?? step.founders?.length ?? 0;
            return (
              <LogRow key={step.key} last={index === steps.length - 1} animate={live}>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-foreground">
                  {step.running ? step.runningLabel : step.label}
                  {step.chips.map((chip) => (
                    <span key={chip} className="rounded border border-border px-1.5 text-[11px] leading-[18px] text-muted-foreground">{chip}</span>
                  ))}
                </p>
                {step.failed || step.resultLabel || count > 0 ? (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs text-muted-foreground">
                    {step.companies && step.companies.length > 0 ? (
                      <span aria-hidden="true" className="flex -space-x-1.5">
                        {step.companies.slice(0, 5).map((company) => (
                          <CompanyLogo key={company.id} src={company.logoUrl} name={company.name} className="size-5 rounded text-[9px] ring-2 ring-background" />
                        ))}
                      </span>
                    ) : null}
                    {step.founders && step.founders.length > 0 ? (
                      <span aria-hidden="true" className="flex -space-x-1.5">
                        {step.founders.slice(0, 5).map((founder) => (
                          <PersonAvatar key={founder.id} src={founder.avatarUrl} name={founder.name} className="size-5 text-[8px] ring-2 ring-background" />
                        ))}
                      </span>
                    ) : null}
                    {step.failed ? <span className="text-destructive">Failed</span> : <span>{step.resultLabel}</span>}
                    {count > 0 && workspace && !workspace.detached ? (
                      <button
                        type="button"
                        onClick={() =>
                          step.founders
                            ? workspace.openCanvas({ kind: "founders", title: step.chips.join(", ") || "Founder search", founders: step.founders })
                            : workspace.openCanvas({ kind: "companies", title: step.chips.join(", ") || "Company search", companies: step.companies ?? [], view: "table" })
                        }
                        className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-primary"
                      >
                        See the {count} it read
                      </button>
                    ) : null}
                  </p>
                ) : null}
              </LogRow>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}

function ToolBlock({ part, live }: { part: ToolPart; live: boolean }) {
  const name = getToolName(part);
  if (part.state === "output-error") {
    return <BlockError label="This step failed" message={part.errorText} />;
  }
  if (part.state !== "output-available") {
    const title = (part.input as { title?: string } | undefined)?.title;
    return <BlockSkeleton label={title ? `${PENDING_LABEL[name] ?? "Working"}: ${title}` : (PENDING_LABEL[name] ?? "Working")} />;
  }
  switch (part.type) {
    case "tool-show_companies":
      return <CompanySetBlock output={part.output} />;
    case "tool-show_founders":
      return <FounderSetBlock output={part.output} />;
    case "tool-chart_breakdown":
      return <BreakdownBlock output={part.output} />;
    case "tool-vendor_breakdown":
      return <VendorBlock output={part.output} />;
    case "tool-get_company":
      return <CompanyProfileBlock output={part.output} />;
    case "tool-show_graph":
      return <GraphBlock output={part.output} autoOpen={live} />;
    default:
      return null;
  }
}

type Segment =
  | { kind: "trace"; key: string; steps: TraceStep[] }
  | { kind: "text"; key: string; text: string; streaming: boolean }
  | { kind: "tool"; key: string; part: ToolPart };

function toSegments(message: AgentUIMessage): { segments: Segment[]; followUps: string[] } {
  const segments: Segment[] = [];
  let followUps: string[] = [];
  // The model sometimes repeats a display call verbatim; show that block once.
  const shown = new Set<string>();
  message.parts.forEach((part, index) => {
    if (part.type === "text") {
      if (part.text.trim()) segments.push({ kind: "text", key: `text-${index}`, text: part.text, streaming: part.state === "streaming" });
      return;
    }
    if (!isToolUIPart(part)) return;
    const name = getToolName(part);
    if (name === "suggest_followups") {
      if (part.type === "tool-suggest_followups" && part.state === "output-available") followUps = part.output.suggestions;
      return;
    }
    if (RESEARCH_TOOLS.has(name)) {
      const previous = segments[segments.length - 1];
      if (previous?.kind === "trace") previous.steps.push(traceStep(part));
      else segments.push({ kind: "trace", key: `trace-${index}`, steps: [traceStep(part)] });
      return;
    }
    const signature = `${name}:${JSON.stringify(part.input ?? null)}`;
    if (part.state !== "input-streaming" && shown.has(signature)) return;
    if (part.state !== "input-streaming") shown.add(signature);
    segments.push({ kind: "tool", key: part.toolCallId, part });
  });
  return { segments, followUps };
}

function IconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        "inline-flex size-7 items-center justify-center rounded-md transition hover:bg-muted hover:text-foreground",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconButton
      label={copied ? "Copied" : "Copy"}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </IconButton>
  );
}

export type Rating = "up" | "down";

function FeedbackControls({
  rating,
  onRate,
}: {
  rating: Rating | undefined;
  onRate: (rating: Rating | null, comment?: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);

  return (
    <>
      <IconButton label="Good answer" active={rating === "up"} onClick={() => { setAsking(false); onRate(rating === "up" ? null : "up"); }}>
        <ThumbsUp className="size-3.5" />
      </IconButton>
      <IconButton
        label="Bad answer"
        active={rating === "down"}
        onClick={() => {
          const next = rating === "down" ? null : "down";
          onRate(next);
          setAsking(next === "down");
          setSent(false);
        }}
      >
        <ThumbsDown className="size-3.5" />
      </IconButton>
      {asking ? (
        <form
          className="order-last mt-1 flex w-full items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (comment.trim()) onRate("down", comment.trim());
            setSent(true);
            setAsking(false);
            setComment("");
          }}
        >
          <input
            autoFocus
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="What was wrong? (optional)"
            aria-label="What was wrong with this answer?"
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
          />
          <button type="submit" className="h-8 rounded-md bg-foreground px-3 text-xs font-medium text-background">Send</button>
        </form>
      ) : null}
      {sent ? <span role="status" className="ml-1 text-xs text-muted-foreground">Thanks, noted.</span> : null}
    </>
  );
}

export function AssistantMessage({
  message,
  streaming,
  isLast,
  rating,
  onRate,
  onRegenerate,
  onFollowUp,
}: {
  message: AgentUIMessage;
  streaming: boolean;
  isLast: boolean;
  rating: Rating | undefined;
  onRate: (rating: Rating | null, comment?: string) => void;
  onRegenerate: () => void;
  onFollowUp: (text: string) => void;
}) {
  const { segments, followUps } = toSegments(message);
  const text = messageText(message);
  // Company links in the prose reuse what the agent already read, so their logos and
  // hover cards need no extra request.
  useEffect(() => {
    const known: CompanyCard[] = [];
    for (const part of message.parts) {
      if (!isToolUIPart(part) || part.state !== "output-available") continue;
      const output = part.output as { companies?: CompanyCard[]; unprofiledCompanies?: CompanyCard[] };
      if (Array.isArray(output.companies)) known.push(...output.companies);
      if (Array.isArray(output.unprofiledCompanies)) known.push(...output.unprofiledCompanies);
    }
    if (known.length > 0) seedCompanyBriefs(known);
  }, [message.parts]);
  const lastSegment = segments[segments.length - 1];
  // Between steps (after a tool finished, before the next token) nothing is visibly moving.
  const waiting =
    streaming &&
    (!lastSegment ||
      (lastSegment.kind === "trace" && lastSegment.steps.every((step) => !step.running)) ||
      (lastSegment.kind === "tool" && lastSegment.part.state === "output-available") ||
      (lastSegment.kind === "text" && !lastSegment.streaming));
  const seconds = message.metadata?.durationMs ? Math.max(1, Math.round(message.metadata.durationMs / 1000)) : null;

  return (
    <article aria-label="Assistant" className="group/message">
      {segments.map((segment, index) => {
        if (segment.kind === "trace") {
          const isTail = index === segments.length - 1;
          return <ActivityTrace key={segment.key} steps={segment.steps} thinking={streaming && isTail && waiting} live={streaming} />;
        }
        if (segment.kind === "text") {
          return <Markdown key={segment.key} text={segment.text} streaming={streaming && segment.streaming} />;
        }
        return <ToolBlock key={segment.key} part={segment.part} live={streaming} />;
      })}
      {waiting && lastSegment?.kind !== "trace" ? <ActivityTrace steps={[]} thinking live /> : null}

      {!streaming && segments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No answer was produced. Try again.</p>
      ) : null}

      {!streaming ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-0.5">
          {text ? <CopyButton text={text} /> : null}
          <FeedbackControls rating={rating} onRate={onRate} />
          <IconButton label="Try again" onClick={onRegenerate}>
            <RefreshCw className="size-3.5" />
          </IconButton>
          {seconds ? <span className="ml-1.5 text-[11px] text-muted-foreground">{seconds}s</span> : null}
        </div>
      ) : null}

      {!streaming && isLast && followUps.length > 0 ? (
        <ul className="mt-3 flex flex-col items-start gap-1.5">
          {followUps.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                onClick={() => onFollowUp(suggestion)}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-left text-[13px] text-foreground transition hover:border-primary/50 hover:bg-muted"
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

export function UserMessage({
  message,
  disabled,
  onEdit,
}: {
  message: AgentUIMessage;
  disabled: boolean;
  onEdit: (text: string) => void;
}) {
  const text = messageText(message);
  const context = parseChatContext(message.metadata);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    const field = fieldRef.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [editing]);

  const submit = () => {
    const next = draft.trim();
    if (!next) return;
    setEditing(false);
    if (next !== text) onEdit(next);
  };

  if (editing) {
    return (
      <div className="ml-auto w-full max-w-[85%] rounded-2xl border border-primary/50 bg-card p-2.5">
        <textarea
          ref={fieldRef}
          value={draft}
          rows={Math.min(8, Math.max(2, draft.split("\n").length))}
          aria-label="Edit your message"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
            if (event.key === "Escape") setEditing(false);
          }}
          className="block w-full resize-none bg-transparent px-1 text-[15px] leading-relaxed text-foreground outline-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">Sending replaces everything after this message.</p>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setEditing(false)} className="h-7 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
              Cancel
            </button>
            <button type="button" onClick={submit} disabled={!draft.trim()} className="h-7 rounded-md bg-foreground px-3 text-xs font-medium text-background disabled:opacity-40">
              Send
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group/user flex flex-col items-end">
      {context ? (
        <p className="mb-1 flex max-w-[85%] items-center gap-1.5 text-xs text-muted-foreground">
          <span className="sr-only">Asked about</span>
          <ContextLabel context={context} />
        </p>
      ) : null}
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] leading-relaxed text-secondary-foreground">
        {text}
      </p>
      <div className="mt-0.5 flex opacity-0 transition group-focus-within/user:opacity-100 group-hover/user:opacity-100 [@media(hover:none)]:opacity-100">
        <CopyButton text={text} />
        {!disabled ? (
          <IconButton label="Edit message" onClick={() => { setDraft(text); setEditing(true); }}>
            <Pencil className="size-3.5" />
          </IconButton>
        ) : null}
      </div>
    </div>
  );
}

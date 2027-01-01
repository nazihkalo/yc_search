"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { createPortal, flushSync } from "react-dom";
import { Dialog } from "radix-ui";
import { ArrowUp, PanelRight, Square, X } from "lucide-react";

import { captureEvent } from "../../lib/analytics/client";
import {
  type Answer, answerText, type Answered, canCompare, contextFor, filtersBeside, labelOf, questionState, readToken, restoreSubject,
  similarAnswer, storeSubject, type Subject, suggestionsFor, type Suggestion, tokenOf,
} from "../../lib/explore-ask";
import type { ExploreCompanyDetail } from "../../lib/explore";
import { noFilters, toggleFilter } from "../../lib/explore-data";
import { cn } from "../../lib/utils";
import { VendorLogo } from "../vendor-logo";
import { AnswerView } from "./ask-answer";
import type { ChatHolder, ToSend } from "./ask-chat";
import { isNarrow, isTouch, type Opened, swallowClick, useAskTriggers } from "./ask-triggers";
import { Mark, useExplore } from "./shared";

const AskChat = dynamic(() => import("./ask-chat"), { ssr: false });

export type Turn = { id: number; question: string; /** What it was asked about. */ about: string } & (
  | { kind: "page"; answer: Answer | null }
  | { kind: "chat" }
  | { kind: "sign-in" }
);

type Box = {
  subjects: Subject[];
  /** Where it was opened, for the popover. */
  x: number;
  y: number;
  shape: "popover" | "sheet" | "docked";
  /** Opened over a panel or sheet, which would otherwise take the focus and the scrolling. */
  modal: boolean;
  from: HTMLElement | null;
};

const DOCK_MIN = 1100;
const MARGIN = 10;
const KEPT_KEY = "yc_explore_ask";
const KEPT_MS = 60 * 60 * 1000;

let lastId = 0;
const nextId = () => (lastId += 1);

const selectorOf = (subject: Subject) => {
  const token = tokenOf(subject);
  return token && /^[a-z]+:[a-z0-9]+$/.test(token) ? `[data-ask="${token}"]` : null;
};

/** Changes the layout and keeps the asked item where it was on the screen. */
function steadily(subject: Subject | undefined, change: () => void) {
  const selector = subject ? selectorOf(subject) : null;
  const item = selector ? [...document.querySelectorAll<HTMLElement>(selector)].find((element) => element.offsetParent) : undefined;
  const before = item?.getBoundingClientRect().top ?? -1;
  flushSync(change);
  if (item && before > 0 && before < window.innerHeight) window.scrollBy({ top: item.getBoundingClientRect().top - before, behavior: "instant" });
}

/** The chat as a way in from anything on the page: what was picked comes along as its subject. */
export function Ask({ closePanel }: { closePanel: () => void }) {
  const view = useExplore();
  const { data, state, update, toggle, openCompany } = view;
  const { isLoaded, isSignedIn } = useAuth();
  const [box, setBox] = useState<Box | null>(null);
  const [picking, setPicking] = useState<Box | null>(null);
  const [useFilters, setUseFilters] = useState(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [toSend, setToSend] = useState<ToSend | null>(null);
  const [run, setRun] = useState<{ busy: boolean; stop: () => unknown }>({ busy: false, stop: () => undefined });
  const [holder, setHolder] = useState<ChatHolder>({ current: null });

  const filters = useMemo(() => (useFilters ? state.filters : noFilters()), [useFilters, state.filters]);
  const docked = box?.shape === "docked";
  const chatting = turns.some((turn) => turn.kind === "chat");

  const reset = () => {
    run.stop();
    setTurns([]);
    setDraft("");
    setToSend(null);
    setRun({ busy: false, stop: () => undefined });
    setHolder({ current: null });
    setUseFilters(true);
  };
  const close = () => {
    const from = box?.from;
    steadily(docked ? box?.subjects[0] : undefined, () => { setBox(null); reset(); });
    if (from?.isConnected) (from.matches("a, button, [tabindex]") ? from : from.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
  };

  const open = ({ element, token, x, y, via }: Opened) => {
    const subject = readToken(data, state.filters, token);
    if (!subject) return;
    captureEvent("explore_ask_opened", { subject: token.split(":")[0], via });
    if (docked) {
      // The panel stays and keeps its thread; only what it is about changes.
      if (state.company !== null) closePanel();
      setBox({ ...box!, subjects: [subject], from: element });
      return;
    }
    reset();
    setBox({ subjects: [subject], x, y, shape: isNarrow() ? "sheet" : "popover", modal: isNarrow() || element.closest('[role="dialog"]') !== null, from: element });
  };
  const pick = (token: string, x: number, y: number) => {
    const first = picking?.subjects[0];
    const second = readToken(data, state.filters, token);
    if (!picking || !first || !second || !canCompare(first, second)) return;
    setPicking(null);
    setBox({ ...picking, subjects: [first, second], x, y, modal: picking.shape !== "docked" && (isNarrow() || document.querySelector('[role="dialog"]') !== null) });
  };
  const cancelPick = () => {
    // A panel that was open beside the page comes back as it was.
    if (picking?.shape === "docked") setBox(picking);
    setPicking(null);
  };
  const { resting, openResting } = useAskTriggers({ open, blocked: box !== null && !docked, picking: picking !== null, onPick: pick, onCancelPick: cancelPick });

  const answerWith = (turn: number, answer: Answer) =>
    setTurns((current) => current.map((item) => (item.id === turn && item.kind === "page" ? { ...item, answer } : item)));
  const askPage = (suggestion: Suggestion) => {
    if (!box) return;
    captureEvent("explore_ask_answered", { question: suggestion.id });
    const id = nextId();
    const about = box.subjects.map((subject) => labelOf(data, subject)).join(" and ");
    setTurns((current) => [...current, { id, kind: "page", question: suggestion.text, about, answer: "answer" in suggestion ? suggestion.answer() : null }]);
    if ("similarTo" in suggestion) {
      fetch(`/api/explore/company/${suggestion.similarTo}`)
        .then((response) => (response.ok ? (response.json() as Promise<ExploreCompanyDetail>) : Promise.reject(new Error(String(response.status)))))
        .then((detail) => answerWith(id, similarAnswer(data, detail.similar)))
        .catch(() => answerWith(id, { text: "The similar companies did not load. Try again in a moment." }));
    }
  };

  const askChat = useCallback((text: string, subjects: Subject[], within: typeof filters, answered?: Answered) => {
    const id = nextId();
    setTurns((current) => [...current, { id, kind: "chat", question: text, about: subjects.map((subject) => labelOf(data, subject)).join(" and ") }]);
    setToSend({ id, text, context: contextFor(data, within, subjects, answered) });
    setRun((current) => ({ ...current, busy: true }));
  }, [data]);
  const onBusy = useCallback((busy: boolean, stop: () => unknown) => setRun({ busy, stop }), []);
  const onSent = useCallback((id: number) => setToSend((current) => (current?.id === id ? null : current)), []);
  const askTyped = (text: string) => {
    const question = text.trim();
    if (!box || !question || run.busy) return;
    setDraft("");
    if (!isSignedIn) {
      try {
        window.localStorage.setItem(KEPT_KEY, JSON.stringify({ at: Date.now(), text: question, useFilters, subjects: box.subjects.map((subject) => storeSubject(data, subject)) }));
      } catch {
        // storage unavailable: signing in still returns to this page
      }
      captureEvent("explore_ask_sign_in_shown");
      setTurns((current) => [...current.filter((turn) => turn.kind !== "sign-in"), { id: nextId(), kind: "sign-in", question, about: "" }]);
      return;
    }
    const last = turns.at(-1);
    askChat(question, box.subjects, filters, last?.kind === "page" && last.answer ? { question: last.question, answer: answerText(data, last.answer) } : undefined);
  };

  // A question typed before signing in is asked on the way back.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let kept: { at?: number; text?: string; useFilters?: boolean; subjects?: unknown[] } | null = null;
    try {
      kept = JSON.parse(window.localStorage.getItem(KEPT_KEY) ?? "null");
    } catch {
      return;
    }
    if (!kept?.text || !kept.at || Date.now() - kept.at > KEPT_MS) return;
    const { text, useFilters: within = true } = kept;
    const named = (kept.subjects ?? []).slice(0, 2).flatMap((subject) => restoreSubject(data, subject) ?? []);
    const subjects: Subject[] = named.length > 0 ? named : [{ kind: "stat", stat: "companies" }];
    const timer = setTimeout(() => {
      window.localStorage.removeItem(KEPT_KEY);
      const shape = isNarrow() ? "sheet" : window.innerWidth >= DOCK_MIN ? "docked" : "popover";
      setUseFilters(within);
      setBox({ subjects, x: window.innerWidth / 2, y: 120, shape, modal: shape === "sheet", from: null });
      askChat(text, subjects, within ? state.filters : noFilters());
    }, 0);
    return () => clearTimeout(timer);
    // Once per visit: the kept question is gone after the first read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, isSignedIn]);

  const showCompany = (id: number) => {
    if (!docked) close();
    openCompany(id);
  };

  const marked = (box ?? picking)?.subjects.flatMap((subject) => selectorOf(subject) ?? []) ?? [];
  const dimmed = picking
    ? picking.subjects[0].kind === "company" ? ['[data-ask]:not([data-ask^="company:"])'] : ['[data-ask^="company:"]', '[data-ask^="stat:"]', '[data-ask^="question:"]', '[data-ask^="q:"]']
    : [];

  return (
    <>
      {docked ? <span hidden data-ask-docked="" /> : null}
      {marked.length > 0 ? <style>{`${marked.join(",")}{outline:2px solid var(--primary);outline-offset:${marked[0].includes("stat:") ? -2 : 2}px;border-radius:6px}`}</style> : null}
      {dimmed.length > 0 ? <style>{`${dimmed.join(",")}{opacity:.35}`}</style> : null}

      {resting ? createPortal(
        <button
          type="button"
          tabIndex={-1}
          data-ask-box=""
          // Over an open panel, the press must not count as one outside it.
          onPointerDown={(event) => { event.stopPropagation(); event.preventDefault(); }}
          onClick={openResting}
          className="pointer-events-auto fixed z-50 whitespace-nowrap rounded-lg bg-foreground px-3 py-1.5 text-[13px] font-semibold text-background shadow-lg"
          style={{ left: Math.min(resting.x + 12, window.innerWidth - 220), top: Math.min(resting.y + 16, window.innerHeight - 44) }}
        >
          Ask about this <span className="font-normal opacity-70">or right-click</span>
        </button>,
        document.body,
      ) : null}

      {picking ? createPortal(
        <div
          role="status"
          data-ask-box=""
          onPointerDown={(event) => event.stopPropagation()}
          className="pointer-events-auto fixed bottom-6 left-1/2 z-50 flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-4 rounded-xl bg-foreground px-4 py-3 text-sm font-semibold text-background shadow-lg"
        >
          Select another {picking.subjects[0].kind === "company" ? "company" : "bar, filter or group"} to compare with {labelOf(data, picking.subjects[0])}
          <button type="button" onClick={cancelPick} className="font-medium underline underline-offset-4">Cancel</button>
        </div>,
        document.body,
      ) : null}

      {box ? (
        <AskBox
          // Moving to the side panel builds a new dialog; the thread lives out here.
          key={box.shape}
          box={box}
          filters={filters}
          beside={filtersBeside(data, state.filters, box.subjects)}
          useFilters={useFilters}
          onUseFilters={() => setUseFilters(!useFilters)}
          turns={turns}
          draft={draft}
          onDraft={setDraft}
          busy={run.busy}
          onStop={run.stop}
          onAsk={askTyped}
          onSuggestion={askPage}
          onDrop={(index) => setBox({ ...box, subjects: box.subjects.filter((_, other) => other !== index) })}
          onClose={close}
          onDock={() => {
            if (state.company !== null) closePanel();
            steadily(box.subjects[0], () => setBox({ ...box, shape: "docked", modal: false }));
          }}
          onCompany={showCompany}
          fullChat={chatting && !run.busy && holder.current ? `/dashboard?thread=${holder.current.id}` : null}
          chat={chatting ? (renderTurn) => (
            <AskChat
              holder={holder}
              turns={turns}
              toSend={toSend}
              renderTurn={renderTurn}
              onSent={onSent}
              onBusy={onBusy}
              onTrim={(count) => setTurns((current) => {
                const chats = current.filter((turn) => turn.kind === "chat");
                return chats.length > count ? current.slice(0, current.indexOf(chats[count])) : current;
              })}
              onCompany={showCompany}
              onFollowUp={askTyped}
            />
          ) : null}
          actions={{
            open: showCompany,
            filter: (subject) => {
              if (!docked) close();
              if (state.company === null) toggle(subject.key, subject.value);
              else update((current) => ({ ...current, view: "list", company: null, filters: toggleFilter(data, current.filters, subject.key, subject.value) }));
            },
            question: (text) => {
              const next = questionState(data, text);
              if (!docked) close();
              if (next) update(() => next);
              window.scrollTo({ top: 0 });
            },
            compare: () => {
              if (state.company !== null) closePanel();
              setPicking(box);
              setBox(null);
            },
          }}
        />
      ) : null}
    </>
  );
}

type Actions = {
  open: (id: number) => void;
  filter: (subject: Extract<Subject, { kind: "filter" }>) => void;
  question: (text: string) => void;
  compare: () => void;
};

function AskBox({ box, filters, beside, useFilters, onUseFilters, turns, draft, onDraft, busy, onStop, onAsk, onSuggestion, onDrop, onClose, onDock, onCompany, fullChat, chat, actions }: {
  box: Box;
  filters: Parameters<typeof suggestionsFor>[1];
  beside: { label: string }[];
  useFilters: boolean;
  onUseFilters: () => void;
  turns: Turn[];
  draft: string;
  onDraft: (text: string) => void;
  busy: boolean;
  onStop: () => unknown;
  onAsk: (text: string) => void;
  onSuggestion: (suggestion: Suggestion) => void;
  onDrop: (index: number) => void;
  onClose: () => void;
  onDock: () => void;
  onCompany: (id: number) => void;
  fullChat: string | null;
  chat: ((renderTurn: (turn: Turn, index: number) => React.ReactNode) => React.ReactNode) | null;
  actions: Actions;
}) {
  const { data } = useExplore();
  const { shape, subjects, x, y, modal } = box;
  const field = useRef<HTMLInputElement>(null);
  const talking = turns.length > 0;
  const names = subjects.map((subject) => labelOf(data, subject)).join(" and ");
  const suggestions = useMemo(() => suggestionsFor(data, filters, subjects), [data, filters, subjects]);
  const fresh = suggestions.filter((suggestion) => !turns.some((turn) => turn.question === suggestion.text && turn.about === names));
  const scoped = beside.length > 0 && subjects.every((subject) => subject.kind === "filter" || subject.kind === "stat");

  // Beside where it was opened, moved to fit, and again whenever an answer changes its size.
  const place = useCallback((node: HTMLDivElement | null) => {
    if (shape !== "popover" || !node) return;
    const move = () => {
      const { offsetWidth: width, offsetHeight: height } = node;
      const below = y + 6;
      const above = y - height - 6;
      const top = below + height <= window.innerHeight - MARGIN ? below : above >= MARGIN ? above : Math.max(MARGIN, window.innerHeight - height - MARGIN);
      node.style.left = `${Math.max(MARGIN, Math.min(x + 6, window.innerWidth - width - MARGIN))}px`;
      node.style.top = `${top}px`;
    };
    move();
    const observer = new ResizeObserver(move);
    observer.observe(node);
    window.addEventListener("resize", move);
    return () => { observer.disconnect(); window.removeEventListener("resize", move); };
  }, [shape, x, y]);

  // A new question goes to the top of the thread and stays there while its answer grows, until the reader scrolls.
  const newest = turns.at(-1)?.id;
  const showNewest = useCallback((node: HTMLDivElement | null) => {
    const turn = node?.querySelector<HTMLElement>(`[data-turn="${newest}"]`);
    if (!node?.firstElementChild || !turn) return;
    const observer = new ResizeObserver(() => { node.scrollTop = turn.offsetTop - node.offsetTop - 8; });
    observer.observe(node.firstElementChild);
    const stop = () => observer.disconnect();
    for (const event of ["wheel", "touchmove", "pointerdown", "keydown"]) node.addEventListener(event, stop, { passive: true, once: true });
    return stop;
  }, [newest]);

  // The question just chosen is gone from the list, and the focus with it.
  useEffect(() => {
    if (newest !== undefined && !isTouch()) field.current?.focus({ preventScroll: true });
  }, [newest]);

  const renderTurn = (turn: Turn, index: number) => (
    <div key={turn.id} data-turn={turn.id} className={cn(index > 0 && "pt-4")}>
      <p className="ml-auto w-fit max-w-[88%] break-words rounded-2xl rounded-br-md bg-secondary px-3.5 py-2 text-sm text-secondary-foreground">
        {turn.about && turn.about !== turns[index - 1]?.about ? <span className="block text-xs opacity-70">{turn.about}</span> : null}
        {turn.question}
      </p>
      {turn.kind === "page" ? (
        <div className="pt-3">{turn.answer ? <AnswerView answer={turn.answer} onCompany={onCompany} /> : <p role="status" className="text-sm text-muted-foreground">Looking it up…</p>}</div>
      ) : turn.kind === "sign-in" ? <SignInPrompt /> : null}
    </div>
  );

  const composer = (
    <div className={cn("p-3", talking && "border-t border-border")}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[13px]">
        {subjects.map((subject, index) => (
          <span key={`${subject.kind}-${index}`} className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 font-semibold">
            <SubjectLogo subject={subject} />
            <span className="min-w-0 break-words">{labelOf(data, subject)}</span>
            {subjects.length > 1 ? (
              <button type="button" aria-label={`Remove ${labelOf(data, subject)}`} onClick={() => onDrop(index)} className="-mr-1 inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"><X aria-hidden="true" className="size-3" /></button>
            ) : null}
          </span>
        ))}
        {scoped ? (
          <button
            type="button"
            aria-pressed={useFilters}
            title={useFilters ? "Ignore your filters" : "Include your filters"}
            onClick={onUseFilters}
            className={cn("inline-flex min-h-7 items-center rounded-md border border-border px-2 transition hover:border-primary", !useFilters && "border-dashed text-muted-foreground")}
          >
            {useFilters ? "Within" : "Ignoring"} {beside.length === 1 ? beside[0].label : `${beside.length} filters`}
          </button>
        ) : null}
      </div>
      <form
        onSubmit={(event) => { event.preventDefault(); onAsk(draft); }}
        className="flex items-center gap-1.5 rounded-xl border border-border bg-card py-1 pl-3 pr-1 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30"
      >
        <input
          ref={field}
          value={draft}
          maxLength={1000}
          onChange={(event) => onDraft(event.target.value)}
          autoComplete="off"
          enterKeyHint="send"
          aria-label={`Ask about ${names}`}
          placeholder={talking ? "Ask a follow-up" : subjects.length > 1 ? "Ask about both" : "Ask about this"}
          className="h-9 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
        />
        {busy ? (
          <button type="button" aria-label="Stop" onClick={onStop} className="inline-flex size-8 items-center justify-center rounded-lg bg-muted hover:bg-border"><Square aria-hidden="true" className="size-3 fill-current" /></button>
        ) : (
          <button type="submit" aria-label="Ask" disabled={!draft.trim()} className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground transition disabled:bg-muted disabled:text-muted-foreground"><ArrowUp aria-hidden="true" className="size-4" /></button>
        )}
      </form>
    </div>
  );
  const offered = fresh.length > 0 && !busy ? (
    <div className={cn("flex flex-col", talking ? "pt-4" : "px-1.5 pb-1.5")}>
      {fresh.slice(0, talking ? 2 : 3).map((suggestion) => (
        <button key={suggestion.id} type="button" onClick={() => onSuggestion(suggestion)} className={cn("rounded-md px-2.5 py-3 text-left text-sm hover:bg-muted sm:py-2", talking && "-mx-2.5")}>
          {suggestion.text}
        </button>
      ))}
    </div>
  ) : null;

  return (
    <Dialog.Root open modal={modal} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        {shape === "sheet" ? <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" /> : null}
        <Dialog.Content
          ref={place}
          data-ask-box=""
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            // On a phone the keyboard would cover the questions, so it waits for a tap.
            (isTouch() ? event.currentTarget as HTMLElement : field.current)?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => { if (shape === "docked") event.preventDefault(); }}
          onPointerDownOutside={(event) => {
            // The press that closes the box only closes it. A right-click goes on to open the next one.
            if (shape !== "docked" && event.detail.originalEvent.button === 0) swallowClick(500);
          }}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden border-border bg-background outline-none",
            shape === "popover" && "ask-popover max-h-[min(38rem,calc(100dvh-1.25rem))] w-[23.5rem] max-w-[calc(100vw-1.25rem)] rounded-xl border shadow-xl",
            shape === "popover" && talking && "w-[26rem]",
            shape === "sheet" && "ask-sheet inset-x-0 bottom-0 max-h-[85dvh] rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)]",
            shape === "docked" && "inset-y-0 right-0 w-[25rem] border-l",
          )}
        >
          <Dialog.Title className="sr-only">Ask about {names}</Dialog.Title>
          {talking || shape !== "popover" ? (
            <div className="flex items-center gap-1 border-b border-border py-1.5 pl-4 pr-1.5 text-[13px] text-muted-foreground">
              <span aria-hidden="true" className="flex-1 text-sm font-semibold text-foreground">Ask</span>
              {fullChat ? <Link href={fullChat} prefetch={false} className="rounded-md px-2 py-1.5 hover:bg-muted hover:text-foreground">Open full chat</Link> : null}
              {shape === "popover" && window.innerWidth >= DOCK_MIN ? (
                <button type="button" onClick={onDock} title="Keep open beside the page" className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-muted hover:text-foreground"><PanelRight aria-hidden="true" className="size-3.5" />Keep open</button>
              ) : null}
              <Dialog.Close aria-label="Close" className="inline-flex size-9 items-center justify-center rounded-md hover:bg-muted hover:text-foreground sm:size-8"><X aria-hidden="true" className="size-4" /></Dialog.Close>
            </div>
          ) : null}
          {talking ? (
            <>
              <div ref={showNewest} aria-live="polite" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3">
                <div>
                  {chat ? chat(renderTurn) : turns.map(renderTurn)}
                  {offered}
                </div>
              </div>
              {composer}
            </>
          ) : (
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              {composer}
              {offered}
              <SubjectActions subjects={subjects} actions={actions} />
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SubjectLogo({ subject }: { subject: Subject }) {
  const { data } = useExplore();
  if (subject.kind === "company") return <Mark id={subject.id} name={labelOf(data, subject)} className="size-5 rounded" />;
  if (subject.kind !== "filter" || subject.key !== "tool") return null;
  const tool = data.tools[subject.value];
  return <span aria-hidden="true"><VendorLogo name={tool.name} domain={tool.domain} size="xs" /></span>;
}

/** What a right-click is usually for, under the questions. */
function SubjectActions({ subjects, actions }: { subjects: Subject[]; actions: Actions }) {
  const { state } = useExplore();
  const [copied, setCopied] = useState<string | null>(null);
  const [subject] = subjects;
  if (subjects.length > 1) return null;
  const className = "rounded-md px-2.5 py-2.5 text-left text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground sm:py-1.5";
  const button = (label: string, onClick: () => void) => <button type="button" onClick={onClick} className={className}>{label}</button>;
  const list: React.ReactNode[] = [];
  if (subject.kind === "company") {
    const path = `/companies/${subject.id}`;
    if (state.company !== subject.id) list.push(button("Open company", () => actions.open(subject.id)));
    list.push(<a href={path} target="_blank" rel="noopener" className={className}>Open in new tab</a>);
    list.push(button(copied ?? "Copy link", () => {
      const done = (text: string) => { setCopied(text); setTimeout(() => setCopied(null), 1500); };
      if (!navigator.clipboard) return done("Copying is blocked");
      void navigator.clipboard.writeText(new URL(path, window.location.origin).href).then(() => done("Copied"), () => done("Copying is blocked"));
    }));
  } else if (subject.kind === "filter") {
    const on = subject.key === "q" || (subject.key === "hiring" || subject.key === "remote" ? state.filters[subject.key] : state.filters[subject.key].includes(subject.value));
    list.push(button(on ? "Remove filter" : "Filter to this", () => actions.filter(subject)));
  } else if (subject.kind === "question") {
    list.push(button("Show on the page", () => actions.question(subject.text)));
  }
  if (canCompare(subject)) list.push(button("Compare with…", actions.compare));
  if (list.length === 0) return null;
  return <div className="flex flex-wrap border-t border-border p-1.5">{list.map((item, index) => <span key={index} className="contents">{item}</span>)}</div>;
}

function SignInPrompt() {
  const id = useId();
  const back = `redirect_url=${encodeURIComponent(window.location.href)}`;
  const className = "inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium transition";
  return (
    <section aria-labelledby={id} className="pt-3 text-sm leading-relaxed">
      <h3 id={id} className="font-semibold">Sign in to get this answered</h3>
      <p>Questions in your own words go to the chat, which needs a free account. You will come back to this page and the question will be asked for you.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {/* Full page loads: the sign-in pages are outside this app's shell. */}
        <a href={`/sign-up?${back}`} className={cn(className, "bg-foreground text-background hover:bg-primary hover:text-primary-foreground")}>Create free account</a>
        <a href={`/sign-in?${back}`} className={cn(className, "border border-border hover:border-primary")}>Sign in</a>
      </div>
    </section>
  );
}

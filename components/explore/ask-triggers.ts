"use client";

import { useEffect, useEffectEvent, useState } from "react";

// The ways into the ask box: right-click, press and hold, "A" on a focused item, and a small button
// where the pointer rests. They listen on the window, so anything marked `data-ask` has them all.

const HOLD_MS = 480;
const HOLD_SLIP = 9;
const REST_MS = 850;

export const isNarrow = () => window.innerWidth < 768;
export const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

export type Opened = { element: HTMLElement; token: string; x: number; y: number; via: "right_click" | "hold" | "button" | "key" };
type Resting = { element: HTMLElement; x: number; y: number };

const askableAt = (target: EventTarget | null) => {
  if (!(target instanceof Element) || target.closest("input, select, textarea, [data-ask-box]")) return null;
  const element = target.closest<HTMLElement>("[data-ask]");
  // A link inside an item keeps the browser's own menu; the company rows are links themselves.
  const link = target.closest("a");
  return element && link && link !== element && element.contains(link) ? null : element;
};

let swallowUntil = 0;
/** The click that ends a hold, or that only closed the box, must not also select what is under it. */
export const swallowClick = (ms: number) => { swallowUntil = performance.now() + ms; };

export function useAskTriggers({ open, blocked, picking, onPick, onCancelPick }: {
  open: (opened: Opened) => void;
  /** The box is open over the page, so a resting pointer offers nothing. */
  blocked: boolean;
  /** Choosing the second item of a comparison: a click picks instead of selecting. */
  picking: boolean;
  onPick: (token: string, x: number, y: number) => void;
  onCancelPick: () => void;
}) {
  const [resting, setResting] = useState<Resting | null>(null);
  const openFrom = useEffectEvent((element: HTMLElement, x: number, y: number, via: Opened["via"]) => {
    setResting(null);
    open({ element, token: element.dataset.ask!, x, y, via });
  });
  const isPicking = useEffectEvent(() => picking);
  const isBlocked = useEffectEvent(() => blocked);
  const pick = useEffectEvent(onPick);
  const cancelPick = useEffectEvent(onCancelPick);

  useEffect(() => {
    const controller = new AbortController();
    const capture = { capture: true, signal: controller.signal };
    let hold: { element: HTMLElement; x: number; y: number; timer: ReturnType<typeof setTimeout>; done: boolean } | null = null;
    let rest: { element: HTMLElement; timer: ReturnType<typeof setTimeout>; shown: { x: number; y: number } | null } | null = null;
    let hadSelection = false;

    const endHold = () => {
      if (!hold) return;
      clearTimeout(hold.timer);
      delete hold.element.dataset.holding;
      if (hold.done) swallowClick(350);
      const ended = hold;
      // The browser's own menu event can follow the finger lifting.
      setTimeout(() => { if (hold === ended) hold = null; }, 50);
    };
    const endRest = () => {
      if (rest) clearTimeout(rest.timer);
      rest = null;
      setResting(null);
    };

    window.addEventListener("pointerdown", (event) => {
      const selection = window.getSelection();
      hadSelection = Boolean(selection && !selection.isCollapsed && event.target instanceof Node && selection.containsNode(event.target, true));
      if (event.target instanceof Element && event.target.closest("[data-ask-box]")) return;
      endRest();
      if (isPicking() || event.button !== 0 || event.pointerType === "mouse") return;
      const element = askableAt(event.target);
      if (!element) return;
      const { clientX: x, clientY: y } = event;
      element.dataset.holding = "";
      hold = {
        element, x, y, done: false,
        timer: setTimeout(() => {
          if (!hold) return;
          delete element.dataset.holding;
          hold.done = true;
          swallowClick(4000);
          navigator.vibrate?.(12);
          openFrom(element, x, y, "hold");
        }, HOLD_MS),
      };
    }, capture);
    window.addEventListener("pointerup", endHold, capture);
    window.addEventListener("pointercancel", endHold, capture);

    window.addEventListener("pointermove", (event) => {
      if (hold && !hold.done && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > HOLD_SLIP) endHold();
      if (event.pointerType !== "mouse" || event.buttons !== 0) return;
      if (event.target instanceof Element && event.target.closest("[data-ask-box]")) return;
      const element = isPicking() || isBlocked() ? null : askableAt(event.target);
      // Once shown, the button waits while the pointer stays on the item or is on its way to the button.
      if (rest?.shown && (element === rest.element || (Math.abs(event.clientX - rest.shown.x - 60) < 130 && Math.abs(event.clientY - rest.shown.y - 20) < 50))) return;
      if (rest?.shown || !element) endRest();
      if (!element) return;
      if (rest) clearTimeout(rest.timer);
      const { clientX: x, clientY: y } = event;
      const next = {
        element, shown: null as { x: number; y: number } | null,
        timer: setTimeout(() => {
          if (!element.isConnected) return;
          next.shown = { x, y };
          setResting({ element, x, y });
        }, REST_MS),
      };
      rest = next;
    }, { ...capture, passive: true });
    window.addEventListener("scroll", endRest, { ...capture, passive: true });

    window.addEventListener("contextmenu", (event) => {
      // Shift, or a right-click on selected text, keeps the browser's own menu.
      if (event.shiftKey || (hadSelection && !hold)) return;
      const element = askableAt(event.target);
      if (!element) return;
      event.preventDefault();
      if (isPicking() || hold?.done) return;
      if (hold) {
        clearTimeout(hold.timer);
        delete hold.element.dataset.holding;
        hold.done = true;
      }
      // Some systems select the word under a right-click before this runs.
      if (!hadSelection) window.getSelection()?.removeAllRanges();
      const box = element.getBoundingClientRect();
      const keyboard = event.clientX === 0 && event.clientY === 0;
      openFrom(element, keyboard ? box.left + 20 : event.clientX, keyboard ? box.bottom : event.clientY, hold ? "hold" : "right_click");
    }, capture);

    window.addEventListener("click", (event) => {
      if (swallowUntil > performance.now()) {
        swallowUntil = 0;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!isPicking()) return;
      const element = askableAt(event.target);
      if (!element) return;
      event.preventDefault();
      event.stopPropagation();
      // Enter on a focused item clicks it with no position.
      const box = element.getBoundingClientRect();
      const keyboard = event.detail === 0;
      pick(element.dataset.ask!, keyboard ? box.left + 20 : event.clientX, keyboard ? box.bottom : event.clientY);
    }, capture);

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && isPicking()) {
        event.stopPropagation();
        cancelPick();
        return;
      }
      if (event.key.toLowerCase() !== "a" || event.metaKey || event.ctrlKey || event.altKey || event.repeat || isPicking()) return;
      const focused = document.activeElement;
      const element = askableAt(focused);
      if (!element || !focused) return;
      event.preventDefault();
      const box = focused.getBoundingClientRect();
      openFrom(element, box.left + 20, box.bottom, "key");
    }, capture);

    return () => {
      controller.abort();
      if (hold) clearTimeout(hold.timer);
      if (rest) clearTimeout(rest.timer);
    };
  }, []);

  return { resting, openResting: () => { if (resting) open({ ...resting, token: resting.element.dataset.ask!, via: "button" }); setResting(null); } };
}

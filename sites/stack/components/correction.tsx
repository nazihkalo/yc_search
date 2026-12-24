"use client";

import { useState, type FormEvent } from "react";

import { track } from "./analytics";

const REASONS = [["outdated", "No longer uses a tool"], ["missing", "A tool is missing"], ["wrong", "Wrong company or tool"], ["other", "Something else"]] as const;

/** Tells the site what is wrong with a page. Asks for no name or address, and a person reads each one. */
export function Correction({ kind, id, name }: { kind: "company" | "vendor"; id: number; name: string }) {
  const [state, setState] = useState<{ status: "idle" | "sending" | "sent" | "failed"; error?: string }>({ status: "idle" });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setState({ status: "sending" });
    try {
      const response = await fetch("/api/corrections", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, entityId: id, reason: form.get("reason"), message: form.get("message"), sourceUrl: form.get("sourceUrl"), nickname: form.get("nickname") }) });
      const result: { error?: string } = await response.json().catch(() => ({}));
      if (!response.ok) return setState({ status: "failed", error: result.error ?? "It could not be sent. Try again." });
      setState({ status: "sent" });
      track("correction_sent", { kind, reason: form.get("reason") });
    } catch { setState({ status: "failed", error: "It could not be sent. Try again." }); }
  };
  return (
    <details className="correction">
      <summary>Something wrong? Suggest a correction</summary>
      {state.status === "sent" ? <p role="status">Thanks. A person will check it before anything on this page changes.</p> : (
        <form onSubmit={submit}>
          <label><span>What is wrong with the {name} page?</span><select name="reason" defaultValue="outdated">{REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label><span>Details</span><textarea name="message" required minLength={5} maxLength={1000} rows={4} placeholder={kind === "company" ? "For example: moved from Auth0 to Clerk in 2025" : "For example: Acme stopped using this in 2025"} /></label>
          <label><span>A public page that shows it (optional)</span><input name="sourceUrl" type="url" maxLength={500} placeholder="https://" /></label>
          <label className="trap" aria-hidden="true">Leave this empty<input name="nickname" tabIndex={-1} autoComplete="off" /></label>
          <p className="hint">Please leave out personal details.</p>
          <button type="submit" className="button" disabled={state.status === "sending"}>{state.status === "sending" ? "Sending…" : "Send correction"}</button>
          {state.status === "failed" ? <p role="alert">{state.error}</p> : null}
        </form>
      )}
    </details>
  );
}

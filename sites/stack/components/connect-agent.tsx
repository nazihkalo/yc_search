"use client";

import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import type { AgentClient } from "../agent/clients";
import { AgentLogo } from "./agent-logo";
import { track } from "./analytics";

/** Text with a button that copies it. Where copying is blocked, the text is selected instead. */
export function CopyText({ text, label, about }: { text: string; label: string; /** What was copied, for counting. */ about: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(timer); }, [copied]);
  const copy = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const shown = event.currentTarget.previousElementSibling;
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { if (shown) window.getSelection()?.selectAllChildren(shown); }
    track("agent_copy", { what: about });
  };
  return (
    <div className="copy"><code>{text}</code>
      <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}<span aria-live="polite">{copied ? "Copied" : "Copy"}</span></button>
    </div>
  );
}

/** Pick an assistant, see its few steps. */
export function ConnectAgent({ clients, address }: { clients: AgentClient[]; address: string }) {
  const [picked, setPicked] = useState(clients[0].id);
  const client = clients.find((item) => item.id === picked)!;
  return (
    <div className="connect">
      <div className="options" role="group" aria-label="Your assistant">
        {clients.map((item) => (
          <button key={item.id} type="button" className="pick" aria-pressed={item.id === picked} onClick={() => { setPicked(item.id); track("agent_picked", { agent: item.id }); }}>
            <span className="agent-tile"><AgentLogo id={item.id} /></span>{item.name}{item.maker ? <small>{item.maker}</small> : null}
          </button>
        ))}
      </div>
      <div className="connect-steps">
        {client.open ? <a className="button" href={client.open.href} {...(client.open.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{client.open.label}<ArrowUpRight size={16} aria-hidden="true" /></a> : null}
        <ol>{client.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        <CopyText key={client.id} text={client.paste?.text ?? address} label={client.paste?.label ?? "Address"} about={client.id} />
        {client.note ? <p className="count">{client.note}</p> : null}
      </div>
    </div>
  );
}

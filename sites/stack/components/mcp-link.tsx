"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { AgentLogo } from "./agent-logo";

/** The way to the agent guide from every page: a few assistants' marks and "MCP". */
export function McpLink() {
  return (
    <Link href="/agents" className="mcp-link" aria-label="MCP: connect your agent" title="Connect your agent" aria-current={usePathname() === "/agents" ? "page" : undefined}>
      <span>{["claude", "chatgpt", "gemini", "muse"].map((id) => <span key={id} className="agent-tile"><AgentLogo id={id} size={13} /></span>)}</span>MCP
    </Link>
  );
}

"use client";

import { memo } from "react";
import { Streamdown } from "streamdown";

import { useWorkspace } from "../dashboard/workspace-context";

const COMPANY_HREF = /^\/companies\/(\d+)\/?$/;

/** Links to /companies/ID open the company in the canvas instead of leaving the chat. */
function ChatLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  const workspace = useWorkspace();
  const match = href?.match(COMPANY_HREF);
  if (match) {
    const companyId = Number(match[1]);
    return (
      <a
        href={href}
        onClick={(event) => {
          if (!workspace || event.metaKey || event.ctrlKey) return;
          event.preventDefault();
          workspace.openCanvas({ kind: "company", companyId });
        }}
        className="rounded-sm font-medium text-foreground underline decoration-primary/50 decoration-2 underline-offset-[3px] transition hover:decoration-primary"
      >
        {children}
      </a>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
      {children}
    </a>
  );
}

const COMPONENTS = { a: ChatLink };
const LINK_SAFETY = { enabled: false };

export const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <Streamdown
      className="chat-prose"
      components={COMPONENTS}
      linkSafety={LINK_SAFETY}
      isAnimating={streaming}
      parseIncompleteMarkdown={streaming}
    >
      {text}
    </Streamdown>
  );
});

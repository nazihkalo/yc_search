"use client";

import { Children, isValidElement, memo, useState } from "react";
import { MapPin, Users } from "lucide-react";
import { HoverCard } from "radix-ui";
import { Streamdown } from "streamdown";

import type { CompanyCard } from "../../lib/agent/types";
import { useWorkspace } from "../dashboard/workspace-context";
import { useCompanyBrief } from "./company-briefs";
import { BatchBadge, CompanyLogo, shortLocation } from "./entity";

const COMPANY_HREF = /^\/companies\/(\d+)\/?$/;

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  );
}

/** What a company link shows on hover: enough to decide whether to open the profile. */
function CompanyPeek({ company }: { company: CompanyCard }) {
  const founders = company.founders.map((founder) => founder.name).filter(Boolean);
  return (
    <div className="flex flex-col gap-3 text-[13px] leading-snug">
      <div className="flex items-start gap-3">
        <CompanyLogo src={company.logoUrl} name={company.name} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-foreground">{company.name}</span>
            <BatchBadge batch={company.batch} />
          </div>
          {company.oneLiner ? <p className="mt-0.5 text-muted-foreground">{company.oneLiner}</p> : null}
        </div>
      </div>
      <dl className="flex flex-col gap-1">
        {company.batch ? <Fact label="Batch">{company.batch}</Fact> : null}
        {company.location ? (
          <Fact label="Based in">
            <span className="inline-flex items-center gap-1">
              <MapPin aria-hidden="true" className="size-3 text-muted-foreground" />
              {shortLocation(company.location)}
            </span>
          </Fact>
        ) : null}
        {company.industry ? <Fact label="Sector">{company.industry}</Fact> : null}
        {company.teamSize ? (
          <Fact label="Team">
            <span className="inline-flex items-center gap-1">
              <Users aria-hidden="true" className="size-3 text-muted-foreground" />
              {company.teamSize.toLocaleString("en-US")}
              {company.isHiring ? <span className="ml-1 text-emerald-600 dark:text-emerald-400">· Hiring</span> : null}
            </span>
          </Fact>
        ) : company.isHiring ? (
          <Fact label="Team">
            <span className="text-emerald-600 dark:text-emerald-400">Hiring</span>
          </Fact>
        ) : null}
        {company.status && company.status !== "Active" ? <Fact label="Status">{company.status}</Fact> : null}
        {founders.length > 0 ? <Fact label="Founders">{founders.join(", ")}</Fact> : null}
      </dl>
      {company.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {company.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="rounded border border-border px-1.5 py-px text-[11px] text-muted-foreground">
              {tag}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Text-height logo that sits on the baseline of a sentence or stands in for a list bullet. */
function InlineLogo({ src, name }: { src: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  const box = "mr-1.5 inline-block size-[18px] rounded-[4px] border border-border align-[-4px]";
  if (!src || failed) {
    return (
      <span aria-hidden="true" className={`${box} bg-muted text-center text-[10px] font-semibold leading-[16px] text-muted-foreground no-underline`}>
        {name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className={`${box} bg-white object-contain`} />;
}

/** A company name in prose: its logo, a hover card with the basics, and a click into the profile. */
function CompanyLink({ companyId, href, children }: { companyId: number; href: string; children?: React.ReactNode }) {
  const workspace = useWorkspace();
  const company = useCompanyBrief(companyId);

  const link = (
    <a
      href={href}
      data-company-link=""
      onClick={(event) => {
        if (!workspace || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        workspace.openCanvas({ kind: "company", companyId });
      }}
      className="rounded-sm font-medium text-foreground underline decoration-primary/50 decoration-2 underline-offset-[3px] transition hover:decoration-primary"
    >
      {company ? <InlineLogo src={company.logoUrl} name={company.name} /> : null}
      {children}
    </a>
  );

  if (!company) return link;
  return (
    <HoverCard.Root openDelay={180} closeDelay={80}>
      <HoverCard.Trigger asChild>{link}</HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-72 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg outline-hidden data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <CompanyPeek company={company} />
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}

/** Links to /companies/ID open the company in the canvas instead of leaving the chat. */
function ChatLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  const match = href?.match(COMPANY_HREF);
  if (match && href) {
    return (
      <CompanyLink companyId={Number(match[1])} href={href}>
        {children}
      </CompanyLink>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
      {children}
    </a>
  );
}

/** A list item that opens with a company link uses that company's logo as its bullet. */
function ChatListItem({ children }: { children?: React.ReactNode }) {
  const first = Children.toArray(children).find((child) => typeof child !== "string" || child.trim() !== "");
  const href = isValidElement<{ href?: string }>(first) ? first.props.href : undefined;
  const logoBullet = typeof href === "string" && COMPANY_HREF.test(href);
  return (
    <li data-streamdown="list-item" className={logoBullet ? "list-none py-1 [&>p]:inline" : "py-1 [&>p]:inline"}>
      {children}
    </li>
  );
}

const COMPONENTS = { a: ChatLink, li: ChatListItem };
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

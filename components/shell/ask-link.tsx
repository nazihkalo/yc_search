import Link from "next/link";
import { MessageSquareText } from "lucide-react";

/**
 * Opens the chat with this page's subject on screen beside it, so the first question can
 * just say "they". Signed-out visitors go through sign-in and land in the same place.
 */
export function AskLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      // The dashboard is private; prefetching it would only fetch a redirect.
      prefetch={false}
      rel="nofollow"
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-foreground px-3.5 text-sm font-medium text-background transition hover:bg-primary hover:text-primary-foreground"
    >
      <MessageSquareText aria-hidden="true" className="size-4" />
      {children}
    </Link>
  );
}

"use client";

import { Search } from "lucide-react";

import { openSearch } from "./command";

const EXAMPLES = ["Stripe", "Clerk vs Auth0", "Companies using Stripe and Clerk"];

/** The home page's main action: opens the site search, empty or with an example typed in. */
export function HomeSearch() {
  return (
    <div className="home-search">
      <button type="button" className="search-hero" onClick={() => openSearch({ via: "home" })}>
        <Search size={22} strokeWidth={2} aria-hidden="true" /><span>Search a company or tool</span>
      </button>
      <div className="search-examples" role="group" aria-label="Example searches">
        <span>Try</span>{EXAMPLES.map((text) => <button key={text} type="button" onClick={() => openSearch({ via: "example", text })}>{text}</button>)}
      </div>
    </div>
  );
}

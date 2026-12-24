"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { JobIcon } from "./icons";

/** Every job on the board, by icon. On a narrow screen it scrolls sideways, starting at the open one. */
export function JobStrip({ jobs, current }: { jobs: { category: string; label: string; href: string }[]; current: string }) {
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const open = strip.current?.querySelector<HTMLElement>("[aria-current]");
    if (open && strip.current) strip.current.scrollLeft = open.offsetLeft - strip.current.offsetLeft - (strip.current.clientWidth - open.offsetWidth) / 2;
  }, [current]);
  return <nav ref={strip} className="jobs" aria-label="Jobs">{jobs.map((job) => <Link key={job.category} href={job.href} aria-current={job.category === current ? "page" : undefined}><JobIcon category={job.category} />{job.label}</Link>)}</nav>;
}

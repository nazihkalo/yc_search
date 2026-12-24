"use client";

import { useRouter } from "next/navigation";

import { vendorToken } from "../links";
import { SearchBox } from "./search-box";

/** Adds a tool to the comparison in the address. */
export function VersusPicker({ selected }: { selected: string[] }) {
  const router = useRouter();
  return <div className="picker"><SearchBox label={selected.length ? "Add another tool" : "Add a tool"} onTool={(tool) => router.push(`/versus/${[...new Set([...selected, vendorToken(tool)])].join("/")}`)} /></div>;
}

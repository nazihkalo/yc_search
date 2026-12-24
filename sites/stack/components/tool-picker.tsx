"use client";

import { useState } from "react";

import { vendorToken } from "../links";
import { Logo } from "./logo";
import { SearchBox } from "./search-box";

type Picked = { id: number; name: string; slug: string | null; domain: string | null };

/** Tools chosen for a form: each is a hidden field, so the page they lead to can be shared and reloaded. */
export function ToolPicker({ name, label, initial, max }: { name: string; label: string; initial: Picked[]; max: number }) {
  const [tools, setTools] = useState(initial);
  return (
    <fieldset className="tool-picker">
      <legend>{label}</legend>
      {tools.length ? (
        <ul className="chips">
          {tools.map((tool) => (
            <li key={tool.id}><Logo domain={tool.domain} />{tool.name}<input type="hidden" name={name} value={vendorToken(tool)} />
              <button type="button" onClick={() => setTools(tools.filter((item) => item.id !== tool.id))} aria-label={`Remove ${tool.name}`}>×</button></li>
          ))}
        </ul>
      ) : null}
      {tools.length < max ? <SearchBox label={tools.length ? "Add another tool" : "Add a tool"} onTool={({ id, name: title, slug, domain }) => setTools((now) => (now.some((item) => item.id === id) || now.length >= max ? now : [...now, { id, name: title, slug, domain }]))} />
        : <p className="hint">Up to {max} tools.</p>}
    </fieldset>
  );
}

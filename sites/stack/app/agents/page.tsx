import type { Metadata } from "next";
import { z } from "zod";

import { CLIENTS, MCP_URL, QUESTIONS } from "../../agent/clients";
import { OPERATIONS } from "../../agent/operations";
import { API_PER_MINUTE } from "../../agent/serve";
import { BRAND, SITE_URL } from "../../brand";
import { ConnectAgent, CopyText } from "../../components/connect-agent";

const description = "Ask Claude, ChatGPT, Gemini, Muse or your own code which tools companies use and what they cost. Free, no key needed.";
export const metadata: Metadata = { title: "Connect your agent: MCP server and API", description, alternates: { canonical: "/agents" }, openGraph: { title: "Connect your agent", description, url: "/agents" } };

const EXAMPLES: Record<string, string> = {
  search: "query=postgres", get_company: "company=lovable", get_tool: "tool=clerk", find_companies: "uses=clerk&uses=stripe&not_using=auth0&group=yc", top_tools: "category=app-db&group=ai", compare_tools: "tools=clerk&tools=auth0",
  get_pricing: "tools=resend", estimate_cost: "usage=emails:100000&category=messaging-infrastructure", list_switches: "category=observability", list_options: "",
};
const inputsOf = (input: z.ZodObject) => { const schema = z.toJSONSchema(input, { io: "input" }) as { properties?: Record<string, { description?: string }>; required?: string[] }; return Object.entries(schema.properties ?? {}).map(([name, { description: about }]) => ({ name, about, needed: schema.required?.includes(name) ?? false })); };

export default function AgentsPage() {
  const example = `${SITE_URL}/api/v1/top_tools?category=app-db&group=ai`;
  return (
    <>
      <section className="intro"><h1>Connect your agent</h1><p>Ask your own assistant which tools companies use and what they cost. It reads the same data as this site and links every answer to its source. Free, no key needed.</p></section>
      <ConnectAgent clients={CLIENTS} address={MCP_URL} />
      <section className="block"><h2>Questions to try</h2><ul className="asks">{QUESTIONS.map((question) => <li key={question}>{question}</li>)}</ul></section>
      <section className="block"><h2>Any other app</h2><p className="lede">Any app that supports remote MCP servers can use this address. It uses Streamable HTTP and needs no sign-in.</p><CopyText text={MCP_URL} label="Address" about="other" /></section>
      <section className="block" id="api"><h2>The API</h2>
        <p className="lede">The same answers as JSON, for your own code. Up to {API_PER_MINUTE} requests a minute. Tools like Postman can import the <a href="/api/v1/openapi.json">OpenAPI description</a>.</p>
        <CopyText text={`curl "${example}"`} label="Example" about="api" />
        <p className="caveat">Give a list by repeating its name (uses=clerk&amp;uses=stripe) and an amount of use as metric:amount (usage=emails:50000). Please credit {BRAND.name} where you publish the data.</p>
        <div className="calls">{OPERATIONS.map((item) => (
          <details key={item.name}><summary><code>{item.name}</code><span>{item.title}</span></summary>
            <p>{item.description}</p>
            {inputsOf(item.input).length ? <dl>{inputsOf(item.input).map((input) => <div key={input.name}><dt><code>{input.name}</code>{input.needed ? <small>required</small> : null}</dt><dd>{input.about ?? ({ billing: "monthly or yearly; monthly unless given", include_free_plans: "true or false; true unless given", tools: "Tools to price" } as Record<string, string>)[input.name]}</dd></div>)}</dl> : null}
            <p><a href={`/api/v1/${item.name}${EXAMPLES[item.name] ? `?${EXAMPLES[item.name]}` : ""}`} target="_blank" rel="noreferrer">See an example answer</a></p>
          </details>))}</div>
      </section>
    </>
  );
}

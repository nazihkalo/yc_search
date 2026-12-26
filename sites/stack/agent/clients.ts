import { BRAND, SITE_URL } from "../brand";

// How to connect each assistant, from its maker's own help pages (read 27 December 2026):
//   Claude       claude.com/docs/connectors/custom/remote-mcp
//   ChatGPT      help.openai.com/en/articles/12584461
//   Gemini       support.google.com/gemini/answer/17209137
//   Muse         meta.com/help/superintelligence/1687253048996149
//   Claude Code  code.claude.com/docs/en/mcp
//   Codex        learn.chatgpt.com/docs/extend/mcp
//   Cursor       cursor.com/docs/context/mcp/install-links

export const MCP_URL = `${SITE_URL}/mcp`;
const ID = "what-companies-use";
export type AgentClient = {
  id: string; name: string; /** Whose app it is, where the name does not say. */ maker?: string;
  steps: string[]; open?: { label: string; href: string };
  /** What to paste, when it is not just the address. */ paste?: { label: string; text: string };
  /** Who can use it, where that is not everyone. */ note?: string;
};
const cursorConfig = Buffer.from(JSON.stringify({ url: MCP_URL })).toString("base64");

export const CLIENTS: AgentClient[] = [
  { id: "claude", name: "Claude", open: { label: "Open Claude’s connectors", href: "https://claude.ai/customize/connectors" },
    steps: ["Choose Add, then Add custom connector.", "Paste the address and continue.", "Pick No sign-in, then Add."], note: "Works on every plan. The free plan allows one custom connector." },
  { id: "chatgpt", name: "ChatGPT", maker: "OpenAI", open: { label: "Open ChatGPT’s plugins", href: "https://chatgpt.com/plugins" },
    steps: ["Press the plus button, then Add custom MCP server.", "Name it, paste the address under Connection, and choose no authentication.", "Accept the notice and press Create as a plugin. In a chat, type @ to use it."], note: "OpenAI offers this on Business, Enterprise and Edu plans, on the web. An admin may need to add it." },
  { id: "gemini", name: "Gemini", maker: "Google", open: { label: "Open Gemini", href: "https://gemini.google.com" },
    steps: ["Open Settings, then Connected Apps.", "Under Custom apps, paste the address and press Next.", "In a chat, type @ to use it."], note: "Google offers this to adults in the US with a personal account, in English, with History on." },
  { id: "muse", name: "Muse", maker: "Meta", open: { label: "Open Muse", href: "https://muse.ai" },
    steps: ["Send Muse the message below.", "Follow its steps to finish the custom connector."], paste: { label: "Message", text: `Create a custom connector called ${BRAND.name}. It is an MCP server at ${MCP_URL} (Streamable HTTP). It only reads data and needs no sign-in or key.` } },
  { id: "claude-code", name: "Claude Code", steps: ["Run this in a terminal. It is then there in every project."], paste: { label: "Command", text: `claude mcp add --transport http --scope user ${ID} ${MCP_URL}` } },
  { id: "codex", name: "Codex", steps: ["Run this in a terminal."], paste: { label: "Command", text: `codex mcp add ${ID} --url ${MCP_URL}` } },
  { id: "cursor", name: "Cursor", open: { label: "Add to Cursor", href: `cursor://anysphere.cursor-deeplink/mcp/install?name=${ID}&config=${encodeURIComponent(cursorConfig)}` },
    steps: ["Press the button and confirm in Cursor.", "Or paste the address as a new MCP server in Cursor’s settings."] },
];

/** Questions the data answers well, to try first. */
export const QUESTIONS = ["Which databases do AI startups use most?", "Which YC companies use Clerk but not Auth0?", "What would 100,000 emails a month cost on Resend and Loops?"];

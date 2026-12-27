# API and MCP server

whatcompaniesuse.com answers agents and other software from the same data as its pages. Free, read-only, no key.

- MCP server: `https://whatcompaniesuse.com/mcp` (Streamable HTTP, keeps nothing between requests)
- API: `GET https://whatcompaniesuse.com/api/v1/<name>`, described at `/api/v1/openapi.json`
- Guide for people: `/agents`, linked from the MCP button in the top bar

## How it is built

`sites/stack/agent/operations.ts` holds the list of questions: name, description, inputs (zod) and the function that answers. The API, the MCP server, the OpenAPI description, the `/agents` page and `llms.txt` are all made from it, so adding an entry there adds it everywhere. Give it an example in `app/agents/page.tsx`.

- `resolve.ts` turns names ("postgres", "ramp.com") into records. An `AskError` is shown to the caller; any other error is logged and answered with a general message.
- `query-string.ts` reads inputs from a web address. An unknown input is refused, not ignored.
- `serve.ts` has the MCP server, CORS and the limits.
- `clients.ts` has the steps for each assistant and the help page each came from. Those pages change; check them when a step stops matching.

## Limits

60 API requests a minute for each address, 1,200 for the MCP server, because a hosted assistant calls for all its users from a few addresses. Counts are kept in memory. Lists stop at 50 rows a page.

The log has one line for each question (`agent mcp top_tools 12ms`), never what was asked.

## Trying it

```bash
npm run stack:dev
curl "http://localhost:3100/api/v1/top_tools?category=app-db&group=ai"
claude mcp add --transport http wcu-local http://localhost:3100/mcp
```

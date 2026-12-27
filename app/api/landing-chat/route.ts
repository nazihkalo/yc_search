import { streamText } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getChatModel } from "../../../lib/agent/model";
import { searchCompanies } from "../../../lib/agent/retrieval";
import { checkAndIncrementAnonChat, extractClientIp, hashIp } from "../../../lib/rate-limit";

export const runtime = "nodejs";

const bodySchema = z.object({
  question: z.string().trim().min(3).max(500),
});

const SYSTEM_PROMPT = `You are an analyst helping someone evaluate a startup idea against the YC universe.
You have a short list of YC companies retrieved by semantic search for their question. Use ONLY the
provided context — never invent companies, never speculate beyond what's in the snippets.

Style: 4-6 sentences max. Plainspoken. Lead with the most relevant 2-3 companies, mention them by
name, and briefly say what makes each one relevant. Close with one line on whether the idea looks
crowded, contested, or wide-open based on the matches.

Do not include URLs in your answer — citation cards render separately.`;

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await request.json());
    const ip = extractClientIp(request);
    const ipHash = hashIp(ip);
    const decision = await checkAndIncrementAnonChat(ipHash);
    if (!decision.allowed) {
      return NextResponse.json(
        {
          error: "rate_limited",
          message: "Free preview is limited to one question. Sign up to keep asking.",
          resetAt: decision.resetAt,
        },
        { status: 429 },
      );
    }

    const found = await searchCompanies({ query: body.question }, { limit: 4 });

    const citations = found.companies.slice(0, 3).map((row) => ({
      id: row.id,
      name: row.name,
      logoUrl: row.logoUrl,
      slug: row.slug,
      batch: row.batch,
      industry: row.industry,
      oneLiner: row.oneLiner,
      ycProfileUrl: row.ycUrl,
      websiteUrl: row.website,
    }));

    const contextString = found.companies.length === 0
      ? "No matching companies found in the YC index."
      : found.companies
          .map((row, idx) => {
            const header = `[${idx + 1}] ${row.name}${row.batch ? ` (${row.batch})` : ""}${
              row.industry ? ` — ${row.industry}` : ""
            }${row.location ? ` — ${row.location}` : ""}`;
            return `${header}\n${row.oneLiner || "(no description)"}`;
          })
          .join("\n\n");

    const result = streamText({
      model: getChatModel(),
      instructions: SYSTEM_PROMPT,
      prompt: `Question: ${body.question}\n\nYC companies retrieved:\n\n${contextString}`,
      maxOutputTokens: 600,
      reasoning: "none",
      abortSignal: request.signal,
    });

    const encoder = new TextEncoder();
    const sse = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };
        try {
          send("citations", citations);
          for await (const delta of result.textStream) {
            if (delta) {
              send("delta", delta);
            }
          }
          send("done", {});
        } catch (error) {
          const message = error instanceof Error ? error.message : "Stream error";
          send("error", { message });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(sse, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

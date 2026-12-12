import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlan } from "../../../../../lib/auth";
import { setMessageFeedback } from "../../../../../lib/chat-store";

const bodySchema = z.object({
  messageId: z.string().min(1).max(200),
  rating: z.enum(["up", "down"]).nullable(),
  comment: z.string().trim().max(2000).optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  try {
    const { userId, allowed } = await requirePlan("free");
    if (!allowed || !userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const body = bodySchema.parse(await request.json());
    const saved = await setMessageFeedback(userId, id, body.messageId, body.rating, body.comment);
    if (!saved) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

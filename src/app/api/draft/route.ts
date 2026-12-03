import { draftWithClaude } from "@/lib/claude";
import { draftWithRules, type DraftRequest } from "@/lib/engine";

import { connection } from "next/server";

export async function POST(request: Request) {
  let req: DraftRequest;
  try {
    req = await request.json();
    if (!req?.lead?.messages || !Array.isArray(req.slots)) throw new Error("bad request");
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (key) {
    try {
      return Response.json(await draftWithClaude(req, key));
    } catch (err) {
      const draft = draftWithRules(req);
      draft.reasoning.unshift(`Claude draft rejected (${(err as Error).message}); used the rules engine instead`);
      return Response.json(draft);
    }
  }
  return Response.json(draftWithRules(req));
}

export async function GET() {
  await connection(); // read the env var at request time, not at build time
  return Response.json({ engine: process.env.ANTHROPIC_API_KEY ? "claude" : "rules" });
}

/**
 * Optional Claude engine. Used only when ANTHROPIC_API_KEY is set on the server.
 * Claude writes the reply; our code still owns the facts (inventory, times)
 * and checks the answer before it can be shown.
 */
import { DEALER, INVENTORY } from "./inventory";
import { formatSlot } from "./slots";
import { draftWithRules, pricesAreSafe, type DraftRequest } from "./engine";
import type { Draft, Intent } from "./types";

const INTENTS: Intent[] = ["availability", "test_drive", "price", "trade_in", "financing", "service", "complaint", "missed_call", "confirm", "general"];

export async function draftWithClaude(req: DraftRequest, apiKey: string): Promise<Draft> {
  // The rules engine runs first: it gives Claude the facts and is our fallback.
  const base = draftWithRules(req);
  const { lead, slots, now, timeZone } = req;

  const offered = (lead.offeredSlots ?? []).map((s, i) => `${i + 1}. ${formatSlot(s, "en", now, timeZone)} [${s.start}]`);
  const open = slots.map((s, i) => `${i + 1}. ${formatSlot(s, "en", now, timeZone)} [${s.start}]`);

  const system = `You are the first-response assistant for ${DEALER.name}, a used-car dealership in ${DEALER.city}.
You draft ONE SMS reply to a sales lead. Rules:
- Under 320 characters. Warm, plain, no emojis, no hype.
- Reply in the customer's language (English or French).
- Only state vehicle facts and prices that appear in the inventory JSON. Never invent a price, discount, trade-in value, interest rate or payment.
- Never promise financing approval. Financing questions: offer a call with the finance manager and set escalate.
- Complaints or angry customers: apologise, say a manager will call today, no sales pitch, set escalate.
- If a requested vehicle is sold or pending, say so and suggest up to two similar AVAILABLE vehicles.
- To book a visit, offer two or three of the OPEN TIMES exactly as written. If the customer is choosing one of the PREVIOUSLY OFFERED times, confirm it and set bookSlot to its ISO value.
Return ONLY JSON: {"intent": one of ${JSON.stringify(INTENTS)}, "vehicleStock": string|null, "score": 0-100 (how likely to buy soon), "reply": string, "escalate": null|{"reason": string}, "bookSlot": null|ISO string, "reasoning": [up to 4 short strings]}`;

  const user = `INVENTORY: ${JSON.stringify(INVENTORY.map((v) => ({ ...v, aliases: undefined })))}
OPEN TIMES:\n${open.join("\n")}
PREVIOUSLY OFFERED TIMES:\n${offered.join("\n") || "none"}
LEAD: name=${lead.name}, source=${lead.source}
CONVERSATION (oldest first):
${lead.messages.map((m) => `${m.from.toUpperCase()}: ${m.text}`).join("\n")}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
      max_tokens: 700,
      system,
      messages: [{ role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Claude API ${res.status}`);

  const data = await res.json();
  const text: string = data?.content?.find((c: { type: string }) => c.type === "text")?.text ?? "";
  const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));

  // Guardrails: anything that fails falls back to the rules draft.
  if (typeof json.reply !== "string" || !json.reply.trim()) throw new Error("empty reply");
  if (json.reply.length > 480) throw new Error("reply too long");
  if (!pricesAreSafe(json.reply)) throw new Error("reply mentioned a price that is not in inventory");

  const vehicle = INVENTORY.find((v) => v.stock === json.vehicleStock) ?? null;
  const intent: Intent = INTENTS.includes(json.intent) ? json.intent : base.intent;
  const bookSlot = (lead.offeredSlots ?? []).find((s) => s.start === json.bookSlot) ?? null;

  return {
    ...base,
    engine: "claude",
    intent,
    intents: Array.from(new Set([intent, ...base.intents])),
    vehicle: vehicle ?? base.vehicle,
    score: Number.isFinite(json.score) ? Math.max(1, Math.min(99, Math.round(json.score))) : base.score,
    reply: json.reply.trim(),
    escalate: json.escalate?.reason ? { reason: String(json.escalate.reason) } : base.escalate,
    bookSlot: bookSlot ?? (intent === "confirm" ? base.bookSlot : null),
    reasoning: [
      ...(Array.isArray(json.reasoning) ? json.reasoning.slice(0, 4).map(String) : []),
      "Checked: every price in the reply exists in inventory",
    ],
  };
}

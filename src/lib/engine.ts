/**
 * Rules engine: reads a lead and drafts the first SMS reply.
 * It always works (no API key needed) and is also the safety net
 * when the Claude engine fails or breaks a guardrail.
 */
import { DEALER, INVENTORY, km, money, vehicleName } from "./inventory";
import { formatSlot } from "./slots";
import type { Draft, Intent, Lang, Lead, Slot, Source, Vehicle } from "./types";

export interface DraftRequest {
  lead: Lead;
  slots: Slot[];
  now: number;
  timeZone?: string;
}

const FR_WORDS = /\b(bonjour|salut|est-ce|disponible|voiture|je|j'|j’|essayer|merci|prix|combien|financement|crédit|échange|oui|parfait|camion|demain)\b/i;

const INTENT_PATTERNS: [Intent, RegExp][] = [
  ["complaint", /frustrat|angry|unacceptable|nobody (called|got back)|never (called|heard)|terrible|complain|disappoint|ridiculous|pas content|inacceptable|déçu/i],
  ["financing", /financ|approv|credit|loan|monthly|payment|down ?payment|lease|crédit|prêt|paiement/i],
  ["trade_in", /trade|échange|reprise/i],
  ["test_drive", /test ?drive|see it|look at it|check it out|come (in|by|see)|visit|essayer|voir (le|la|l)/i],
  ["availability", /available|in stock|still (have|there|for sale)|sold yet|disponible|encore là/i],
  ["price", /price|how much|cost|\$|budget|under \d|best deal|prix|combien/i],
  ["service", /oil change|service (appointment|department)|repair|brakes?|tires?|recall|entretien/i],
];

// Highest priority first: what the reply should lead with.
const PRIORITY: Intent[] = ["complaint", "confirm", "reschedule", "thanks", "financing", "trade_in", "test_drive", "availability", "price", "service", "missed_call", "general"];

export const INTENT_LABEL: Record<Intent, string> = {
  availability: "Availability",
  test_drive: "Test drive",
  price: "Price",
  trade_in: "Trade-in",
  financing: "Financing",
  service: "Service",
  complaint: "Complaint",
  missed_call: "Missed call",
  confirm: "Booking reply",
  reschedule: "Picking a time",
  thanks: "Thank-you",
  general: "General question",
};

const SOURCE_BASE: Record<Source, number> = { web: 55, sms: 50, facebook: 45, missed_call: 60 };

export function detectLang(text: string): Lang {
  return FR_WORDS.test(text) ? "fr" : "en";
}

export function detectIntents(text: string): Intent[] {
  return INTENT_PATTERNS.filter(([, re]) => re.test(text)).map(([i]) => i);
}

function compact(s: string) {
  return s.toLowerCase().replace(/[\s\-]/g, "");
}

/** Finds the inventory vehicle a message is about, if any. */
export function matchVehicle(text: string): Vehicle | null {
  const c = compact(text);
  const years = [...text.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  let best: { v: Vehicle; score: number } | null = null;
  for (const v of INVENTORY) {
    if (!v.aliases.some((a) => c.includes(compact(a)))) continue;
    let score = 1;
    if (years.includes(v.year)) score += 1;
    if (c.includes(compact(v.make))) score += 0.5;
    if (!best || score > best.score) best = { v, score };
  }
  return best?.v ?? null;
}

function budgetOf(text: string): number | null {
  const m = text.match(/(?:under|below|less than|max|budget(?: of| is)?|moins de)\s*\$?\s*(\d{1,3}(?:[,\s]?\d{3})*|\d+)\s*(k)?/i);
  if (!m) return null;
  let n = Number(m[1].replace(/[,\s]/g, ""));
  if (m[2] || n < 1000) n *= 1000;
  return n;
}

function typeOf(text: string): Vehicle["type"] | null {
  if (/\b(suv|crossover|vus)\b/i.test(text)) return "suv";
  if (/\b(truck|pickup|camion)\b/i.test(text)) return "truck";
  if (/\b(ev|evs|electric|électrique)\b/i.test(text)) return "ev";
  if (/\b(sedan|car|berline)\b/i.test(text)) return "sedan";
  return null;
}

/** Up to two available vehicles similar to what the customer wants, inside their budget if they gave one. */
export function alternativesFor(target: Vehicle | null, type: Vehicle["type"] | null, budget: number | null): Vehicle[] {
  const wantType = target?.type ?? type;
  const refPrice = budget ?? target?.price ?? null;
  let pool = INVENTORY.filter((v) => v.status === "available" && v.stock !== target?.stock);
  if (wantType) pool = pool.filter((v) => v.type === wantType);
  if (budget) {
    const within = pool.filter((v) => v.price <= budget);
    if (within.length) pool = within;
  }
  if (refPrice) pool.sort((a, b) => Math.abs(a.price - refPrice) - Math.abs(b.price - refPrice));
  return pool.slice(0, 2);
}

function slotHour(slot: Slot, timeZone?: string): number {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date(slot.start)));
}

/** If the customer is answering our offered times, which slot did they pick? */
export function pickedSlot(text: string, offered: Slot[] | undefined, now: number, timeZone?: string): Slot | null {
  if (!offered?.length) return null;
  const t = text.toLowerCase().trim();

  // "2" or "option 2"
  const digit = t.match(/^(?:option\s*)?#?([1-3])(?!\d|\s*(?::|am|pm|h\b|o'?clock))/);
  if (digit && t.length <= 24) return offered[Number(digit[1]) - 1] ?? null;

  // "Saturday", "tomorrow at 3pm": every part they mention must match
  const pref = timePref(t, now, timeZone);
  if (pref) return offered.find(pref.test) ?? null;

  // "10 works"
  const bare = t.match(/\b(\d{1,2})(?!\d)(?::(\d{2}))?\b/);
  if (bare) {
    const h = Number(bare[1]);
    const found = offered.find((s) => {
      const sh = slotHour(s, timeZone);
      return sh === h || sh === h + 12;
    });
    if (found) return found;
  }

  if (/^(yes|yeah|yep|sure|ok(ay)?|sounds good|perfect|works|that works|first one|oui|parfait|d'accord|ça marche)\b/.test(t)) return offered[0];
  return null;
}

interface TimePref {
  label: string;
  test: (s: Slot) => boolean;
}

/** Reads when the customer wants to come in ("this weekend", "after work", "Saturday at 3pm"). */
export function timePref(text: string, now: number, timeZone?: string): TimePref | null {
  const t = text.toLowerCase();
  const tests: ((s: Slot) => boolean)[] = [];
  const labels: string[] = [];
  const wd = (s: Slot) => new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(new Date(s.start)).toLowerCase();
  const day = (s: Slot) => formatSlot(s, "en", now, timeZone).split(" at ")[0];

  if (/weekend|fin de semaine|week-end/.test(t)) {
    tests.push((s) => ["saturday", "sunday"].includes(wd(s)));
    labels.push("weekend");
  } else if (/\b(tomorrow|demain)\b/.test(t)) {
    tests.push((s) => day(s) === "tomorrow");
    labels.push("tomorrow");
  } else if (/\b(today|tonight|aujourd|ce soir)/.test(t)) {
    tests.push((s) => day(s) === "today");
    labels.push("today");
  } else {
    const days: [string, RegExp][] = [
      ["monday", /\b(monday|mon|lundi)\b/], ["tuesday", /\b(tuesday|tues?|mardi)\b/], ["wednesday", /\b(wednesday|wed|mercredi)\b/],
      ["thursday", /\b(thursday|thur?s?|jeudi)\b/], ["friday", /\b(friday|fri|vendredi)\b/], ["saturday", /\b(saturday|sat|samedi)\b/], ["sunday", /\b(sunday|sun|dimanche)\b/],
    ];
    const hit = days.find(([, re]) => re.test(t));
    if (hit) {
      tests.push((s) => wd(s) === hit[0]);
      labels.push(hit[0][0].toUpperCase() + hit[0].slice(1));
    }
  }

  const hour = (s: Slot) => Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date(s.start)));
  const exact = t.match(/\b(\d{1,2})(?!\d)(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.|h)\b/);
  if (exact) {
    let h = Number(exact[1]);
    if (/p/.test(exact[2]) && h < 12) h += 12;
    tests.push((s) => hour(s) === h);
    labels.push(`around ${exact[1]}${exact[2]}`);
  } else if (/after work|evening|tonight|ce soir|après le travail|soir/.test(t)) {
    tests.push((s) => hour(s) >= 17);
    labels.push("evening");
  } else if (/morning|matin/.test(t)) {
    tests.push((s) => hour(s) < 12);
    labels.push("morning");
  } else if (/afternoon|après-midi/.test(t)) {
    tests.push((s) => hour(s) >= 12 && hour(s) < 17);
    labels.push("afternoon");
  }

  if (!tests.length) return null;
  return { label: labels.join(", "), test: (s) => tests.every((fn) => fn(s)) };
}

/** Three times to offer: the ones that fit the customer's preference, max two per day. */
export function chooseSlots(all: Slot[], pref: TimePref | null, timeZone?: string): { slots: Slot[]; matched: boolean } {
  const fitting = pref ? all.filter(pref.test) : all;
  const pool = fitting.length ? fitting : all;
  const perDay = new Map<string, number>();
  const out: Slot[] = [];
  for (const s of pool) {
    const k = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(s.start));
    if ((perDay.get(k) ?? 0) >= 2) continue;
    perDay.set(k, (perDay.get(k) ?? 0) + 1);
    out.push(s);
    if (out.length === 3) break;
  }
  return { slots: out, matched: !pref || fitting.length > 0 };
}

function listTimes(items: string[], lang: Lang, max: number) {
  const xs = items.slice(0, max);
  const or = lang === "fr" ? " ou " : " or ";
  return xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + or + xs.at(-1);
}

function firstName(lead: Lead) {
  if (!lead.name || /unknown/i.test(lead.name)) return "";
  return lead.name.split(" ")[0];
}

const SIGN = { en: `– ${DEALER.name}`, fr: `– ${DEALER.name}` };

/** Builds the full draft with plain rules. */
export function draftWithRules(req: DraftRequest): Draft {
  const { lead, slots, now, timeZone } = req;
  const customerMsgs = lead.messages.filter((m) => m.from === "customer");
  const last = customerMsgs.at(-1)?.text ?? "";
  const allText = customerMsgs.map((m) => m.text).join(" \n ");
  const lang = detectLang(allText || "");
  const name = firstName(lead);
  const hi = lang === "fr" ? (name ? `Bonjour ${name}` : "Bonjour") : name ? `Hi ${name}` : "Hi";
  const reasoning: string[] = [];

  // 1. Intent
  let intents = detectIntents(last);
  const booking = pickedSlot(last, lead.offeredSlots, now, timeZone);
  const pref = timePref(last, now, timeZone);
  if (booking && !intents.includes("complaint")) intents = ["confirm", ...intents];
  else if (!booking && pref && (lead.offeredSlots?.length || lead.appointment) && !intents.includes("complaint")) intents = ["reschedule", ...intents];
  if (!last && lead.source === "missed_call") intents = ["missed_call"];
  if (lead.appointment && !booking && /^(thanks|thank you|thx|great|perfect|awesome|see you|merci|parfait|super)\b/i.test(last.trim()) && !intents.includes("complaint"))
    intents = ["thanks"];
  if (!intents.length) intents = ["general"];
  const intent = PRIORITY.find((p) => intents.includes(p)) ?? "general";
  reasoning.push(`Intent: ${intents.map((i) => INTENT_LABEL[i]).join(" + ")}`);
  if (lang === "fr") reasoning.push("Customer wrote in French, so the reply is in French");

  // 2. Vehicle (look at the latest message first, then the rest of the thread)
  const vehicle = matchVehicle(last) ?? matchVehicle(allText);
  const budget = budgetOf(allText);
  const wantType = typeOf(allText);
  let alternatives: Vehicle[] = [];
  if (vehicle) {
    reasoning.push(`Matched ${vehicleName(vehicle, true)} (stock ${vehicle.stock}), status: ${vehicle.status}`);
    if (vehicle.status !== "available") {
      alternatives = alternativesFor(vehicle, wantType, budget);
      if (alternatives.length) reasoning.push(`Offered similar vehicles: ${alternatives.map((a) => `${a.model} ${money(a.price)}`).join(", ")}`);
    }
  } else if (wantType || budget) {
    alternatives = alternativesFor(null, wantType, budget);
    reasoning.push(`No exact vehicle named; suggesting ${alternatives.map((a) => a.model).join(" and ") || "nothing"} from inventory`);
  }
  if (budget) reasoning.push(`Budget detected: ${money(budget)}`);

  // 3. Times that fit what the customer asked for
  const chosen = chooseSlots(slots, pref, timeZone);
  const s = chosen.slots.map((x) => formatSlot(x, lang, now, timeZone));
  const two = listTimes(s, lang, 2);
  const three = listTimes(s, lang, 3);
  if (pref) reasoning.push(chosen.matched ? `Customer prefers: ${pref.label}; offered matching times` : `Customer asked for ${pref.label}, but nothing is open then; offered the nearest times`);

  // 4. Escalation rules
  let escalate: Draft["escalate"] = null;
  if (intent === "complaint") escalate = { reason: "Unhappy customer. A manager should call; the AI only sends an apology." };
  else if (intents.includes("financing")) escalate = { reason: "Financing question. Hand off to the finance manager; no approvals or rates promised by text." };

  // 5. Score
  let score = SOURCE_BASE[lead.source];
  if (intents.includes("test_drive")) score += 20;
  if (intents.includes("availability")) score += 12;
  if (intents.includes("confirm")) score += 30;
  if (intents.includes("trade_in")) score += 10;
  if (intents.includes("financing")) score += 5;
  if (vehicle) score += 8;
  if (intent === "complaint") score = 25;
  if (lead.appointment && intent !== "complaint") score = Math.max(score, 90);
  score = Math.max(5, Math.min(99, score));

  // 6. Reply text
  const v = vehicle;
  const vLine = (x: Vehicle) => `${vehicleName(x)} ${x.trim} (${km(x.km, lang)}, ${money(x.price, lang)})`;
  const altLine = alternatives.length
    ? alternatives.map((a) => `${vehicleName(a)} at ${money(a.price)}`).join(lang === "fr" ? " et un " : " and a ")
    : "";
  const altLineFr = alternatives.length ? alternatives.map((a) => `${vehicleName(a)} à ${money(a.price, "fr")}`).join(" et un ") : "";
  const many = alternatives.length > 1;

  let reply = "";
  let bookSlot: Slot | null = null;
  const T = (en: string, fr: string) => (lang === "fr" ? fr : en);

  switch (intent) {
    case "complaint":
      reply = T(
        `${hi}, I'm really sorry. That's not the experience we want for you. I've flagged this to our manager and someone will call you today. ${SIGN.en}`,
        `${hi}, je suis vraiment désolé. Ce n'est pas l'expérience que nous voulons vous offrir. J'ai avisé notre gérant et quelqu'un vous appellera aujourd'hui. ${SIGN.fr}`,
      );
      break;

    case "confirm":
      bookSlot = booking;
      reply = T(
        `You're all set${name ? `, ${name}` : ""}! See you ${formatSlot(booking!, "en", now, timeZone)} at ${DEALER.address}.${v ? ` We'll have the ${v.model} ready for you.` : ""} Reply here if anything changes. ${SIGN.en}`,
        `C'est confirmé${name ? `, ${name}` : ""}! On se voit ${formatSlot(booking!, "fr", now, timeZone)} au ${DEALER.address}.${v ? ` Le ${v.model} sera prêt pour vous.` : ""} Écrivez-nous ici si quelque chose change. ${SIGN.fr}`,
      );
      reasoning.push("Customer picked one of the offered times, so we confirm the booking");
      break;

    case "thanks":
      reply = T(
        `You're welcome${name ? `, ${name}` : ""}! See you ${formatSlot(lead.appointment!, "en", now, timeZone)}. ${SIGN.en}`,
        `Avec plaisir${name ? `, ${name}` : ""}! On se voit ${formatSlot(lead.appointment!, "fr", now, timeZone)}. ${SIGN.fr}`,
      );
      break;

    case "reschedule":
      reply = chosen.matched
        ? T(
            chosen.slots.length > 1
              ? `No problem${name ? `, ${name}` : ""}! I can do ${three}. Which one works best?`
              : `No problem${name ? `, ${name}` : ""}! I can do ${three}. Does that work?`,
            chosen.slots.length > 1
              ? `Pas de problème${name ? `, ${name}` : ""}! Je peux ${three}. Lequel vous convient le mieux?`
              : `Pas de problème${name ? `, ${name}` : ""}! Je peux ${three}. Est-ce que ça vous convient?`,
          )
        : T(
            `Sorry${name ? `, ${name}` : ""}, we don't have an opening then. The closest times are ${three}. Would one of those work?`,
            `Désolé${name ? `, ${name}` : ""}, nous n'avons pas de disponibilité à ce moment. Les plus proches sont ${three}. Est-ce que l'une d'elles vous convient?`,
          );
      break;

    case "financing":
      reply = T(
        `${hi}, thanks for reaching out! We work with lenders for all kinds of credit situations, and our finance manager can go over your options. I can't promise an approval by text, but a quick call usually gets you a clear answer. Does ${two} work for a call?`,
        `${hi}, merci de nous écrire! Nous travaillons avec des prêteurs pour toutes sortes de situations de crédit, et notre directeur financier peut vous présenter vos options. Je ne peux pas promettre une approbation par texto, mais un court appel donne vite une réponse claire. Est-ce que ${two} vous convient pour un appel?`,
      );
      break;

    case "trade_in":
      reply = T(
        `${hi}! Happy to look at your trade. A firm number needs a quick 15-minute appraisal in person, so I won't guess by text.${v && v.status === "available" ? ` The ${vehicleName(v)} is still available at ${money(v.price)}.` : ""} Could you come by ${two}?`,
        `${hi}! Avec plaisir pour votre échange. Pour un montant ferme, il faut une évaluation de 15 minutes sur place, alors je ne veux pas deviner par texto.${v && v.status === "available" ? ` Le ${vehicleName(v)} est encore disponible à ${money(v.price, "fr")}.` : ""} Pourriez-vous passer ${two}?`,
      );
      break;

    case "missed_call":
      reply = T(
        `Hi, this is ${DEALER.name}. Sorry we missed your call! How can we help? You can reply here by text, or pick a time for a call back: ${two}.`,
        `Bonjour, ici ${DEALER.name}. Désolé d'avoir manqué votre appel! Comment pouvons-nous vous aider? Répondez ici par texto ou choisissez un moment pour qu'on vous rappelle : ${two}.`,
      );
      break;

    case "service":
      reply = T(
        `${hi}, thanks for reaching out! I'll pass this to our service team. The next openings I see are ${two}. Want me to book one?`,
        `${hi}, merci de nous écrire! Je transmets votre demande à notre équipe du service. Les prochaines disponibilités sont ${two}. Voulez-vous que j'en réserve une?`,
      );
      break;

    case "test_drive":
    case "availability":
    case "price": {
      if (v && v.status === "available") {
        const wantsDrive = intents.includes("test_drive");
        reply = T(
          `${hi}, thanks for reaching out! Yes, the ${vLine(v)} is still available. ${wantsDrive ? `Happy to set up a test drive: I can do ${three}.` : `Want to come see it? I can do ${two}.`} Just reply with the time that works.`,
          `${hi}, merci de nous écrire! Oui, le ${vLine(v)} est encore disponible. ${wantsDrive ? `Je peux organiser un essai routier ${three}.` : `Voulez-vous venir le voir? Je peux ${two}.`} Répondez simplement avec le moment qui vous convient.`,
        );
      } else if (v) {
        const state = v.status === "sold" ? T("just sold, sorry", "vient d'être vendu, désolé") : T("has a deal pending", "a une vente en attente");
        reply = T(
          `${hi}, thanks for asking about the ${vehicleName(v)}. That one ${state}!${altLine ? ` We do have a ${altLine}.` : ""} Want to come see ${many ? "them" : "it"}? I can do ${two}.`,
          `${hi}, merci pour votre intérêt pour le ${vehicleName(v)}. Celui-ci ${state}!${altLineFr ? ` Nous avons un ${altLineFr}.` : ""} Voulez-vous venir ${many ? "les" : "le"} voir? Je peux ${two}.`,
        );
      } else if (alternatives.length) {
        reply = T(
          `${hi}, thanks for reaching out! ${many ? "A couple of options" : "A good option"} on our lot right now: a ${altLine}. Want to come see ${many ? "them" : "it"}? I can do ${two}.`,
          `${hi}, merci de nous écrire! ${many ? "Quelques options" : "Une bonne option"} sur notre terrain en ce moment : un ${altLineFr}. Voulez-vous venir ${many ? "les" : "le"} voir? Je peux ${two}.`,
        );
      } else {
        reply = T(
          `${hi}, thanks for reaching out! Which vehicle are you looking at? Send me the model or a link and I'll check it right away.`,
          `${hi}, merci de nous écrire! Quel véhicule vous intéresse? Envoyez-moi le modèle ou un lien et je vérifie tout de suite.`,
        );
      }
      break;
    }

    default:
      reply = T(
        `${hi}, thanks for reaching out to ${DEALER.name}! What can I help with: a specific vehicle, a trade-in or financing? Happy to help by text.`,
        `${hi}, merci d'avoir contacté ${DEALER.name}! Comment puis-je vous aider : un véhicule précis, un échange ou du financement? Je peux vous aider par texto.`,
      );
  }

  if (!["complaint", "confirm", "general", "thanks"].includes(intent)) reasoning.push(`Offered times inside open hours (${s.slice(0, 3).join("; ")})`);
  reasoning.push("Only prices from the inventory list are quoted; no trade values or approvals promised");

  return { engine: "rules", lang, intent, intents, score, vehicle, alternatives, slots: chosen.slots, reply, escalate, bookSlot, reasoning };
}

/** Prices a reply is allowed to mention: the ones in our inventory. */
export function pricesAreSafe(reply: string): boolean {
  const allowed = new Set(INVENTORY.map((v) => v.price));
  const en = [...reply.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)/g)].map((m) => m[1]);
  const fr = [...reply.matchAll(/(\d{1,3}(?:[\s\u00a0\u202f]\d{3})+|\d+)\s?\$/g)].map((m) => m[1]);
  for (const raw of [...en, ...fr]) {
    const n = Number(raw.replace(/[,\s\u00a0\u202f]/g, ""));
    if (!allowed.has(n)) return false;
  }
  return true;
}

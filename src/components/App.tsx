"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Bot, CalendarCheck, Car, CheckCheck, Clock, Globe, Info, MessageSquare,
  MessagesSquare, PhoneMissed, Plus, RefreshCw, Send, Sparkles, TriangleAlert, X, Zap,
} from "lucide-react";
import { draftWithRules, INTENT_LABEL } from "@/lib/engine";
import { clock, duration, median, smsParts } from "@/lib/format";
import { DEALER, km, money, vehicleName } from "@/lib/inventory";
import { SAMPLE_INBOUND, seedLeads, uid } from "@/lib/seed";
import { AUTHOR, REPO_URL } from "@/lib/site";
import { formatSlot, nextSlots, shortSlot } from "@/lib/slots";
import type { Draft, Lead, Source, Vehicle } from "@/lib/types";

/* ---------- helpers ---------- */

const SOURCE: Record<Source, { label: string; Icon: typeof Globe }> = {
  web: { label: "Website form", Icon: Globe },
  missed_call: { label: "Missed call", Icon: PhoneMissed },
  sms: { label: "Text message", Icon: MessageSquare },
  facebook: { label: "Facebook", Icon: MessagesSquare },
};

/** A lead is waiting when the last thing that came in hasn't been answered. */
function waitingSince(l: Lead): number | null {
  const inbound = l.messages.filter((m) => m.from !== "system" || l.source === "missed_call");
  const last = inbound.at(-1);
  if (!last || last.from === "dealer") return null;
  return last.at;
}

function temperature(score: number) {
  if (score >= 75) return { label: "Hot", cls: "bg-[#ffe4d6] text-[#b2350b]" };
  if (score >= 55) return { label: "Warm", cls: "bg-amber-100 text-amber-800" };
  return { label: "Cold", cls: "bg-slate-100 text-slate-600" };
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/* ---------- app ---------- */

type Filter = "all" | "waiting" | "human" | "booked";

export default function App() {
  // This component only renders in the browser (see ClientApp), so timers start when the page opens.
  const [leads, setLeads] = useState<Lead[]>(() => seedLeads(Date.now()));
  const [selectedId, setSelectedId] = useState<string | null>(() => leads[0]?.id ?? null);
  const [now, setNow] = useState(() => Date.now());
  const [autopilot, setAutopilot] = useState(false);
  const [engine, setEngine] = useState<"claude" | "rules" | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [showNew, setShowNew] = useState(false);
  const [showIntro, setShowIntro] = useState(true);
  const [mobileThread, setMobileThread] = useState(false);
  const [pendingIds, setPendingIds] = useState<string[]>([]);

  const leadsRef = useRef(leads);
  useEffect(() => {
    leadsRef.current = leads;
  }, [leads]);
  const pending = useRef(new Set<string>());
  const sendTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    fetch("/api/draft").then((r) => r.json()).then((d) => setEngine(d.engine)).catch(() => setEngine("rules"));
    return () => clearInterval(iv);
  }, []);

  const patchLead = useCallback((id: string, fn: (l: Lead) => Lead) => {
    setLeads((ls) => ls.map((l) => (l.id === id ? fn(l) : l)));
  }, []);

  const requestDraft = useCallback(
    async (id: string) => {
      const lead = leadsRef.current.find((l) => l.id === id);
      if (!lead || pending.current.has(id)) return;
      pending.current.add(id);
      setPendingIds((p) => [...p, id]);
      const t = Date.now();
      const body = { lead: { ...lead, draft: undefined }, slots: nextSlots(t, DEALER, 28, 4), now: t, timeZone: tz() };
      let draft: Draft;
      try {
        const res = await fetch("/api/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error(String(res.status));
        draft = await res.json();
      } catch {
        draft = draftWithRules(body); // offline fallback, same engine as the server
      }
      pending.current.delete(id);
      setPendingIds((p) => p.filter((x) => x !== id));
      patchLead(id, (l) => (l.messages.length === lead.messages.length ? { ...l, draft } : l));
    },
    [patchLead],
  );

  const send = useCallback(
    (id: string, auto: boolean) => {
      sendTimers.current.delete(id);
      const t = Date.now();
      patchLead(id, (l) => {
        const d = l.draft;
        if (!d || !d.reply.trim()) return l;
        const offersTimes = !["complaint", "confirm", "general", "thanks"].includes(d.intent);
        let status: Lead["status"] = l.appointment ? "booked" : "replied";
        if (d.bookSlot) status = "booked";
        else if (d.escalate) status = "needs_human";
        return {
          ...l,
          status,
          draft: undefined,
          lastDraft: d,
          firstResponseAt: l.firstResponseAt ?? t,
          firstResponseAuto: l.firstResponseAt ? l.firstResponseAuto : auto,
          appointment: d.bookSlot ?? l.appointment,
          offeredSlots: d.bookSlot ? [] : offersTimes ? d.slots : l.offeredSlots,
          messages: [...l.messages, { id: uid("m"), from: "dealer", text: d.reply.trim(), at: t, auto }],
        };
      });
    },
    [patchLead],
  );

  const customerSays = useCallback(
    (id: string, text: string) => {
      if (!text.trim()) return;
      patchLead(id, (l) => ({
        ...l,
        name: l.name,
        draft: undefined,
        messages: [...l.messages, { id: uid("m"), from: "customer", text: text.trim(), at: Date.now() }],
      }));
    },
    [patchLead],
  );

  // Draft the open lead when it needs one.
  const selected = leads.find((l) => l.id === selectedId) ?? null;
  useEffect(() => {
    if (selected && waitingSince(selected) && !selected.draft && !pending.current.has(selected.id)) requestDraft(selected.id);
  }, [selected, requestDraft]);

  // Autopilot: draft and send every waiting lead within seconds.
  useEffect(() => {
    if (!autopilot) {
      sendTimers.current.forEach(clearTimeout);
      sendTimers.current.clear();
      return;
    }
    for (const l of leads) {
      if (!waitingSince(l)) continue;
      if (!l.draft) {
        if (!pending.current.has(l.id)) requestDraft(l.id);
      } else if (!sendTimers.current.has(l.id)) {
        sendTimers.current.set(l.id, setTimeout(() => send(l.id, true), 1400));
      }
    }
  }, [autopilot, leads, requestDraft, send]);

  /* ---------- stats ---------- */
  const stats = useMemo(() => {
    const answered = leads.filter((l) => l.firstResponseAt);
    const times = answered.map((l) => l.firstResponseAt! - l.receivedAt);
    const fast = times.filter((t) => t < 5 * 60 * 1000).length;
    return {
      waiting: leads.filter((l) => waitingSince(l)).length,
      median: median(times),
      fastPct: answered.length ? Math.round((fast / answered.length) * 100) : null,
      booked: leads.filter((l) => l.appointment).length,
      human: leads.filter((l) => l.status === "needs_human").length,
    };
  }, [leads]);

  const visible = leads
    .filter((l) =>
      filter === "all" ? true : filter === "waiting" ? !!waitingSince(l) : filter === "human" ? l.status === "needs_human" : !!l.appointment,
    )
    .sort((a, b) => {
      const wa = waitingSince(a), wb = waitingSince(b);
      if (!!wa !== !!wb) return wa ? -1 : 1;
      return b.receivedAt - a.receivedAt;
    });

  const addLead = (name: string, source: Source, text: string) => {
    const t = Date.now();
    const lead: Lead = {
      id: uid("lead"),
      name: name.trim() || "Unknown caller",
      phone: `(250) 555-01${String(Math.floor(Math.random() * 90) + 10)}`,
      source,
      receivedAt: t,
      status: "new",
      messages: source === "missed_call" && !text.trim()
        ? [{ id: uid("m"), from: "system", text: "Missed call · no voicemail", at: t }]
        : [{ id: uid("m"), from: "customer", text: text.trim(), at: t }],
    };
    setLeads((ls) => [lead, ...ls]);
    setSelectedId(lead.id);
    setMobileThread(true);
    setFilter("all");
    setShowNew(false);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)] lg:h-screen">
      {/* Header */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--line)] bg-white px-4 py-3 lg:px-6">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--ink)] text-white">
            <Zap size={16} className="text-[var(--accent)]" fill="currentColor" />
          </div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-tight">FirstReply</div>
            <div className="text-xs text-[var(--muted)]">{DEALER.name} · {DEALER.city}</div>
          </div>
        </div>
        <span
          title={engine === "claude" ? "Replies are drafted by Claude, then checked by code" : "No API key set: replies come from the built-in rules engine"}
          className="hidden items-center gap-1.5 rounded-full border border-[var(--line)] px-2.5 py-1 text-xs text-[var(--muted)] sm:inline-flex"
        >
          {engine === "claude" ? <Sparkles size={12} /> : <Bot size={12} />}
          {engine === "claude" ? "Engine: Claude + guardrails" : "Engine: rules (demo mode)"}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setAutopilot((a) => !a)}
            className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
              autopilot ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]" : "border-[var(--line)] bg-white hover:bg-slate-50"
            }`}
            aria-pressed={autopilot}
          >
            <span className={`relative h-4 w-7 rounded-full transition ${autopilot ? "bg-[var(--accent)]" : "bg-slate-300"}`}>
              <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${autopilot ? "left-3.5" : "left-0.5"}`} />
            </span>
            Autopilot
          </button>
          <button
            onClick={() => setShowNew(true)}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3 py-1.5 text-sm font-medium text-white hover:bg-black"
          >
            <Plus size={15} /> Simulate lead
          </button>
        </div>
      </header>

      {showIntro && (
        <div className="flex items-start gap-3 border-b border-[var(--line)] bg-[#fff8f3] px-4 py-3 text-sm lg:px-6">
          <Info size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <p className="max-w-4xl text-[13.5px] leading-relaxed text-[#5b3a26]">
            <b>Every minute a lead waits, it cools off.</b> This inbox drafts the first text in seconds: it matches the car to live inventory, offers real open
            times, replies in English or French, and hands money questions and upset customers to a person. Try it: open a lead and press <b>Send</b>, then
            answer as the customer (for example “10 works”). Or switch on <b>Autopilot</b> and watch the waiting timers clear. Sample data, fictional dealership.
          </p>
          <button onClick={() => setShowIntro(false)} className="ml-auto rounded p-1 text-[#5b3a26] hover:bg-black/5" aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Stats */}
      <section className="grid grid-cols-2 gap-px border-b border-[var(--line)] bg-[var(--line)] md:grid-cols-5">
        <Stat label="Waiting for a reply" value={String(stats.waiting)} tone={stats.waiting ? "warn" : "ok"} />
        <Stat label="Median first reply" value={stats.median === null ? "–" : duration(stats.median)} />
        <Stat label="Answered in under 5 min" value={stats.fastPct === null ? "–" : `${stats.fastPct}%`} />
        <Stat label="Appointments booked" value={String(stats.booked)} tone="ok" />
        <Stat label="Handed to a person" value={String(stats.human)} wide />
      </section>

      {/* Main */}
      <main className="grid min-h-0 flex-1 lg:grid-cols-[340px_minmax(0,1fr)_320px]">
        {/* Lead list */}
        <aside className={`min-h-0 flex-col border-r border-[var(--line)] bg-white ${mobileThread ? "hidden lg:flex" : "flex"}`}>
          <div className="flex gap-1 border-b border-[var(--line)] p-2">
            {(
              [
                ["all", "All"],
                ["waiting", `Waiting ${stats.waiting || ""}`],
                ["human", "Needs a person"],
                ["booked", "Booked"],
              ] as [Filter, string][]
            ).map(([f, label]) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${filter === f ? "bg-[var(--ink)] text-white" : "text-[var(--muted)] hover:bg-slate-100"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {visible.map((l) => (
              <LeadRow
                key={l.id}
                lead={l}
                now={now}
                active={l.id === selectedId}
                drafting={pendingIds.includes(l.id)}
                onClick={() => {
                  setSelectedId(l.id);
                  setMobileThread(true);
                }}
              />
            ))}
            {!visible.length && <li className="p-6 text-center text-sm text-[var(--muted)]">Nothing here right now.</li>}
          </ul>
        </aside>

        {/* Thread */}
        {selected ? (
          <>
            <Thread
              lead={selected}
              now={now}
              drafting={pendingIds.includes(selected.id)}
              autopilot={autopilot}
              hidden={!mobileThread}
              onBack={() => setMobileThread(false)}
              onEdit={(text) => patchLead(selected.id, (l) => (l.draft ? { ...l, draft: { ...l.draft, reply: text } } : l))}
              onSend={() => send(selected.id, false)}
              onRegenerate={() => {
                patchLead(selected.id, (l) => ({ ...l, draft: undefined }));
              }}
              onCustomer={(t) => customerSays(selected.id, t)}
              onResolve={() => patchLead(selected.id, (l) => ({ ...l, status: l.appointment ? "booked" : "replied" }))}
            />
            <Context lead={selected} now={now} hidden={!mobileThread} />
          </>
        ) : (
          <div className="hidden items-center justify-center text-sm text-[var(--muted)] lg:flex">Pick a lead</div>
        )}
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-white px-4 py-2 text-xs text-[var(--muted)] lg:px-6">
        <span>
          Built by {AUTHOR} for the Dealer Surge internship application. Sample data; Lakeshore Motors is fictional.
        </span>
        <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-[var(--ink)]">
          Source code
        </a>
      </footer>

      {showNew && <NewLeadDialog onClose={() => setShowNew(false)} onAdd={addLead} />}
    </div>
  );
}

/* ---------- pieces ---------- */

function Stat({ label, value, tone, wide }: { label: string; value: string; tone?: "ok" | "warn"; wide?: boolean }) {
  return (
    <div className={`bg-white px-4 py-3 lg:px-6 ${wide ? "col-span-2 md:col-span-1" : ""}`}>
      <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">{label}</div>
      <div
        className={`mt-0.5 font-mono text-xl font-semibold tabular-nums ${
          tone === "warn" ? "text-[var(--accent)]" : tone === "ok" ? "text-emerald-700" : ""
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function LeadRow({ lead, now, active, drafting, onClick }: { lead: Lead; now: number; active: boolean; drafting: boolean; onClick: () => void }) {
  const since = waitingSince(lead);
  const { Icon, label } = SOURCE[lead.source];
  const lastMsg = lead.messages.at(-1);
  const late = since !== null && now - since > 5 * 60 * 1000;
  return (
    <li>
      <button
        onClick={onClick}
        className={`flex w-full gap-3 border-b border-[var(--line)] px-4 py-3 text-left transition ${active ? "bg-[var(--accent-soft)]" : "hover:bg-slate-50"}`}
      >
        <div className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${since ? "bg-[var(--ink)] text-white" : "bg-slate-100 text-slate-500"}`}>
          <Icon size={14} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={`truncate text-sm ${since ? "font-semibold" : "font-medium"}`}>{lead.name}</span>
            <span className="ml-auto shrink-0 text-[11px] text-[var(--muted)]">{label}</span>
          </div>
          <p className="mt-0.5 truncate text-[13px] text-[var(--muted)]">
            {lastMsg?.from === "dealer" ? "You: " : ""}
            {lastMsg?.text}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap text-[11px]">
            {since !== null ? (
              <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono font-medium ${late ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                <Clock size={11} /> waiting {duration(now - since)}
              </span>
            ) : lead.firstResponseAt ? (
              <span className={`inline-flex items-center gap-1 font-mono ${lead.firstResponseAt - lead.receivedAt < 5 * 60 * 1000 ? "text-emerald-700" : "text-red-700"}`}>
                <CheckCheck size={12} /> first reply in {duration(lead.firstResponseAt - lead.receivedAt)}
                {lead.firstResponseAuto ? " · AI" : ""}
              </span>
            ) : null}
            {drafting && <span className="text-[var(--muted)]">drafting…</span>}
            {lead.status === "needs_human" && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">Needs a person</span>}
            {lead.appointment && <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-800">Booked</span>}
          </div>
        </div>
      </button>
    </li>
  );
}

function Thread(props: {
  lead: Lead;
  now: number;
  drafting: boolean;
  autopilot: boolean;
  hidden: boolean;
  onBack: () => void;
  onEdit: (t: string) => void;
  onSend: () => void;
  onRegenerate: () => void;
  onCustomer: (t: string) => void;
  onResolve: () => void;
}) {
  const { lead, now, drafting, autopilot } = props;
  const since = waitingSince(lead);
  const endRef = useRef<HTMLDivElement>(null);
  const [reply, setReply] = useState("");
  const { Icon, label } = SOURCE[lead.source];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lead.messages.length, lead.draft, drafting]);

  const fr = lead.messages.some((m) => m.from === "customer" && /bonjour|est-ce|disponible|merci|oui/i.test(m.text));
  const quick: string[] = lead.appointment
    ? [fr ? "Merci, à bientôt!" : "Thanks, see you then!", fr ? "Est-ce possible lundi plutôt?" : "Can we move it to Monday?"]
    : [
        ...(lead.offeredSlots ?? []).slice(0, 2).map((s) => (fr ? `Oui, ${shortSlot(s)}` : `${shortSlot(s)} works for me`)),
        fr ? "Avez-vous quelque chose la fin de semaine?" : "Can we do the weekend instead?",
        fr ? "Combien pour mon échange?" : "What would you give me for my trade?",
      ];

  return (
    <section className={`min-h-0 flex-col bg-[var(--bg)] ${props.hidden ? "hidden lg:flex" : "flex"}`}>
      <div className="flex items-center gap-3 border-b border-[var(--line)] bg-white px-4 py-3">
        <button onClick={props.onBack} className="rounded p-1 hover:bg-slate-100 lg:hidden" aria-label="Back to leads">
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0">
          <div className="truncate font-semibold">{lead.name}</div>
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <Icon size={12} /> {label} · {lead.phone} · came in {clock(lead.receivedAt)}
          </div>
        </div>
        {since !== null && (
          <div className="ml-auto text-right">
            <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Waiting</div>
            <div className={`font-mono text-lg font-semibold tabular-nums ${now - since > 5 * 60 * 1000 ? "text-red-600" : "text-amber-700"}`}>
              {duration(now - since)}
            </div>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-5 lg:px-8">
        {lead.messages.map((m) =>
          m.from === "system" ? (
            <div key={m.id} className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs text-[var(--muted)] ring-1 ring-[var(--line)]">
                <PhoneMissed size={12} /> {m.text} · {clock(m.at)}
              </span>
            </div>
          ) : (
            <div key={m.id} className={`flex ${m.from === "dealer" ? "justify-end" : "justify-start"}`}>
              <div className="max-w-[min(520px,85%)]">
                <div
                  className={`whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed ${
                    m.from === "dealer" ? "rounded-br-md bg-[var(--ink)] text-white" : "rounded-bl-md bg-white ring-1 ring-[var(--line)]"
                  }`}
                >
                  {m.text}
                </div>
                <div className={`mt-1 text-[11px] text-[var(--muted)] ${m.from === "dealer" ? "text-right" : ""}`}>
                  {clock(m.at)}
                  {m.auto ? " · sent by Autopilot" : m.from === "dealer" ? " · sent by staff" : ""}
                </div>
              </div>
            </div>
          ),
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-[var(--line)] bg-white p-3 lg:p-4">
        {since !== null ? (
          lead.draft ? (
            <DraftBox draft={lead.draft} autopilot={autopilot} onEdit={props.onEdit} onSend={props.onSend} onRegenerate={props.onRegenerate} />
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-sm text-[var(--muted)]">
              <RefreshCw size={14} className={drafting ? "animate-spin" : ""} /> Drafting a reply…
            </div>
          )
        ) : (
          <div>
            {lead.status === "needs_human" && (
              <div className="mb-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                <TriangleAlert size={14} /> A holding reply went out. This one is waiting for a manager.
                <button onClick={props.onResolve} className="ml-auto rounded-md bg-white px-2 py-1 text-xs font-medium ring-1 ring-amber-200 hover:bg-amber-100">
                  Mark handled
                </button>
              </div>
            )}
            <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">Play the customer</div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {quick.map((q) => (
                <button key={q} onClick={() => props.onCustomer(q)} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs hover:bg-slate-200">
                  {q}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                props.onCustomer(reply);
                setReply("");
              }}
              className="flex gap-2"
            >
              <input
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder={`Reply as ${lead.name.split(" ")[0]}…`}
                className="min-w-0 flex-1 rounded-lg border border-[var(--line)] px-3 py-2 text-sm outline-none focus:border-[var(--ink)]"
              />
              <button className="rounded-lg border border-[var(--line)] px-3 text-sm font-medium hover:bg-slate-50">Send as customer</button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}

function DraftBox({ draft, autopilot, onEdit, onSend, onRegenerate }: { draft: Draft; autopilot: boolean; onEdit: (t: string) => void; onSend: () => void; onRegenerate: () => void }) {
  const parts = smsParts(draft.reply);
  return (
    <div className="rounded-xl ring-1 ring-[var(--line)]">
      {draft.escalate && (
        <div className="flex items-start gap-2 rounded-t-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
          <span>
            <b>Hand to a person.</b> {draft.escalate.reason}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5 text-[11px]">
        <span className="inline-flex items-center gap-1 font-medium text-[var(--accent-ink)]">
          {draft.engine === "claude" ? <Sparkles size={12} /> : <Bot size={12} />} Suggested reply
        </span>
        {draft.intents.map((i) => (
          <span key={i} className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
            {INTENT_LABEL[i]}
          </span>
        ))}
        {draft.lang === "fr" && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-800">Français</span>}
      </div>
      <textarea
        value={draft.reply}
        onChange={(e) => onEdit(e.target.value)}
        rows={3}
        className="block min-h-24 w-full resize-none bg-transparent px-3 py-2 text-[14px] leading-relaxed outline-none field-sizing-content"
      />
      <div className="flex items-center gap-2 border-t border-[var(--line)] px-3 py-2">
        <span className="font-mono text-[11px] text-[var(--muted)]">
          {draft.reply.length} chars · {parts} SMS
        </span>
        {autopilot && <span className="text-[11px] text-[var(--accent-ink)]">Autopilot is sending…</span>}
        <button onClick={onRegenerate} className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-[var(--muted)] hover:bg-slate-100">
          <RefreshCw size={13} /> Redo
        </button>
        <button
          onClick={onSend}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-sm font-semibold text-white hover:brightness-95"
        >
          <Send size={14} /> {draft.escalate ? "Send and flag" : draft.bookSlot ? "Confirm booking" : "Send"}
        </button>
      </div>
    </div>
  );
}

function Context({ lead, now, hidden }: { lead: Lead; now: number; hidden: boolean }) {
  const d = lead.draft ?? lead.lastDraft;
  return (
    <aside className={`min-h-0 overflow-y-auto border-l border-[var(--line)] bg-white p-4 ${hidden ? "hidden lg:block" : "block"}`}>
      {lead.appointment && (
        <Card title="Appointment">
          <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
            <CalendarCheck size={16} /> {formatSlot(lead.appointment, "en", now)}
          </div>
          <div className="mt-1 text-xs text-[var(--muted)]">{DEALER.address}</div>
        </Card>
      )}

      {d ? (
        <>
          <Card title="Lead score">
            <div className="flex items-end gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums">{d.score}</span>
              <span className={`mb-1 rounded px-1.5 py-0.5 text-xs font-medium ${temperature(d.score).cls}`}>{temperature(d.score).label}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${d.score}%` }} />
            </div>
            <p className="mt-2 text-xs text-[var(--muted)]">How likely this person is to buy soon, from where they came in and what they asked.</p>
          </Card>

          {d.vehicle && (
            <Card title="Vehicle asked about">
              <VehicleCard v={d.vehicle} />
            </Card>
          )}
          {d.alternatives.length > 0 && (
            <Card title={d.vehicle ? "Suggested instead" : "Suggested from inventory"}>
              <div className="space-y-2">
                {d.alternatives.map((v) => (
                  <VehicleCard key={v.stock} v={v} />
                ))}
              </div>
            </Card>
          )}
          {d.slots.length > 0 && !["complaint", "confirm", "general", "thanks"].includes(d.intent) && (
            <Card title="Times offered">
              <ul className="space-y-1 text-sm">
                {d.slots.map((s) => (
                  <li key={s.start} className="flex items-center gap-2">
                    <Clock size={13} className="text-[var(--muted)]" /> {formatSlot(s, "en", now)}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title={lead.draft ? "Why this reply" : "Why the last reply"}>
            <ul className="space-y-1.5 text-[13px] leading-snug text-slate-700">
              {d.reasoning.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
                  {r}
                </li>
              ))}
            </ul>
          </Card>
        </>
      ) : (
        <Card title="Lead">
          <p className="text-sm text-[var(--muted)]">
            {waitingSince(lead) ? "Reading the message…" : "Nothing waiting. Play the customer to keep the conversation going."}
          </p>
        </Card>
      )}
    </aside>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4 border-b border-[var(--line)] pb-4 last:border-0">
      <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">{title}</div>
      {children}
    </div>
  );
}

function VehicleCard({ v }: { v: Vehicle }) {
  const status = {
    available: "bg-emerald-50 text-emerald-800",
    pending: "bg-amber-50 text-amber-800",
    sold: "bg-red-50 text-red-700",
  }[v.status];
  return (
    <div className="flex gap-3 rounded-lg p-2 ring-1 ring-[var(--line)]">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-500">
        <Car size={18} />
      </div>
      <div className="min-w-0 text-sm">
        <div className="truncate font-medium">{vehicleName(v)}</div>
        <div className="truncate text-xs text-[var(--muted)]">
          {v.trim} · {km(v.km)} · #{v.stock}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <span className="font-mono text-[13px] font-semibold">{money(v.price)}</span>
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${status}`}>{v.status}</span>
        </div>
      </div>
    </div>
  );
}

function NewLeadDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, source: Source, text: string) => void }) {
  const [name, setName] = useState("");
  const [source, setSource] = useState<Source>("web");
  const [text, setText] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Simulate a new lead">
        <div className="mb-1 flex items-center">
          <h2 className="text-base font-semibold">Simulate a new lead</h2>
          <button onClick={onClose} className="ml-auto rounded p-1 hover:bg-slate-100" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <p className="mb-4 text-sm text-[var(--muted)]">Pick a sample or write your own. The timer starts as soon as it lands.</p>

        <div className="mb-4 grid gap-1.5">
          {SAMPLE_INBOUND.map((s) => (
            <button
              key={s.text}
              onClick={() => onAdd(s.name, s.source, s.text)}
              className="rounded-lg px-3 py-2 text-left text-sm ring-1 ring-[var(--line)] hover:bg-slate-50"
            >
              <span className="font-medium">{s.name}</span>
              <span className="text-[var(--muted)]"> · {SOURCE[s.source].label}</span>
              <div className="truncate text-[13px] text-slate-600">{s.text}</div>
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() || source === "missed_call") onAdd(name, source, text);
          }}
          className="space-y-2 border-t border-[var(--line)] pt-4"
        >
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer name" className="min-w-0 flex-1 rounded-lg border border-[var(--line)] px-3 py-2 text-sm outline-none focus:border-[var(--ink)]" />
            <select value={source} onChange={(e) => setSource(e.target.value as Source)} className="rounded-lg border border-[var(--line)] px-2 py-2 text-sm">
              {(Object.keys(SOURCE) as Source[]).map((s) => (
                <option key={s} value={s}>
                  {SOURCE[s].label}
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder={source === "missed_call" ? "Leave empty for a missed call with no voicemail" : "e.g. Is the RAV4 still available? Can I see it Saturday?"}
            className="block w-full resize-none rounded-lg border border-[var(--line)] px-3 py-2 text-sm outline-none focus:border-[var(--ink)]"
          />
          <button className="w-full rounded-lg bg-[var(--ink)] py-2 text-sm font-medium text-white hover:bg-black">Add lead</button>
        </form>
      </div>
    </div>
  );
}

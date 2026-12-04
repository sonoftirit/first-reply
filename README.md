# FirstReply: a speed-to-lead inbox for car dealers

**Live demo:** https://first-reply-two.vercel.app

A demo inbox for a (fictional) dealership, Lakeshore Motors in Kelowna. Leads come in from the website, text, Facebook and missed calls. Each one gets a first reply drafted in seconds, and **Autopilot** can send it on its own.

I built it for my Dealer Surge internship application. Dealer Surge sells AI that answers dealership calls and texts so no lead waits. I wanted to show I understand the problem and can ship a working product, not just talk about it.

## What it does

- **Speed-to-lead clock.** Every lead shows how long it has been waiting. It turns red after 5 minutes. The top bar tracks median first-reply time and the share answered in under 5 minutes.
- **Reads the message.** It finds the intent (availability, test drive, price, trade-in, financing, service, complaint, missed call), the car asked about, any budget, and when the customer wants to come in ("this weekend", "after work", "Saturday at 3pm").
- **Uses real inventory.** It quotes km and price from the inventory list. If the car is sold or has a deal pending, it says so and suggests up to two similar available cars, inside the customer's budget if they gave one.
- **Offers real times.** It offers open appointment times inside business hours that fit what the customer asked for. When the customer answers ("10 works", "2", "Saturday"), it confirms the booking.
- **English and French.** French messages get French replies.
- **Guardrails.** It never makes up a trade-in value, interest rate or approval. Financing questions and upset customers get a short holding reply and are flagged for a person.
- **Explains itself.** The side panel shows the lead score, the matched vehicle and why it wrote that reply.

## Try it

1. Open Priya's lead and press **Send**.
2. Under "Play the customer", click a time, then press **Confirm booking**.
3. Turn on **Autopilot** and watch every waiting lead get answered.
4. Press **Simulate lead** and add a new lead. With Autopilot on, it is answered in about a second.

## How it works

```
src/
  app/api/draft/route.ts   POST: takes a lead and open times, returns a draft reply
  lib/engine.ts            rules engine: intent, vehicle match, times, reply text, guardrails
  lib/claude.ts            optional Claude engine (used only if ANTHROPIC_API_KEY is set)
  lib/slots.ts             open appointment times inside business hours
  lib/inventory.ts         dealership info and sample inventory
  lib/seed.ts              sample leads
  components/App.tsx       the inbox UI (Next.js + React + Tailwind)
```

There are two engines:

- **Rules engine** (default, no key needed): keyword and pattern matching plus reply templates. It always works, so the demo never breaks.
- **Claude engine** (optional): when `ANTHROPIC_API_KEY` is set, Claude writes the reply. Our code still owns the facts: inventory and open times are passed in, and the answer is checked before it is shown. If Claude quotes a price that isn't in the inventory, returns bad JSON or times out, the app falls back to the rules engine and says why.

I think that split is the right way to put AI in front of customers: let the model handle the language, and keep prices, availability and promises in code you can test.

## Run it locally

```bash
npm install
npm run dev
# open http://localhost:3000
```

To use Claude, copy `.env.example` to `.env.local` and add your key.

## What I'd build next

- Real SMS in and out (for example Twilio), with STOP / opt-out handling for CASL
- Inventory synced from the dealer's feed instead of a hard-coded list
- Calendar sync so booked times disappear for everyone
- Follow-up sequences for leads that go quiet after the first reply
- Tests for the engine (intent, slot picking and the price guardrail)

## How I built this (AI use)

I built this with Claude (Anthropic) as my coding partner over one evening (Dec 3, 2026). I chose the concept, the hosting and what the demo had to show. Claude wrote most of the code from that direction.

_Add a few lines in your own words here: what you decided, what you changed or pushed back on, and what you learned. Keep it honest._

---
Sample data only. Lakeshore Motors and all customers are fictional.

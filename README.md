# FirstReply

**Live demo:** https://first-reply-two.vercel.app

A speed-to-lead inbox for car dealerships. Every lead (web form, text, Facebook or missed call) gets a first reply drafted within seconds, matched to live inventory and open appointment times. **Autopilot** sends replies on its own.

Built for the Dealer Surge internship application. The dealership and all data are fictional.

## Features

- Timer on every lead showing how long it has waited, plus the median first-reply time
- Detects intent: availability, test drive, price, trade-in, financing, service or complaint
- Matches the vehicle, budget and preferred time ("this weekend", "after work")
- Suggests similar cars when the one asked about is sold
- Offers real open times and books the appointment when the customer picks one
- Replies in English or French
- Guardrails: never invents prices, trade-in values or loan approvals. Financing questions and complaints go to a person.

## Try it

1. Open a lead and press **Send**.
2. Under **Play the customer**, pick a time, then **Confirm booking**.
3. Turn on **Autopilot** and watch the queue clear.

## How it works

| File | Role |
|---|---|
| `src/lib/engine.ts` | Rules engine: intent, vehicle match, times, reply, guardrails |
| `src/lib/claude.ts` | Optional Claude engine, used when `ANTHROPIC_API_KEY` is set |
| `src/app/api/draft/route.ts` | API endpoint that returns a draft reply |
| `src/components/App.tsx` | Inbox UI |

The AI writes the wording, but prices, availability and promises stay in code. If a Claude reply quotes a price that isn't in the inventory, it is rejected and the rules engine replies instead.

**Stack:** Next.js, React, TypeScript, Tailwind, Vercel

## Run locally

```bash
npm install
npm run dev
```

Optional: copy `.env.example` to `.env.local` and add an Anthropic API key.

## Built with AI

Built by Mustafa Tiritoglu with Claude (Anthropic) as a coding partner. I chose the problem, the scope and the hosting. Claude wrote most of the code.

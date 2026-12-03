import type { Dealer, Lang, Slot } from "./types";

/** Appointment times we offer, as hours of the day (12.5 = 12:30). */
const CANDIDATE_TIMES = [10, 12.5, 15, 17.5];

/**
 * Next open appointment slots inside the dealer's business hours.
 * At least 90 minutes out, at most two per day, so the customer gets real choice.
 * Runs in the browser, so times are in the viewer's local time.
 * The app asks for every open time over the next week (count 28, 4 per day);
 * the engine then picks the three that best fit what the customer asked for.
 */
export function nextSlots(now: number, dealer: Dealer, count = 3, maxPerDay = 2): Slot[] {
  const picks: Slot[] = [];
  const earliest = now + 90 * 60 * 1000;

  for (let d = 0; d < 14 && picks.length < count; d++) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + d);

    const hours = dealer.hours[day.getDay()];
    if (!hours) continue;

    let perDay = 0;
    for (const c of CANDIDATE_TIMES) {
      if (c < hours[0] || c + 1 > hours[1]) continue;
      const t = new Date(day);
      t.setHours(Math.floor(c), Math.round((c % 1) * 60), 0, 0);
      if (t.getTime() < earliest) continue;
      picks.push({ start: t.toISOString() });
      perDay++;
      if (perDay >= maxPerDay || picks.length >= count) break;
    }
  }
  return picks;
}

function dayKey(d: Date, timeZone?: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** "Today 3:00 PM", "Tomorrow 10:00 AM", "Sat 12:30 PM" (or French). */
export function formatSlot(slot: Slot, lang: Lang, now: number, timeZone?: string): string {
  const d = new Date(slot.start);
  const today = dayKey(new Date(now), timeZone);
  const tomorrow = dayKey(new Date(now + 24 * 3600 * 1000), timeZone);
  const key = dayKey(d, timeZone);

  if (lang === "fr") {
    const time = new Intl.DateTimeFormat("fr-CA", { hour: "numeric", minute: "2-digit", timeZone }).format(d);
    const day =
      key === today ? "aujourd’hui" : key === tomorrow ? "demain" : new Intl.DateTimeFormat("fr-CA", { weekday: "long", timeZone }).format(d);
    return `${day} à ${time}`;
  }

  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(d);
  const day =
    key === today ? "today" : key === tomorrow ? "tomorrow" : new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(d);
  return `${day} at ${time}`;
}

/** Short label for chips: "Sat 10:00 AM". */
export function shortSlot(slot: Slot, timeZone?: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone }).format(new Date(slot.start));
}

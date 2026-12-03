import type { Lead, Source } from "./types";

const MIN = 60 * 1000;

let counter = 0;
export const uid = (p = "id") => `${p}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/** Sample leads, timed relative to when the page opens. All people are fictional. */
export function seedLeads(now: number): Lead[] {
  const lead = (name: string, phone: string, source: Source, minsAgo: number, text: string | null, extra: Partial<Lead> = {}): Lead => {
    const at = now - minsAgo * MIN;
    return {
      id: uid("lead"),
      name,
      phone,
      source,
      receivedAt: at,
      status: "new",
      messages:
        text === null
          ? [{ id: uid("m"), from: "system", text: "Missed call · 0:41 · no voicemail", at }]
          : [{ id: uid("m"), from: "customer", text, at }],
      ...extra,
    };
  };

  const appt = new Date(now);
  appt.setDate(appt.getDate() + 1);
  appt.setHours(10, 0, 0, 0);
  const wd = appt.toLocaleDateString("en-US", { weekday: "long" });

  const booked = lead("Alex Moreno", "(250) 555-0187", "web", 26 * 60, "Do you still have the Telluride? Looking for something with 3 rows.");
  booked.status = "booked";
  booked.firstResponseAt = booked.receivedAt + 1.7 * MIN;
  booked.firstResponseAuto = true;
  booked.messages.push(
    { id: uid("m"), from: "dealer", auto: true, at: booked.firstResponseAt, text: `Hi Alex, thanks for reaching out! Yes, the 2022 Kia Telluride EX (41,000 km, $42,500) is still available. Want to come see it? I can do ${wd} at 10:00 AM or ${wd} at 12:30 PM. Just reply with the time that works.` },
    { id: uid("m"), from: "customer", at: booked.firstResponseAt + 6 * MIN, text: "10 works" },
    { id: uid("m"), from: "dealer", auto: true, at: booked.firstResponseAt + 6.5 * MIN, text: `You're all set, Alex! See you ${wd} at 10:00 AM at 1250 Lakeshore Rd, Kelowna. We'll have the Telluride ready for you. Reply here if anything changes. – Lakeshore Motors` },
  );
  booked.appointment = { start: appt.toISOString() };

  const lateReply = lead("Ben Okafor", "(778) 555-0119", "sms", 30 * 60, "Is the Model 3 still for sale?");
  lateReply.status = "replied";
  lateReply.firstResponseAt = lateReply.receivedAt + 14 * 60 * MIN;
  lateReply.messages.push({ id: uid("m"), from: "dealer", at: lateReply.firstResponseAt, text: "Hi Ben, sorry for the slow reply! Yes, the Model 3 is still here. Let me know if you want to see it." });

  return [
    lead("Priya Sandhu", "(250) 555-0164", "web", 3, "Hi, is the 2021 Civic still available? Could I see it this weekend?"),
    lead("Unknown caller", "(250) 555-0142", "missed_call", 9, null),
    lead("Marc-Antoine Lavoie", "(236) 555-0130", "sms", 22, "Bonjour, est-ce que le RAV4 2022 est encore disponible? J'aimerais l'essayer."),
    lead("Jordan Tremblay", "(604) 555-0158", "facebook", 41, "How much would you give me for my 2016 Jetta on trade if I buy the F-150?"),
    lead("Dana Kowalski", "(250) 555-0176", "web", 2 * 60 + 5, "Looking for a used CX-5 under $25k. Anything?"),
    lead("Chris Bell", "(250) 555-0193", "sms", 3 * 60 + 12, "I was promised a call back about my warranty paperwork 3 days ago and nobody called. Pretty frustrated."),
    lead("Sam Rivera", "(778) 555-0124", "web", 5 * 60 + 30, "Can I get approved for financing on the CR-V? My credit isn't great."),
    booked,
    lateReply,
  ];
}

/** Ready-made leads for the "Simulate new lead" button. */
export const SAMPLE_INBOUND: { name: string; source: Source; text: string }[] = [
  { name: "Taylor Nguyen", source: "web", text: "Is the F-150 still around? I could come by tomorrow after work for a test drive." },
  { name: "Émilie Gagnon", source: "sms", text: "Bonjour! Avez-vous un VUS à moins de 20 000 $?" },
  { name: "Raj Patel", source: "facebook", text: "What's the price on the Corolla? Is it still available?" },
  { name: "Morgan Lee", source: "web", text: "Do you have any electric cars? Want to test drive one this week." },
  { name: "Kevin Walsh", source: "sms", text: "Looking at the Ram. Can I trade in my 2014 Silverado?" },
  { name: "Olivia Chen", source: "web", text: "Is the Tucson still available?" },
];

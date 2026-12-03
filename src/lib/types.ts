export type Source = "web" | "missed_call" | "sms" | "facebook";

export type LeadStatus = "new" | "replied" | "booked" | "needs_human";

export type Intent =
  | "availability"
  | "test_drive"
  | "price"
  | "trade_in"
  | "financing"
  | "service"
  | "complaint"
  | "missed_call"
  | "confirm"
  | "reschedule"
  | "thanks"
  | "general";

export type Lang = "en" | "fr";

export interface Vehicle {
  stock: string;
  year: number;
  make: string;
  model: string;
  trim: string;
  type: "sedan" | "suv" | "truck" | "ev";
  price: number;
  km: number;
  color: string;
  status: "available" | "pending" | "sold";
  aliases: string[];
}

export interface Slot {
  /** ISO timestamp */
  start: string;
}

export interface Message {
  id: string;
  from: "customer" | "dealer" | "system";
  text: string;
  at: number;
  /** true when the message went out automatically (autopilot) */
  auto?: boolean;
}

export interface Draft {
  engine: "claude" | "rules";
  lang: Lang;
  intent: Intent;
  intents: Intent[];
  score: number;
  vehicle: Vehicle | null;
  alternatives: Vehicle[];
  slots: Slot[];
  reply: string;
  escalate: { reason: string } | null;
  bookSlot: Slot | null;
  reasoning: string[];
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  source: Source;
  receivedAt: number;
  status: LeadStatus;
  messages: Message[];
  firstResponseAt?: number;
  firstResponseAuto?: boolean;
  offeredSlots?: Slot[];
  appointment?: Slot;
  draft?: Draft;
  /** the draft that produced the last reply, kept for the side panel */
  lastDraft?: Draft;
}

export interface Dealer {
  name: string;
  city: string;
  address: string;
  /** open hours per weekday, 0 = Sunday. null = closed. [openHour, closeHour] */
  hours: ([number, number] | null)[];
}

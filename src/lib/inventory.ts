import type { Dealer, Vehicle } from "./types";

/** A fictional dealership used for the demo. */
export const DEALER: Dealer = {
  name: "Lakeshore Motors",
  city: "Kelowna, BC",
  address: "1250 Lakeshore Rd, Kelowna",
  hours: [
    null, // Sun
    [9, 20], // Mon
    [9, 20],
    [9, 20],
    [9, 20],
    [9, 19], // Fri
    [9, 18], // Sat
  ],
};

/** Sample used-car inventory (fictional stock numbers and prices, CAD). */
export const INVENTORY: Vehicle[] = [
  { stock: "L2101", year: 2021, make: "Honda", model: "Civic", trim: "EX", type: "sedan", price: 24995, km: 48200, color: "Sonic Grey", status: "available", aliases: ["civic"] },
  { stock: "L2207", year: 2022, make: "Toyota", model: "RAV4", trim: "LE AWD", type: "suv", price: 33450, km: 36900, color: "Blueprint", status: "available", aliases: ["rav4", "rav 4"] },
  { stock: "L2015", year: 2020, make: "Ford", model: "F-150", trim: "XLT SuperCrew 4x4", type: "truck", price: 38900, km: 71300, color: "Agate Black", status: "available", aliases: ["f-150", "f150", "f 150"] },
  { stock: "L2311", year: 2023, make: "Hyundai", model: "Tucson", trim: "Preferred AWD", type: "suv", price: 31990, km: 18400, color: "Amazon Grey", status: "pending", aliases: ["tucson"] },
  { stock: "L1904", year: 2019, make: "Mazda", model: "CX-5", trim: "GS", type: "suv", price: 21500, km: 82000, color: "Soul Red", status: "sold", aliases: ["cx-5", "cx5", "cx 5"] },
  { stock: "L2219", year: 2022, make: "Honda", model: "CR-V", trim: "EX-L", type: "suv", price: 36750, km: 29700, color: "Platinum White", status: "available", aliases: ["cr-v", "crv", "cr v"] },
  { stock: "L1712", year: 2017, make: "Honda", model: "HR-V", trim: "LX AWD", type: "suv", price: 18900, km: 104000, color: "Crystal Black", status: "available", aliases: ["hr-v", "hrv", "hr v"] },
  { stock: "L2133", year: 2021, make: "Tesla", model: "Model 3", trim: "Standard Range Plus", type: "ev", price: 29900, km: 54000, color: "Pearl White", status: "available", aliases: ["model 3", "model3", "tesla"] },
  { stock: "L1808", year: 2018, make: "Toyota", model: "Corolla", trim: "LE", type: "sedan", price: 15990, km: 96500, color: "Silver", status: "available", aliases: ["corolla"] },
  { stock: "L2240", year: 2022, make: "Kia", model: "Telluride", trim: "EX", type: "suv", price: 42500, km: 41000, color: "Gravity Grey", status: "available", aliases: ["telluride"] },
  { stock: "L2050", year: 2020, make: "Ram", model: "1500", trim: "Big Horn", type: "truck", price: 34995, km: 88000, color: "Granite", status: "available", aliases: ["ram 1500", "ram1500", "ram"] },
];

export function vehicleName(v: Vehicle, withTrim = false) {
  return `${v.year} ${v.make} ${v.model}${withTrim ? ` ${v.trim}` : ""}`;
}

export function money(n: number, lang: "en" | "fr" = "en") {
  return lang === "fr" ? n.toLocaleString("fr-CA") + " $" : "$" + n.toLocaleString("en-CA");
}

export function km(n: number, lang: "en" | "fr" = "en") {
  return n.toLocaleString(lang === "fr" ? "fr-CA" : "en-CA") + " km";
}

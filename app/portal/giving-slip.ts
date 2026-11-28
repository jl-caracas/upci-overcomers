export const slipCategories = [
  { key: "tithes", label: "Tithes", codes: ["tithes"] },
  { key: "offering", label: "Offering", codes: ["offering"] },
  { key: "pledges", label: "Pledges", codes: ["pledge"] },
  { key: "building", label: "Building", codes: ["building", "building_fund"] },
] as const;

export type SlipCategory = (typeof slipCategories)[number]["key"];
export type SlipField = SlipCategory | "name" | "date" | "total" | "method";

export type GivingSlip = {
  name: string;
  date: string;
  method: "" | "cash" | "gcash";
  total: string;
  amounts: Record<SlipCategory, string>;
};

export type SlipScan = { draft: GivingSlip; review: SlipField[] };

export const emptySlip: GivingSlip = {
  name: "",
  date: "",
  method: "",
  total: "",
  amounts: { tithes: "", offering: "", pledges: "", building: "" },
};

export function slipCents(value: string) {
  const text = value.trim().replace(/^₱\s*/, "");
  if (!/^(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(text)) return null;
  const [integer, fraction = ""] = text.replaceAll(",", "").split(".");
  const cents = Number(integer) * 100 + Number(fraction.padEnd(2, "0"));
  return cents <= 9_999_999_999 ? cents : null;
}

export function slipAmount(cents: number) {
  return (cents / 100).toFixed(2);
}

export function slipDate(value: string) {
  const text = value.trim();
  const iso = text.match(/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  const numeric = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|20\d{2})$/);
  let year: number;
  let month: number;
  let day: number;
  if (iso) {
    [, year, month, day] = iso.map(Number);
  } else if (numeric) {
    const [, first, second, shortYear] = numeric.map(Number);
    if (first !== second && first <= 12 && second <= 12) return "";
    [month, day] = first > 12 ? [second, first] : [first, second];
    year = shortYear < 100 ? shortYear + 2000 : shortYear;
  } else {
    return "";
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return date.toISOString().slice(0, 10);
}

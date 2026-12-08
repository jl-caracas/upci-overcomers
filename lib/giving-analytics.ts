export const givingCategories = [
  ["pledge", "Pledge"],
  ["tithes", "Tithes"],
  ["offering", "Offering"],
  ["special_pledge", "Special Pledge"],
] as const;

export type GivingCategory = (typeof givingCategories)[number][0];
export type GivingDay = Record<GivingCategory, number> & {
  given_on: string;
  total_cents: number;
};
export type GivingInterval = "weekly" | "monthly" | "quarterly" | "yearly";

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat("en-PH", { month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(month.slice(0, 7) + "-01T00:00:00Z"));

// Find the start date of the week, month, quarter, or year that contains a gift.
export function givingPeriodKey(day: string, interval: GivingInterval) {
  const date = new Date(day + "T00:00:00Z");
  if (interval === "weekly") {
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.toISOString().slice(0, 10);
  }
  const [year, month] = day.split("-");
  if (interval === "yearly") return year + "-01-01";
  if (interval === "quarterly") {
    const firstMonth = Math.floor((Number(month) - 1) / 3) * 3 + 1;
    return year + "-" + String(firstMonth).padStart(2, "0") + "-01";
  }
  return year + "-" + month + "-01";
}

// Add giving by period and include empty periods so the chart has a continuous timeline.
export function givingTrend(days: GivingDay[], today: string, interval: GivingInterval) {
  const length = { weekly: 8, monthly: 12, quarterly: 8, yearly: 5 }[interval];
  const months = { weekly: 0, monthly: 1, quarterly: 3, yearly: 12 }[interval];
  const current = givingPeriodKey(today, interval);
  const amounts = new Map<string, number>();
  for (const day of days) {
    if (day.given_on > today) continue;
    const key = givingPeriodKey(day.given_on, interval);
    amounts.set(key, (amounts.get(key) ?? 0) + Number(day.total_cents));
  }
  return Array.from({ length }, (_, index) => {
    const offset = index - length + 1;
    const start = new Date(current + "T00:00:00Z");
    if (interval === "weekly") start.setUTCDate(start.getUTCDate() + offset * 7);
    else start.setUTCMonth(start.getUTCMonth() + offset * months);
    const key = start.toISOString().slice(0, 10);
    const year = start.getUTCFullYear();
    let label = monthLabel(key);
    if (interval === "weekly") {
      label = "Week of " + new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(start);
    } else if (interval === "quarterly") {
      label = `Q${start.getUTCMonth() / 3 + 1} ${year}`;
    } else if (interval === "yearly") {
      label = String(year);
    }
    return { key, label, amount: amounts.get(key) ?? 0 };
  });
}

export function monthlyGiving(days: GivingDay[], category: "tithes" | "offering", currentMonth: string) {
  const totals = new Map([[currentMonth, 0]]);
  for (const day of days) {
    const amount = Number(day[category]);
    if (amount === 0) continue;
    const month = day.given_on.slice(0, 7);
    totals.set(month, (totals.get(month) ?? 0) + amount);
  }
  return [...totals].sort(([left], [right]) => right.localeCompare(left));
}

// Mark a fully paid pledge complete, an unpaid past installment missed, or the rest pending.
export function installmentStatus(dueMonth: string, expected: number, paid: number, currentMonth: string) {
  if (Number(paid) >= Number(expected)) return "done";
  return dueMonth.slice(0, 7) < currentMonth ? "missed" : "pending";
}

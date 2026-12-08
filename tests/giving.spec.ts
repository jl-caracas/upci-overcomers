import { expect, test } from "@playwright/test";
import { givingPeriodKey, givingTrend, installmentStatus, type GivingDay } from "../lib/giving-analytics";

test("giving periods use the correct boundaries and exclude future contributions", () => {
  expect(givingPeriodKey("2027-01-03", "weekly")).toBe("2026-12-28");
  expect(givingPeriodKey("2026-12-31", "quarterly")).toBe("2026-10-01");
  const day = (given_on: string, total_cents: number): GivingDay => ({
    given_on, total_cents, pledge: 0, tithes: total_cents, offering: 0, special_pledge: 0,
  });
  const periods = givingTrend([
    day("2026-11-30", 2500),
    day("2026-12-01", 3000),
    day("2026-12-08", 1250),
    day("2026-12-09", 9900),
  ], "2026-12-08", "monthly");
  expect(periods).toHaveLength(12);
  expect(periods.slice(-2)).toMatchObject([
    { key: "2026-11-01", amount: 2500 },
    { key: "2026-12-01", amount: 4250 },
  ]);
});

test("pledge status distinguishes current, overdue, and completed installments", () => {
  expect(installmentStatus("2026-12-01", 50000, 49999, "2026-12")).toBe("pending");
  expect(installmentStatus("2026-11-01", 50000, 49999, "2026-12")).toBe("missed");
  expect(installmentStatus("2026-11-01", 50000, 50000, "2026-12")).toBe("done");
});

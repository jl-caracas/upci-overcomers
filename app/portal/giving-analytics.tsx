"use client";

import { type CSSProperties, useState } from "react";
import { givingCategories, givingTrend, type GivingDay, type GivingInterval } from "@/lib/giving-analytics";
import { peso } from "./ui";

const intervals: GivingInterval[] = ["weekly", "monthly", "quarterly", "yearly"];

// Add all verified giving within each category and display the totals in pesos.
export function GivingSummary({ days, showSpecial }: { days: GivingDay[]; showSpecial: boolean }) {
  return (
    <section className="card stack">
      <div>
        <h2 className="card-title">Giving summary</h2>
        <p className="card-desc">All-time verified contributions by category</p>
      </div>
      <dl className="giving-summary">
        {givingCategories.filter(([category]) => showSpecial || category !== "special_pledge").map(([category, label]) => (
          <div key={category}>
            <dt>{label}</dt>
            <dd>{peso(days.reduce((sum, day) => sum + Number(day[category]), 0))}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Group verified gifts by the selected time period so people can compare giving over time.
export function GivingAnalytics({ days, today, church = false }: { days: GivingDay[]; today: string; church?: boolean }) {
  const [interval, setInterval] = useState<GivingInterval>("monthly");
  const [selected, setSelected] = useState("");
  const [hovered, setHovered] = useState("");
  const periods = givingTrend(days, today, interval);
  const current = periods[periods.length - 1];
  const previous = periods[periods.length - 2];
  // Hovering previews a period. Clicking keeps that period selected after the pointer moves away.
  const active = periods.find((period) => period.key === (hovered || selected)) ?? current;
  const max = Math.max(0, ...periods.map((period) => period.amount));
  const change = previous.amount > 0 ? (current.amount - previous.amount) / previous.amount : null;
  const comparison = change === null
    ? "No verified giving in the previous period"
    : new Intl.NumberFormat("en-PH", { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1 }).format(change)
      + " vs the previous period";

  return (
    <section className="card stack giving-analytics">
      <header className="giving-analytics-header">
        <div>
          <h2 className="card-title">{church ? "Church giving analytics" : "Giving analytics"}</h2>
          <p className="card-desc">{current.label} to date · All verified giving</p>
          <strong className="giving-analytics-total">{peso(current.amount)}</strong>
          <p className="card-desc">{comparison}</p>
        </div>
        <div className="liquid-segments" role="group" aria-label="Giving analytics period">
          {intervals.filter((value) => church || value !== "weekly").map((value) => (
            <button key={value} type="button" aria-pressed={interval === value} onClick={() => {
              setInterval(value);
              setSelected("");
              setHovered("");
            }}>{value}</button>
          ))}
        </div>
      </header>
      <div className="giving-plot">
        <div className="giving-plot-value" aria-live="polite">
          <span>{active.label}</span> <strong>{peso(active.amount)}</strong>
        </div>
        <div className="giving-plot-bars" key={interval} role="group" aria-label="Verified giving by period">
          {periods.map((period, index) => {
            const rows = period.amount > 0 ? Math.max(1, Math.round(period.amount / max * 12)) : 0;
            return (
              <button
                type="button"
                key={period.key}
                className="giving-plot-bar"
                data-current={period === current}
                data-active={period === active}
                aria-label={`${period.label}, ${peso(period.amount)}`}
                aria-pressed={period.key === (selected || current.key)}
                onMouseEnter={() => setHovered(period.key)}
                onMouseLeave={() => setHovered("")}
                onClick={() => setSelected(period.key)}
              >
                <span className="giving-plot-dots" aria-hidden="true">
                  {Array.from({ length: rows * 3 }, (_, dot) => (
                    <i key={dot} style={{ "--dot-delay": `${index * 14 + Math.floor(dot / 3) * 22}ms` } as CSSProperties} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <div className="giving-plot-labels">
          <span>{periods[0].label}</span>
          <span>{current.label}</span>
        </div>
      </div>
    </section>
  );
}

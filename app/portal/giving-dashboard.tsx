"use client";

import { type CSSProperties, useState } from "react";
import { givingCategories, givingPeriodKey, givingTrend, monthLabel, type GivingDay, type GivingInterval } from "@/lib/giving-analytics";
import { type GivingData } from "./finance";
import { peso } from "./ui";
import { usePortalText } from "./preferences";
import styles from "./giving-dashboard.module.css";

const intervals = ["weekly", "monthly", "quarterly", "yearly"] as const;
const percent = new Intl.NumberFormat("en-PH", { style: "percent", maximumFractionDigits: 1 });
const signedPercent = new Intl.NumberFormat("en-PH", { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1 });
const shortPeso = new Intl.NumberFormat("en-PH", { notation: "compact", style: "currency", currency: "PHP", maximumFractionDigits: 1 });
const shortMonth = new Intl.DateTimeFormat("en-PH", { month: "short", timeZone: "UTC" });
const dayTime = (day: string) => Date.parse(day + "T00:00:00Z");

// Compare a period in progress with the same number of days in the previous period.
function periodComparison(days: GivingDay[], today: string, current: string, previous: string) {
  const previousEnd = dayTime(previous) + (dayTime(today) - dayTime(current));
  const amount = days.reduce((sum, day) => {
    return day.given_on >= previous && day.given_on < current && dayTime(day.given_on) <= previousEnd
      ? sum + Number(day.total_cents) : sum;
  }, 0);
  return amount;
}

function categoryTotals(days: GivingDay[]) {
  const total = days.reduce((sum, day) => sum + Number(day.total_cents), 0);
  const categories: { label: string; amount: number }[] = givingCategories.map(([key, label]) => ({
    label,
    amount: days.reduce((sum, day) => sum + Number(day[key]), 0),
  }));
  const other = total - categories.reduce((sum, category) => sum + category.amount, 0);
  if (other > 0) categories.push({ label: "Other giving", amount: other });
  return { total, categories };
}

// Download the visible giving periods and amounts as a spreadsheet-friendly CSV file.
function exportGiving(periods: ReturnType<typeof givingTrend>, scope: string, interval: GivingInterval) {
  const rows = ["Period starting,Verified giving (PHP)", ...periods.map(({ key, amount }) => `${key},${(amount / 100).toFixed(2)}`)];
  const url = URL.createObjectURL(new Blob([rows.join("\r\n")], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${scope}-giving-${interval}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Stat({ label, value, detail, primary }: { label: string; value: string; detail: string; primary?: boolean }) {
  const t = usePortalText();
  return (
    <div className={styles.stat} data-primary={primary}>
      <p>{t(label)}</p>
      <strong>{value}</strong>
      <small>{t(detail)}</small>
    </div>
  );
}

function PledgeProgress({ pledges, today, openGiving }: {
  pledges: GivingData["balances"]["pledges"];
  today: string;
  openGiving: () => void;
}) {
  const t = usePortalText();
  const month = today.slice(0, 7);
  const remaining = pledges.filter((pledge) => Number(pledge.remaining_cents) > 0);
  const schedule = [...remaining].sort((left, right) => left.due_month.localeCompare(right.due_month));
  const target = pledges.reduce((sum, row) => sum + Number(row.expected_cents), 0);
  const balance = remaining.reduce((sum, row) => sum + Number(row.remaining_cents), 0);
  const applied = Math.max(0, target - balance);
  const progress = target ? applied / target : 0;
  const overdue = schedule.filter((row) => row.due_month.slice(0, 7) < month);
  return (
    <section className={styles.panel} aria-labelledby="pledge-progress">
      <header className={styles.panelHeader}>
        <div><h2 id="pledge-progress">{t("Pledge progress")}</h2><p>{t("All scheduled installments")}</p></div>
      </header>
      {pledges.length ? (
        <>
          <div className={styles.ring} style={{ "--progress": `${progress * 100}%` } as CSSProperties}>
            <div><strong>{percent.format(progress)}</strong><span>{t("Fulfilled")}</span></div>
          </div>
          <dl className={styles.pledgeNumbers}>
            <div><dt>{t("Applied")}</dt><dd>{peso(applied)}</dd></div>
            <div><dt>{t("Scheduled")}</dt><dd>{peso(target)}</dd></div>
            <div><dt>{t("Remaining")}</dt><dd>{peso(balance)}</dd></div>
          </dl>
          <div className={styles.pledgeFooter}>
            {overdue.length > 0 ? (
              <p><strong>{peso(overdue.reduce((sum, row) => sum + Number(row.remaining_cents), 0))} overdue</strong><span>{overdue.length} {overdue.length === 1 ? "installment" : "installments"}</span></p>
            ) : schedule.length > 0 ? (
              <p><strong>{peso(schedule[0].remaining_cents)} next due</strong><span>{monthLabel(schedule[0].due_month)} · {schedule[0].title}</span></p>
            ) : <p><strong>{t("All installments fulfilled")}</strong></p>}
            <button className="btn btn-outline btn-sm" type="button" onClick={openGiving}>{t("View schedule")}</button>
          </div>
        </>
      ) : <p className={styles.empty}>{t("You don’t have any scheduled pledges yet.")}</p>}
    </section>
  );
}

function CategoryBreakdown({ days, period }: { days: GivingDay[]; period: string }) {
  const t = usePortalText();
  const { total, categories } = categoryTotals(days);
  return (
    <section className={styles.panel} aria-labelledby="giving-breakdown">
      <header className={styles.panelHeader}>
        <div><h2 id="giving-breakdown">{t("Giving breakdown")}</h2><p>{period} · {t("Share of verified giving")}</p></div>
      </header>
      {total > 0 ? (
        <ul className={styles.categories}>
          {categories.filter(({ amount }) => amount > 0).map(({ label, amount }) => (
            <li key={label}>
              <div className={styles.categoryLabel}><span>{t(label)}</span><strong>{peso(amount)}</strong><small>{percent.format(amount / total)}</small></div>
              <div className={styles.categoryTrack} aria-hidden="true"><span style={{ width: `${amount / total * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      ) : <p className={styles.empty}>{t("No verified giving in this period.")}</p>}
    </section>
  );
}

// Show the member’s own giving, with a church-wide view for accounts allowed to see it.
export function GivingDashboard({ today, personal, church, canGive, canReport, canUpload, retry, openGiving }: {
  today: string;
  personal?: GivingData | null;
  church?: GivingDay[] | null;
  canGive: boolean;
  canReport: boolean;
  canUpload: boolean;
  retry: () => void;
  openGiving: () => void;
}) {
  const t = usePortalText();
  const [preferredScope, setScope] = useState<"personal" | "church">("personal");
  const [interval, setInterval] = useState<GivingInterval>("monthly");
  const [selected, setSelected] = useState("");
  const scope = canGive && canReport ? preferredScope : canGive ? "personal" : "church";
  const personalView = scope === "personal";
  const days = personalView ? (personal === null ? null : personal?.analytics) : church;
  const actionableReceipt = canUpload && personal?.rows.some(({ status }) => status === "pending_receipt" || status === "rejected");

  return (
    <section className={styles.dashboard} aria-label={t("Giving and pledge analytics")}>
      <div className={styles.toolbar}>
        {canGive && canReport ? (
          <div className="liquid-segments" role="group" aria-label={t("Giving scope")}>
            <button type="button" aria-pressed={personalView} onClick={() => { setScope("personal"); setSelected(""); }}>{t("My giving")}</button>
            <button type="button" aria-pressed={!personalView} onClick={() => { setScope("church"); setSelected(""); }}>{t("Church giving")}</button>
          </div>
        ) : <h2>{t(personalView ? "My giving" : "Church giving")}</h2>}
        <div className={styles.toolbarActions}>
          {personalView && canGive && <button className="btn btn-outline" type="button" onClick={openGiving}>{t("Giving details")}</button>}
          {days && <button className="btn btn-dark" type="button" onClick={() => exportGiving(givingTrend(days, today, interval), scope, interval)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
            {t("Export CSV")}
          </button>}
        </div>
      </div>
      {personalView && actionableReceipt && <div className="notice"><span>{t("A GCash transaction needs a receipt.")}</span><button className="btn btn-outline btn-sm" type="button" onClick={openGiving}>{t("View transactions")}</button></div>}
      {days === null ? (
        <div className={styles.panel}><p role="status">{t("Giving analytics are temporarily unavailable.")}</p><button className="btn btn-outline btn-sm" type="button" onClick={retry}>{t("Try again")}</button></div>
      ) : days === undefined ? (
        <div className={styles.panel}><p role="status">{t("Loading giving analytics…")}</p></div>
      ) : (
        <GivingFigures
          days={days}
          today={today}
          interval={interval}
          selected={selected}
          select={setSelected}
          changeInterval={(value) => { setInterval(value); setSelected(""); }}
          pledges={personalView ? personal?.balances.pledges : undefined}
          openGiving={openGiving}
        />
      )}
    </section>
  );
}

function GivingFigures({ days, today, interval, selected, select, changeInterval, pledges, openGiving }: {
  days: GivingDay[];
  today: string;
  interval: GivingInterval;
  selected: string;
  select: (key: string) => void;
  changeInterval: (value: GivingInterval) => void;
  pledges?: GivingData["balances"]["pledges"];
  openGiving: () => void;
}) {
  const t = usePortalText();
  const periods = givingTrend(days, today, interval);
  const current = periods[periods.length - 1];
  const previous = periods[periods.length - 2];
  const active = periods.find(({ key }) => key === selected) ?? current;
  const currentDays = days.filter((day) => day.given_on >= current.key && day.given_on <= today);
  const activeDays = days.filter((day) => day.given_on <= today && givingPeriodKey(day.given_on, interval) === active.key);
  const pledgeGiving = currentDays.reduce((sum, day) => sum + Number(day.pledge) + Number(day.special_pledge), 0);
  const ytd = days.reduce((sum, day) => day.given_on.startsWith(today.slice(0, 4)) && day.given_on <= today ? sum + Number(day.total_cents) : sum, 0);
  const previousAmount = periodComparison(days, today, current.key, previous.key);
  const change = previousAmount > 0 ? signedPercent.format((current.amount - previousAmount) / previousAmount) : null;
  const peak = Math.max(...periods.map(({ amount }) => amount));
  const unit = 10 ** Math.floor(Math.log10(Math.max(peak, 100)) - 1);
  const step = Math.ceil(Math.max(peak, 100) / (4 * unit)) * unit;
  const max = step * 4;
  const showLabel = (index: number) => index === periods.length - 1 || index % (interval === "monthly" ? 3 : 2) === 0;
  const axisLabel = (key: string) => interval === "weekly" ? `${shortMonth.format(dayTime(key))} ${Number(key.slice(8))}`
    : interval === "monthly" ? shortMonth.format(dayTime(key))
    : interval === "quarterly" ? `Q${Math.ceil(Number(key.slice(5, 7)) / 3)}` : key.slice(0, 4);

  return (
    <>
      <div className={styles.stats} aria-label={t("Giving key figures")}>
        <Stat label="Verified giving" value={peso(current.amount)} detail={`${current.label} to date`} primary />
        <Stat label="Pledge contributions" value={peso(pledgeGiving)} detail="Regular and special pledges · Period to date" />
        <Stat label="Year-to-date giving" value={peso(ytd)} detail={`Verified giving in ${today.slice(0, 4)}`} />
        <Stat label="Period change" value={change ?? "—"} detail={change ? "Versus the previous period at the same point" : "No giving in the comparable prior period"} />
      </div>
      <div className={styles.analysisGrid}>
        <section className={styles.panel} aria-labelledby="giving-trend">
          <header className={styles.panelHeader}>
            <div><h2 id="giving-trend">{t("Giving trend")}</h2><p>{t("Verified contributions over time")}</p></div>
            <div className="liquid-segments" role="group" aria-label={t("Giving period")}>
              {intervals.map((value) => <button key={value} type="button" aria-pressed={interval === value} onClick={() => changeInterval(value)}>{t(value)}</button>)}
            </div>
          </header>
          <div className={styles.chartSummary} aria-live="polite">
            <strong>{peso(active.amount)}</strong>
            <span>{active.label}{active.key === current.key ? " · To date" : ""}</span>
          </div>
          {peak > 0 ? (
            <div className={styles.chart}>
              <div className={styles.chartScale} aria-hidden="true">{[4, 3, 2, 1, 0].map((level) => <span key={level}>{shortPeso.format(step * level / 100)}</span>)}</div>
              <div className={styles.chartBody} style={{ "--period-count": periods.length } as CSSProperties}>
                <div className={styles.bars} role="group" aria-label={t("Select a period to see its giving breakdown")}>
                  {periods.map(({ key, label, amount }) => (
                    <button type="button" key={key} aria-label={`${label}, ${peso(amount)}`} title={`${label}: ${peso(amount)}`} aria-pressed={key === active.key} onClick={() => select(key)}>
                      <span style={{ height: `${amount / max * 100}%` }} data-empty={amount === 0} />
                    </button>
                  ))}
                </div>
                <div className={styles.chartLabels} aria-hidden="true">
                  {periods.map(({ key }, index) => <span key={key}>{showLabel(index) ? axisLabel(key) : ""}</span>)}
                </div>
              </div>
            </div>
          ) : <p className={styles.empty}>{t("No verified giving in the displayed periods.")}</p>}
        </section>
        {pledges ? <PledgeProgress pledges={pledges} today={today} openGiving={openGiving} /> : <CategoryBreakdown days={activeDays} period={active.label} />}
      </div>
      {pledges && <CategoryBreakdown days={activeDays} period={active.label} />}
    </>
  );
}

"use client";

import { useState } from "react";
import {
  givingCategories,
  installmentStatus,
  monthLabel,
  monthlyGiving,
  type GivingCategory,
  type GivingDay,
} from "@/lib/giving-analytics";
import { GivingAnalytics, GivingSummary } from "./giving-analytics";
import { GivingSlipScan } from "./giving-slip-scan";
import { slipAmount, slipCategories, slipCents, type GivingSlip } from "./giving-slip";
import {
  Action,
  Badge,
  Card,
  dateLabel,
  Field,
  localDate,
  memberLabel,
  MemberPicker,
  person,
  type Person,
  peso,
  RecordId,
  ScrollRegion,
  Select,
  type Status,
  Table,
} from "./ui";

type GivingRow = {
  id: string;
  member_id: string | null;
  method: string;
  status: string;
  amount_cents: number;
  given_on: string;
  reference: string | null;
  current_receipt_id: string | null;
  rejection_reason: string | null;
  contribution_reversals: { id: string }[] | { id: string } | null;
};
type Balance = {
  title: string;
  expected_cents: number;
  paid_cents: number;
  remaining_cents: number;
  payment_status: string;
};
type Installment = Balance & { due_month: string; kind: "regular" | "special" };
export type GivingData = {
  rows: GivingRow[];
  balances: { pledges: Installment[]; fees: Balance[] };
  analytics: GivingDay[];
};
type Category = {
  id: string;
  name: string;
  code: string;
  classification: string;
};
type FinanceData = {
  rows: GivingRow[];
  people: (Person & { member_number: string })[];
  types: Category[];
  pledgeTargets: {
    id: string;
    due_month: string;
    pledges: { member_id: string; type_id: string; title: string };
  }[];
  feeTargets: {
    id: string;
    member_id: string;
    event_fees: { title: string };
  }[];
  report: { given_month: string; name: string; total_cents: number }[];
  analytics: GivingDay[] | null;
};

function reversed(row: GivingRow) {
  return Array.isArray(row.contribution_reversals)
    ? row.contribution_reversals.length > 0
    : Boolean(row.contribution_reversals);
}

function ReceiptLink({ id }: { id: string }) {
  return (
    <a
      className="btn btn-outline"
      href={"/api/chms/receipt?id=" + id}
      target="_blank"
      rel="noreferrer"
    >
      View receipt
    </a>
  );
}

function Balances({ title, rows }: { title: string; rows: Balance[] }) {
  return (
    <Card title={title}>
      <Table
        label={title}
        columns={[
          "Commitment",
          "Expected",
          "Verified paid",
          "Balance",
          "Status",
        ]}
        rows={rows.map((row) => [
          row.title,
          peso(row.expected_cents),
          peso(row.paid_cents),
          peso(row.remaining_cents),
          <Badge key="status" value={row.payment_status} />,
        ])}
      />
    </Card>
  );
}

function GivingBreakdown({ data, today, showSpecial }: { data: GivingData; today: string; showSpecial: boolean }) {
  const [category, setCategory] = useState<GivingCategory>("pledge");
  const activeCategory = category === "special_pledge" && !showSpecial ? "pledge" : category;
  const currentMonth = today.slice(0, 7);
  const donations = activeCategory === "tithes" || activeCategory === "offering";
  const installments = donations ? [] : data.balances.pledges
    .filter((row) => row.kind === (activeCategory === "pledge" ? "regular" : "special"))
    .sort((left, right) => {
      const leftUpcoming = left.due_month.slice(0, 7) > currentMonth;
      const rightUpcoming = right.due_month.slice(0, 7) > currentMonth;
      if (leftUpcoming !== rightUpcoming) return leftUpcoming ? 1 : -1;
      return (leftUpcoming ? 1 : -1) * left.due_month.localeCompare(right.due_month)
        || left.title.localeCompare(right.title);
    });

  return (
    <Card title="Giving breakdown">
      <div className="portal-tabs" role="group" aria-label="Giving categories">
        {givingCategories.filter(([key]) => showSpecial || key !== "special_pledge").map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={"btn " + (activeCategory === key ? "btn-dark" : "btn-outline")}
            aria-pressed={activeCategory === key}
            onClick={() => setCategory(key)}
          >{label}</button>
        ))}
      </div>
      {donations ? (
        <Table
          label="Monthly verified giving"
          columns={["Month", "Verified giving"]}
          rows={monthlyGiving(data.analytics, activeCategory, currentMonth).map(([month, amount]) => [
            monthLabel(month),
            peso(amount),
          ])}
        />
      ) : (
        <Table
          label="Pledge installments"
          columns={["Due month", "Expected amount", "Verified amount", "Status"]}
          rows={installments.map((row) => [
            <div key="due">{monthLabel(row.due_month)}<small className="muted giving-commitment">{row.title}</small></div>,
            peso(row.expected_cents),
            peso(row.paid_cents),
            <Badge key="status" value={installmentStatus(row.due_month, row.expected_cents, row.paid_cents, currentMonth)} />,
          ])}
          empty="No pledge installments to show."
        />
      )}
    </Card>
  );
}

export function MyGiving({
  data,
  refresh,
  canUpload,
}: {
  data: GivingData;
  refresh: () => void;
  canUpload: boolean;
}) {
  const today = localDate();
  const showSpecial = data.balances.pledges.some((row) => row.kind === "special");
  const needsReceipt = canUpload && data.rows.some((row) => ["pending_receipt", "rejected"].includes(row.status));
  return (
    <div className="stack">
      <GivingSummary days={data.analytics} showSpecial={showSpecial} />
      <GivingBreakdown data={data} today={today} showSpecial={showSpecial} />
      <GivingAnalytics days={data.analytics} today={today} />
      <details className="card giving-transactions" open={needsReceipt}>
        <summary className="card-title">Transactions &amp; receipts</summary>
        <ScrollRegion label="Transactions and receipts" className="stack">
          {data.rows.length ? (
            data.rows.map((row) => (
              <article className="record stack-sm" key={row.id}>
                <div className="between gap8">
                  <strong>
                    {peso(row.amount_cents)} ·{" "}
                    {row.method === "gcash" ? "GCash" : "Cash"}
                  </strong>
                  <Badge value={reversed(row) ? "reversed" : row.status} />
                </div>
                <small className="muted">
                  {dateLabel(row.given_on)}
                  {row.reference && " · Reference " + row.reference}
                </small>
                {row.rejection_reason && (
                  <p className="form-error">{row.rejection_reason}</p>
                )}
                {row.current_receipt_id && (
                  <div>
                    <ReceiptLink id={row.id} />
                  </div>
                )}
                {canUpload &&
                  ["pending_receipt", "rejected"].includes(row.status) && (
                    <Action
                      path="upload-receipt"
                      label="Submit receipt"
                      onDone={refresh}
                    >
                      <RecordId id={row.id} />
                      <Field
                        label="Receipt screenshot (PNG, JPEG or WebP, up to 4 MB)"
                        name="receipt"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        required
                      />
                    </Action>
                  )}
              </article>
            ))
          ) : (
            <p className="muted">You have no recorded giving yet.</p>
          )}
        </ScrollRegion>
      </details>
      {data.balances.fees.length > 0 && <Balances title="Event collections" rows={data.balances.fees} />}
    </div>
  );
}

type GivingLine = { id: number; label?: string; type?: string; amount?: string };

function Allocation({
  data,
  member,
  index,
  line,
  remove,
}: {
  data: FinanceData;
  member: string;
  index: number;
  line: GivingLine;
  remove?: () => void;
}) {
  const categories = data.types.filter((row) => member || row.code === "offering");
  const initialType = categories.find((row) => row.id === line.type)?.id;
  const [type, setType] = useState(initialType ?? "");
  const selected = categories.find((row) => row.id === type);
  return (
    <fieldset className="allocation stack-sm">
      <legend>Allocation {index + 1}{line.label ? " · " + line.label : ""}</legend>
      <div className="form-grid">
        <Select
          label="Category"
          name="type"
          placeholder="Choose a category"
          defaultValue={initialType}
          options={categories.map((row) => [row.id, row.name])}
          onChange={setType}
        />
        <Field
          label="Amount (₱)"
          name="amount"
          type="number"
          min=".01"
          step=".01"
          defaultValue={line.amount}
          required
        />
        {selected?.classification === "pledge" ? (
          <Select
            key={type}
            label="Pledge installment"
            name="pledge_period"
            placeholder="Choose an installment"
            options={data.pledgeTargets
              .filter(
                (row) =>
                  row.pledges.member_id === member &&
                  row.pledges.type_id === type,
              )
              .map((row) => [
                row.id,
                row.pledges.title + " · " + row.due_month.slice(0, 7),
              ])}
          />
        ) : (
          <input type="hidden" name="pledge_period" value="" />
        )}
        {selected?.classification === "event_fee" ? (
          <Select
            key={type}
            label="Event obligation"
            name="fee_obligation"
            placeholder="Choose a collection"
            options={data.feeTargets
              .filter((row) => row.member_id === member)
              .map((row) => [row.id, row.event_fees.title])}
          />
        ) : (
          <input type="hidden" name="fee_obligation" value="" />
        )}
      </div>
      {remove && (
        <div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={remove}
          >
            Remove allocation
          </button>
        </div>
      )}
    </fieldset>
  );
}

function RecordGiving({
  data,
  refresh,
}: {
  data: FinanceData;
  refresh: () => void;
}) {
  const [member, setMember] = useState("");
  const [method, setMethod] = useState("cash");
  const [lines, setLines] = useState<GivingLine[]>([{ id: 0 }]);
  const [nextLine, setNextLine] = useState(1);
  const [request, setRequest] = useState("");
  const [imported, setImported] = useState<{ id: number; date: string; member: string; query: string }>();
  const [scanPendingReview, setScanPendingReview] = useState(false);

  function applySlip(draft: GivingSlip) {
    const normalize = (name: string) => name.normalize("NFC").trim().replaceAll("’", "'").replace(/\s+/g, " ").toLowerCase();
    const matches = data.people.filter((row) => normalize(person(row)) === normalize(draft.name));
    const memberId = matches.length === 1 ? matches[0].id : "";
    const allocations = slipCategories.flatMap(({ key, label, codes }) => {
      const cents = slipCents(draft.amounts[key]);
      if (!cents) return [];
      const category = data.types.find((type) => codes.some((code) => code === type.code));
      return [{ label, amount: slipAmount(cents), type: category?.id }];
    });

    setImported({ id: nextLine, date: draft.date, member: memberId, query: memberId ? "" : draft.name.trim() });
    setScanPendingReview(true);
    setMember(memberId);
    setMethod(draft.method || "cash");
    setLines(allocations.map((allocation, index) => ({ id: nextLine + index, ...allocation })));
    setNextLine(nextLine + allocations.length);
    if (!request) setRequest(crypto.randomUUID());
  }

  return (
    <Card title="Record contribution">
      <GivingSlipScan onApply={applySlip} />
      <Action
        path="record-giving"
        label="Save contribution"
        reset={false}
        onDone={() => {
          setScanPendingReview(false);
          setLines([{ id: nextLine }]);
          setNextLine(nextLine + 1);
          setRequest(crypto.randomUUID());
          refresh();
        }}
      >
        <input type="hidden" name="request_id" value={request} />
        <div
          key={imported?.id}
          className="form-grid"
          onChange={() => {
            if (!request) setRequest(crypto.randomUUID());
          }}
        >
          <MemberPicker
            label="Giver"
            name="member"
            emptyLabel="Anonymous offering"
            options={data.people.map((row) => [row.id, memberLabel(row)])}
            required={method === "gcash"}
            initialValue={imported?.member}
            initialQuery={imported?.query}
            onChange={(value) => {
              setMember(value);
              if (!request) setRequest(crypto.randomUUID());
            }}
          />
          <Select
            label="Payment method"
            name="method"
            defaultValue={method}
            onChange={setMethod}
            options={[
              ["cash", "Cash"],
              ["gcash", "GCash"],
            ]}
          />
          <Field
            label="Giving date"
            name="given_on"
            type="date"
            defaultValue={imported?.date ?? localDate()}
            required
          />
          {method === "gcash" && (
            <Field label="GCash reference" name="reference" maxLength={100} />
          )}
        </div>
        {imported?.query && !member && (
          <p className="form-message muted">Choose the matching member from the Giver list.</p>
        )}
        <div
          className="stack-sm"
          onChange={() => {
            if (!request) setRequest(crypto.randomUUID());
          }}
        >
          {lines.map((line, i) => (
            <Allocation
              key={member + ":" + line.id}
              data={data}
              member={member}
              index={i}
              line={line}
              remove={
                lines.length > 1
                  ? () => setLines(lines.filter((value) => value.id !== line.id))
                  : undefined
              }
            />
          ))}
        </div>
        {lines.some((line) => line.label && !line.type) && (
          <p className="form-message muted">Choose a contribution category for any scanned allocation with a blank category.</p>
        )}
        {scanPendingReview && (
          <label className="checkline">
            <input key={imported?.id} type="checkbox" required />
            I checked the giver, date, payment method, and amounts against the paper slip.
          </label>
        )}
        <div>
          <button
            className="btn btn-outline"
            type="button"
            disabled={lines.length >= 20}
            onClick={() => {
              setLines([...lines, { id: nextLine }]);
              setNextLine(nextLine + 1);
            }}
          >
            Add allocation
          </button>
        </div>
        <p className="muted form-message">
          Cash is recorded as verified. GCash enters the receipt queue.
        </p>
      </Action>
    </Card>
  );
}

function FinanceSetup({
  data,
  refresh,
  permissions,
}: {
  data: FinanceData;
  refresh: () => void;
  permissions: string[];
}) {
  const [frequency, setFrequency] = useState("monthly");
  const memberOptions: [string, string][] = data.people.map((row) => [row.id, memberLabel(row)]);
  return (
    <div className="grid2">
      {permissions.includes("finance.pledges") && (
        <Card title="Assign a pledge">
          <Action
            path="create-pledge"
            label="Save pledge schedule"
            reset={false}
            onDone={refresh}
          >
            <Field label="Pledge title" name="title" required />
            <MemberPicker
              label="Member"
              name="member"
              options={memberOptions}
            />
            <Select
              label="Contribution category"
              name="type"
              options={data.types
                .filter((type) => type.classification === "pledge")
                .map((type) => [type.id, type.name])}
            />
            <div className="form-grid">
              <Select
                label="Pledge kind"
                name="kind"
                options={[
                  ["regular", "Regular"],
                  ["special", "Special"],
                ]}
              />
              <Select
                label="Frequency"
                name="frequency"
                onChange={setFrequency}
                options={[
                  ["monthly", "Monthly"],
                  ["one_time", "One time"],
                ]}
              />
              <Field
                label="Start month"
                name="start_month"
                type="month"
                defaultValue={localDate().slice(0, 7)}
                required
              />
              {frequency === "monthly" && (
                <Field
                  label="End month"
                  name="end_month"
                  type="month"
                  required
                />
              )}
            </div>
            <Field
              label="Expected amount per installment (₱)"
              name="amount"
              type="number"
              min=".01"
              step=".01"
              required
            />
          </Action>
        </Card>
      )}
      {permissions.includes("finance.event_fees") && (
        <Card title="Create event collection">
          <Action
            path="create-fee"
            label="Save event collection"
            onDone={refresh}
          >
            <Field label="Collection name" name="title" required />
            <Field
              label="Amount per participant (₱)"
              name="amount"
              type="number"
              min=".01"
              step=".01"
              required
            />
            <MemberPicker
              label="Participants"
              name="participants"
              options={memberOptions}
              multiple
              allOptionName="all_participants"
            />
          </Action>
        </Card>
      )}
    </div>
  );
}

function Review({ row, refresh }: { row: GivingRow; refresh: () => void }) {
  const [decision, setDecision] = useState("");
  return (
    <Action
      path="review-receipt"
      label="Save receipt decision"
      onDone={refresh}
    >
      <RecordId id={row.id} />
      <input
        type="hidden"
        name="receipt_id"
        value={row.current_receipt_id || ""}
      />
      <Select
        label="Receipt decision"
        name="status"
        placeholder="Choose a decision"
        onChange={setDecision}
        options={[
          ["verified", "Approve receipt"],
          ["rejected", "Reject receipt"],
        ]}
      />
      {decision === "verified" && (
        <label className="checkline">
          <input type="checkbox" name="confirmed" required /> I matched this
          receipt against the received GCash transfer.
        </label>
      )}
      {decision === "rejected" && (
        <Field
          label="Reason for rejection"
          name="reason"
          maxLength={1000}
          required
        />
      )}
    </Action>
  );
}

export function Finance({
  data,
  refresh,
  status,
  year,
  setYear,
  page,
  setPage,
}: {
  data: FinanceData;
  refresh: () => void;
  status: Status;
  year: string;
  setYear: (value: string) => void;
  page: number;
  setPage: (value: number) => void;
}) {
  const [tab, setTab] = useState("giving");
  const [filter, setFilter] = useState("all");
  const ledgerRows = data.rows.filter((row) => filter === "all" || row.status === filter);
  const allowed = status.permissions;
  const today = localDate();
  const currentMonth = today.slice(0, 7);
  const verifiedDays = data.analytics ?? data.rows
    .filter((row) => row.status === "verified" && !reversed(row))
    .map((row) => ({ given_on: row.given_on, total_cents: row.amount_cents }));
  const verifiedTotal = verifiedDays.reduce((sum, day) => sum + Number(day.total_cents), 0);
  const verifiedThisMonth = verifiedDays
    .filter((day) => day.given_on.slice(0, 7) === currentMonth)
    .reduce((sum, day) => sum + Number(day.total_cents), 0);
  const receiptRequests = data.rows.filter((row) => row.status === "pending_receipt").length;
  const pendingVerification = data.rows.filter((row) => row.status === "pending_verification").length;
  return (
    <div className="stack">
      {data.analytics && (
        <>
          <GivingSummary days={data.analytics} showSpecial />
          <GivingAnalytics days={data.analytics} today={today} church />
        </>
      )}
      <div className="grid4 kpis finance-kpis">
        <Metric label="Total verified" value={peso(verifiedTotal)} hint={data.analytics ? "All-time verified contributions" : "On this ledger page"} icon="▣" />
        <Metric label="Verified this month" value={peso(verifiedThisMonth)} hint={data.analytics ? "Current calendar month" : "On this ledger page"} icon="▥" />
        <Metric label="Receipt requests" value={String(receiptRequests)} hint="On this ledger page" icon="↥" />
        <Metric label="Pending verification" value={String(pendingVerification)} hint="On this ledger page" icon="◷" />
      </div>
      <div className="portal-tabs" aria-label="Finance views">
        {[
          ["giving", "Transactions"],
          ["setup", "Pledges & fees"],
          ["report", "Reports"],
        ].map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={"btn " + (tab === key ? "btn-dark" : "btn-outline")}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "giving" && (
        <>
          {allowed.includes("finance.record") && (
            <RecordGiving data={data} refresh={refresh} />
          )}
          {allowed.includes("finance.record") && (
            <Card title="Contribution categories">
              <Action
                path="create-category"
                label="Add contribution category"
                onDone={refresh}
              >
                <div className="form-grid">
                  <Field
                    label="Category name"
                    name="name"
                    required
                    maxLength={80}
                  />
                  <Field
                    label="Category code"
                    name="code"
                    required
                    maxLength={40}
                    pattern="[a-z][a-z0-9_]*"
                  />
                  <Select
                    label="Classification"
                    name="classification"
                    options={[
                      ["donation", "Donation"],
                      ["pledge", "Pledge"],
                      ["event_fee", "Event fee"],
                    ]}
                  />
                </div>
              </Action>
            </Card>
          )}
          <Card title="Giving ledger">
            <Select
              label="Status filter"
              name="filter"
              onChange={setFilter}
              options={[
                ["all", "All recent entries"],
                ["pending_receipt", "Receipt needed"],
                ["pending_verification", "Awaiting Finance review"],
                ["verified", "Verified"],
                ["rejected", "Rejected"],
              ]}
            />
            {ledgerRows.length ? (
              <ScrollRegion key={`${page}:${filter}`} label="Giving ledger entries">
                {ledgerRows.map((row) => (
                  <details className="record" key={row.id}>
                    <summary className="ledger-summary">
                      <strong>
                        {row.member_id
                          ? person(
                              data.people.find(
                                (entry) => entry.id === row.member_id,
                              ) || {
                                first_name: "Recorded",
                                last_name: "member",
                              },
                            )
                          : "Anonymous offering"}
                      </strong>
                      <span>{dateLabel(row.given_on)}</span>
                      <span>{peso(row.amount_cents)}</span>
                      <Badge value={reversed(row) ? "reversed" : row.status} />
                    </summary>
                    <div className="stack-sm record-details">
                      <p>
                        {row.method === "gcash" ? "GCash" : "Cash"}
                        {row.reference && " · Reference " + row.reference}
                      </p>
                      {row.rejection_reason && (
                        <p className="form-error">{row.rejection_reason}</p>
                      )}
                      {row.current_receipt_id && (
                        <div>
                          <ReceiptLink id={row.id} />
                        </div>
                      )}
                      {row.status === "pending_verification" &&
                        allowed.includes("finance.verify") && (
                          <Review row={row} refresh={refresh} />
                        )}
                      {row.status === "verified" &&
                        !reversed(row) &&
                        allowed.includes("finance.reverse") && (
                          <Action
                            path="reverse-giving"
                            label="Reverse contribution"
                            style="outline"
                            onDone={refresh}
                          >
                            <RecordId id={row.id} />
                            <Field
                              label="Reason for reversal"
                              name="reason"
                              required
                              minLength={5}
                            />
                          </Action>
                        )}
                    </div>
                  </details>
                ))}
              </ScrollRegion>
            ) : (
              <p className="muted">No entries match this filter on this page.</p>
            )}
            <div className="between">
              <button
                className="btn btn-outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <span className="muted">Page {page}</span>
              <button
                className="btn btn-outline"
                disabled={data.rows.length < 50}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </Card>
        </>
      )}
      {tab === "setup" && (
        <FinanceSetup data={data} refresh={refresh} permissions={allowed} />
      )}
      {tab === "report" && (
        <Card title="Verified collections">
          <Select
            label="Report year"
            name="year"
            defaultValue={year}
            onChange={setYear}
            options={Array.from({ length: 16 }, (_, index) => {
              const value = String(new Date().getFullYear() + 1 - index);
              return [value, value];
            })}
          />
          {data.report.length > 0 && (
            <>
              <p>
                <strong>{year} total</strong>{" "}
                {peso(
                  data.report.reduce(
                    (total, row) => total + Number(row.total_cents),
                    0,
                  ),
                )}
              </p>
              <Table
                label="Quarterly verified collections"
                columns={["Quarter", "Verified total"]}
                rows={[0, 1, 2, 3].map((quarter) => [
                  "Q" + (quarter + 1),
                  peso(
                    data.report
                      .filter(
                        (row) =>
                          Math.floor(
                            (Number(row.given_month.slice(5, 7)) - 1) / 3,
                          ) === quarter,
                      )
                      .reduce(
                        (total, row) => total + Number(row.total_cents),
                        0,
                      ),
                  ),
                ])}
              />
            </>
          )}
          <Table
            label="Monthly verified collections"
            columns={["Month", "Category", "Verified total"]}
            rows={data.report.map((row) => [
              row.given_month.slice(0, 7),
              row.name,
              peso(row.total_cents),
            ])}
          />
        </Card>
      )}
    </div>
  );
}

function Metric({ label, value, hint, icon }: { label: string; value: string; hint: string; icon: string }) {
  return <section className="card kpi"><div className="kpi-upper"><span className="kpi-label">{label}</span><span className="kpi-icon">{icon}</span></div><div className="big">{value}</div><div className="kpi-trend">{hint}</div></section>;
}

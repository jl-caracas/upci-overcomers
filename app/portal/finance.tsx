"use client";

import { useState } from "react";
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
  due_month?: string;
};
type GivingData = {
  rows: GivingRow[];
  balances: { pledges: Balance[]; fees: Balance[] };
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
        columns={[
          "Commitment",
          "Expected",
          "Verified paid",
          "Balance",
          "Status",
        ]}
        rows={rows.map((row) => [
          row.due_month
            ? row.title + " · " + row.due_month.slice(0, 7)
            : row.title,
          peso(row.expected_cents),
          peso(row.paid_cents),
          peso(row.remaining_cents),
          <Badge key="status" value={row.payment_status} />,
        ])}
      />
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
  return (
    <div className="stack">
      <Card title="Giving history">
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
      </Card>
      <Balances title="Pledge installments" rows={data.balances.pledges} />
      <Balances title="Event collections" rows={data.balances.fees} />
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

  function applySlip(draft: GivingSlip) {
    const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
    const matches = data.people.filter((row) => normalize(person(row)) === normalize(draft.name));
    const memberId = matches.length === 1 ? matches[0].id : "";
    const allocations = slipCategories.flatMap(({ key, label, codes }) => {
      const cents = slipCents(draft.amounts[key]);
      if (!cents) return [];
      const category = data.types.find((type) => codes.some((code) => code === type.code));
      return [{ label, amount: slipAmount(cents), type: category?.id }];
    });

    setImported({ id: nextLine, date: draft.date, member: memberId, query: memberId ? "" : draft.name.trim() });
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
            <MemberPicker label="Participants" name="participants" options={memberOptions} multiple />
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
  const allowed = status.permissions;
  const verifiedRows = data.rows.filter((row) => row.status === "verified");
  const verifiedTotal = verifiedRows.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const currentMonth = localDate().slice(0, 7);
  const verifiedThisMonth = verifiedRows
    .filter((row) => row.given_on.slice(0, 7) === currentMonth)
    .reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const receiptRequests = data.rows.filter((row) => row.status === "pending_receipt").length;
  const pendingVerification = data.rows.filter((row) => row.status === "pending_verification").length;
  return (
    <div className="stack">
      <div className="grid4 kpis finance-kpis">
        <Metric label="Total verified" value={peso(verifiedTotal)} hint="Verified contributions only" icon="▣" />
        <Metric label="Verified this month" value={peso(verifiedThisMonth)} hint="Current calendar month" icon="▥" />
        <Metric label="Receipt requests" value={String(receiptRequests)} hint="Member upload required" icon="↥" />
        <Metric label="Pending verification" value={String(pendingVerification)} hint="Finance review needed" icon="◷" />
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
            {data.rows
              .filter((row) => filter === "all" || row.status === filter)
              .map((row) => (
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
            {!data.rows.some(
              (row) => filter === "all" || row.status === filter,
            ) && (
              <p className="muted">
                No entries match this filter on this page.
              </p>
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

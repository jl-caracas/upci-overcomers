"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  givingCategories,
  installmentStatus,
  monthLabel,
  monthlyGiving,
  type GivingCategory,
  type GivingDay,
} from "@/lib/giving-analytics";
import { usePortalText } from "./preferences";
import { GivingAnalytics, GivingSummary } from "./giving-analytics";
import { GivingSlipScan } from "./giving-slip-scan";
import { slipAmount, slipCategories, slipCents, type GivingSlip } from "./giving-slip";
import {
  Action,
  api,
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

function displayGivingReference(reference: string) {
  // Historical fixture references keep their original values in the verified ledger.
  return reference.replace(/^TEST-ADMIN-ACTIVITY-2026-12-TEST-(ADMIN-(?:SUPER|FINANCE|MEMBERSHIP|MEDIA|RESERVATION)-2026-(?:07|08|09|10|11))$/, "$1");
}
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
type FinanceMember = Person & { member_number: string };
type FinanceRow = GivingRow & {
  members: FinanceMember | null;
  contribution_allocations: {
    id: string;
    type_id: string;
    amount_cents: number;
    pledge_period_id: string | null;
    event_fee_obligation_id: string | null;
  }[];
};
type FinanceData = {
  rows: FinanceRow[];
  people: FinanceMember[];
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

function ReceiptPreview({ id }: { id: string }) {
  const t = usePortalText();
  const [preview, setPreview] = useState<"loading" | "ready" | "error" | null>(null);
  return (
    <>
      <button type="button" className="btn btn-outline" aria-haspopup="dialog" onClick={() => setPreview("loading")}>
        {t("View receipt")}
      </button>
      {preview && (
        <FinanceDialog title={t("Receipt preview")} closeLabel={t("Close")} onClose={() => setPreview(null)}>
          {preview === "loading" && <p role="status">{t("Loading receipt…")}</p>}
          {preview === "error" ? (
            <p className="form-error" role="alert">{t("Could not load the receipt. Close the preview and try again.")}</p>
          ) : (
            // Load the private image directly through the authorized, short-lived receipt URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="receipt-preview-image"
              src={"/api/chms/receipt?" + new URLSearchParams({ id })}
              alt={t("GCash receipt")}
              referrerPolicy="no-referrer"
              hidden={preview === "loading"}
              onLoad={() => setPreview("ready")}
              onError={() => setPreview("error")}
            />
          )}
        </FinanceDialog>
      )}
    </>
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

// Show how verified giving is split by category and month.
function GivingBreakdown({ data, today, showSpecial }: { data: GivingData; today: string; showSpecial: boolean }) {
  const t = usePortalText();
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
      <div className="liquid-segments" role="group" aria-label={t("Giving categories")}>
        {givingCategories.filter(([key]) => showSpecial || key !== "special_pledge").map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={activeCategory === key}
            onClick={() => setCategory(key)}
          >{t(label)}</button>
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

// Show members their own donations and let them upload or replace a GCash receipt when requested.
export function MyGiving({
  data,
  refresh,
  canUpload,
}: {
  data: GivingData;
  refresh: () => void;
  canUpload: boolean;
}) {
  const t = usePortalText();
  const today = localDate();
  const showSpecial = data.balances.pledges.some((row) => row.kind === "special");
  const needsReceipt = canUpload && data.rows.some((row) => ["pending_receipt", "rejected"].includes(row.status));
  return (
    <div className="stack">
      <GivingSummary days={data.analytics} showSpecial={showSpecial} />
      <GivingBreakdown data={data} today={today} showSpecial={showSpecial} />
      <GivingAnalytics days={data.analytics} today={today} />
      <details className="card giving-transactions" open={needsReceipt}>
        <summary className="card-title">{t("Transactions & receipts")}</summary>
        <ScrollRegion label="Transactions and receipts" className="stack">
          {data.rows.length ? (
            data.rows.map((row) => (
              <article className="record stack-sm" key={row.id}>
                <div className="between gap8">
                  <strong>
                    {peso(row.amount_cents)} ·{" "}
                    {row.method === "gcash" ? "GCash" : t("Cash")}
                  </strong>
                  <Badge value={reversed(row) ? "reversed" : row.status} />
                </div>
                <small className="muted">
                  {dateLabel(row.given_on)}
                  {row.reference && " · Reference " + displayGivingReference(row.reference)}
                </small>
                {row.rejection_reason && (
                  <p className="form-error">{row.rejection_reason}</p>
                )}
                {row.current_receipt_id && (
                  <div>
                    <ReceiptPreview id={row.id} />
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
            <p className="muted">{t("You have no recorded giving yet.")}</p>
          )}
        </ScrollRegion>
      </details>
      {data.balances.fees.length > 0 && <Balances title="Event collections" rows={data.balances.fees} />}
    </div>
  );
}

type GivingLine = {
  id: number;
  label?: string;
  type?: string;
  amount?: string;
  pledgePeriod?: string;
  feeObligation?: string;
};

// Each allocation assigns part of one gift to a category, pledge installment, or event fee.
function Allocation({
  data,
  member,
  index,
  line,
  remove,
  originalMember,
}: {
  data: FinanceData;
  member: string;
  index: number;
  line: GivingLine;
  remove?: () => void;
  originalMember?: string | null;
}) {
  const categories = data.types.filter((row) => member || row.code === "offering");
  const initialType = categories.find((row) => row.id === line.type)?.id;
  const [type, setType] = useState(initialType ?? "");
  const selected = categories.find((row) => row.id === type);
  const keepTarget = member === originalMember && type === line.type;
  const pledgeOptions: [string, string][] = data.pledgeTargets
    .filter((row) => row.pledges.member_id === member && row.pledges.type_id === type)
    .map((row) => [row.id, row.pledges.title + " · " + row.due_month.slice(0, 7)]);
  const feeOptions: [string, string][] = data.feeTargets
    .filter((row) => row.member_id === member)
    .map((row) => [row.id, row.event_fees.title]);
  if (keepTarget && line.pledgePeriod && !pledgeOptions.some(([id]) => id === line.pledgePeriod))
    pledgeOptions.push([line.pledgePeriod, "Current installment"]);
  if (keepTarget && line.feeObligation && !feeOptions.some(([id]) => id === line.feeObligation))
    feeOptions.push([line.feeObligation, "Current event obligation"]);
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
            defaultValue={keepTarget ? line.pledgePeriod : undefined}
            options={pledgeOptions}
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
            defaultValue={keepTarget ? line.feeObligation : undefined}
            options={feeOptions}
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

function ContributionForm({
  data,
  requestId,
  original,
  fixedMember,
  onSaved,
}: {
  data: FinanceData;
  requestId: string;
  original?: FinanceRow;
  fixedMember?: Person;
  onSaved: (form: HTMLFormElement) => void;
}) {
  const [member, setMember] = useState(fixedMember?.id ?? original?.member_id ?? "");
  const [method, setMethod] = useState("cash");
  const [lines, setLines] = useState<GivingLine[]>(() => original?.contribution_allocations.map((line, id) => ({
    id,
    type: line.type_id,
    amount: slipAmount(line.amount_cents),
    pledgePeriod: line.pledge_period_id ?? undefined,
    feeObligation: line.event_fee_obligation_id ?? undefined,
  })) ?? [{ id: 0 }]);
  const [nextLine, setNextLine] = useState(lines.length);
  const [imported, setImported] = useState<{ id: number; date: string; member: string; query: string }>();
  const [scanPendingReview, setScanPendingReview] = useState(false);
  const people = data.people;
  const previousGiver = original?.members;
  const memberOptions = previousGiver && !people.some((row) => row.id === previousGiver.id)
    ? [...people, previousGiver]
    : people;

  // Use scanned values to fill the form for review. Select a member automatically only when exactly one name matches.
  function applySlip(draft: GivingSlip) {
    const normalize = (name: string) => name.normalize("NFC").trim().replaceAll("’", "'").replace(/\s+/g, " ").toLowerCase();
    const matches = data.people.filter((row) => normalize(person(row)) === normalize(draft.name));
    const memberId = fixedMember?.id ?? (matches.length === 1 ? matches[0].id : "");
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
  }

  return (
    <div className="stack">
      {!original && <GivingSlipScan onApply={applySlip} />}
      {original && <p className="muted">Saving a correction reverses the original entry and records a replacement.</p>}
      <Action
        path={original ? "correct-cash-giving" : "record-giving"}
        label={original ? "Save correction" : "Save contribution"}
        reset={false}
        onDone={onSaved}
      >
        <input type="hidden" name="request_id" value={requestId} />
        {original && <RecordId id={original.id} />}
        <div key={imported?.id} className="form-grid">
          {fixedMember ? (
            <div>
              <p className="muted small">Giver</p>
              <strong>{person(fixedMember)}</strong>
              <input type="hidden" name="member" value={fixedMember.id} />
            </div>
          ) : <MemberPicker
            label="Giver"
            name="member"
            emptyLabel="Anonymous offering"
            options={memberOptions.map((row) => [row.id, memberLabel(row)])}
            required={method === "gcash"}
            initialValue={imported?.member ?? original?.member_id ?? undefined}
            initialQuery={imported?.query}
            onChange={setMember}
          />}
          {!original && (
            <Select
              label="Payment method"
              name="method"
              defaultValue={method}
              onChange={setMethod}
              options={[["cash", "Cash"], ["gcash", "GCash"]]}
            />
          )}
          <Field
            label="Giving date"
            name="given_on"
            type="date"
            defaultValue={original?.given_on ?? imported?.date ?? localDate()}
            required
          />
          {method === "gcash" && (
            <Field label="GCash reference" name="reference" maxLength={100} />
          )}
          {original && <Field label="Reference" name="reference" maxLength={100} defaultValue={original.reference ? displayGivingReference(original.reference) : ""} />}
        </div>
        {imported?.query && !member && (
          <p className="form-message muted">Choose the matching member from the Giver list.</p>
        )}
        <div className="stack-sm">
          {lines.map((line, i) => (
            <Allocation
              key={member + ":" + line.id}
              data={data}
              member={member}
              index={i}
              line={line}
              originalMember={original?.member_id}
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
        {original ? (
          <Field label="Reason for correction" name="reason" required minLength={5} maxLength={1000} />
        ) : (
          <p className="muted form-message">Cash is recorded as verified. GCash enters the receipt queue.</p>
        )}
      </Action>
    </div>
  );
}

function PledgeForm({ data, fixedMember, onSaved }: {
  data: FinanceData;
  fixedMember?: Person;
  onSaved: (form: HTMLFormElement) => void;
}) {
  const [frequency, setFrequency] = useState("monthly");
  const memberOptions: [string, string][] = data.people.map((row) => [row.id, memberLabel(row)]);
  return (
    <Action
      path="create-pledge"
      label="Save pledge schedule"
      reset={false}
      onDone={onSaved}
    >
      <Field label="Pledge title" name="title" required />
      {fixedMember ? (
        <div>
          <p className="muted small">Member</p>
          <strong>{person(fixedMember)}</strong>
          <input type="hidden" name="member" value={fixedMember.id} />
        </div>
      ) : <MemberPicker
        label="Member"
        name="member"
        options={memberOptions}
      />}
      <Select
        label="Contribution category"
        name="type"
        placeholder="Choose a pledge category"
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
  );
}

function EventCollection({ data, refresh }: { data: FinanceData; refresh: () => void }) {
  const memberOptions: [string, string][] = data.people.map((row) => [row.id, memberLabel(row)]);
  return (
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
  );
}

// Ask Finance to confirm the received transfer or record why a receipt was rejected.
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

function FinanceDialog({
  title,
  children,
  onClose,
  closeLabel = "Close form",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  closeLabel?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="modal portal-details finance-dialog"
      aria-labelledby={heading}
      onClose={onClose}
    >
      <div className="modal-header">
        <h2 className="modal-title" id={heading}>{title}</h2>
        <button className="modal-close" type="button" aria-label={closeLabel} onClick={() => dialog.current?.close()}>×</button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

type FinanceForm =
  | { kind: "contribution"; requestId: string }
  | { kind: "correction"; requestId: string; original: FinanceRow }
  | { kind: "pledge" };

function canCorrectContribution(row: FinanceRow, permissions: readonly string[]) {
  return permissions.includes("finance.record") && permissions.includes("finance.reverse") &&
    row.method === "cash" && row.status === "verified" && !reversed(row);
}

// The Directory already owns the profile dialog. Open Finance tasks above that profile.
export function MemberFinanceActions({ member, status, refresh }: {
  member: Person;
  status: Status;
  refresh: () => void;
}) {
  const [form, setForm] = useState<FinanceForm | { kind: "ledger" } | null>(null);
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");
  const canRecord = status.roles.includes("finance_admin") && status.permissions.includes("finance.record");
  const canPledge = status.roles.includes("finance_admin") && status.permissions.includes("finance.pledges");
  const canRead = status.roles.includes("finance_admin") &&
    (canRecord || status.permissions.includes("finance.verify"));
  const activeForm = form?.kind === "pledge" ? (canPledge ? form : null)
    : form?.kind === "ledger" ? (canRead ? form : null)
    : form?.kind === "correction" ? (canRecord && canCorrectContribution(form.original, status.permissions) ? form : null)
    : canRecord ? form : null;

  function open(next: FinanceForm | { kind: "ledger" }) {
    setPage(1);
    setNotice("");
    setForm(next);
  }

  function saved(submitted: HTMLFormElement, message: string) {
    submitted.closest("dialog")?.close();
    setNotice(message);
    refresh();
  }

  if (!canRead && !canPledge) return null;

  return (
    <div className="stack-sm">
      <div className="finance-actions">
        {canRecord && (
          <button className="btn btn-dark" type="button" aria-haspopup="dialog"
            onClick={() => open({ kind: "contribution", requestId: crypto.randomUUID() })}>
            Add contribution
          </button>
        )}
        {canPledge && (
          <button className="btn btn-outline" type="button" aria-haspopup="dialog" onClick={() => open({ kind: "pledge" })}>
            Add pledge
          </button>
        )}
        {canRead && (
          <button className="btn btn-outline" type="button" aria-haspopup="dialog" onClick={() => open({ kind: "ledger" })}>
            View contributions
          </button>
        )}
      </div>
      {notice && <p role="status" className="form-message">{notice}</p>}
      {activeForm && (
        <FinanceDialog
          title={activeForm.kind === "pledge" ? "Add pledge"
            : activeForm.kind === "ledger" ? "Contributions for " + person(member)
            : activeForm.kind === "correction" ? "Edit cash contribution" : "Add contribution"}
          onClose={() => setForm(null)}
        >
          <MemberFinanceData key={member.id + ":" + page} memberId={member.id} page={page}>
            {(data) => {
              if (activeForm.kind === "pledge")
                return <PledgeForm data={data} fixedMember={member} onSaved={(submitted) => saved(submitted, "Pledge schedule saved.")} />;
              if (activeForm.kind === "ledger")
                return (
                  <div className="stack">
                    <p className="muted small">Verified cash contributions can be corrected here. Manage GCash receipts in Finance.</p>
                    <Table
                      label="Member contributions"
                      columns={["Date", "Method", "Amount", "Status", "Actions"]}
                      rows={data.rows.map((row) => [
                        dateLabel(row.given_on),
                        row.method === "gcash" ? "GCash" : "Cash",
                        peso(row.amount_cents),
                        <Badge key="status" value={reversed(row) ? "reversed" : row.status} />,
                        canCorrectContribution(row, status.permissions) && (
                          <button key="edit" type="button" className="btn btn-outline"
                            onClick={() => setForm({ kind: "correction", requestId: crypto.randomUUID(), original: row })}>
                            Edit contribution
                          </button>
                        ),
                      ])}
                      empty="No contributions on this page."
                    />
                    {(page > 1 || data.rows.length === 50) && (
                      <div className="between gap8">
                        <button type="button" className="btn btn-outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
                        <span>Page {page}</span>
                        <button type="button" className="btn btn-outline" disabled={data.rows.length < 50} onClick={() => setPage(page + 1)}>Next</button>
                      </div>
                    )}
                  </div>
                );
              const original = activeForm.kind === "correction" ? activeForm.original : undefined;
              return (
                <div className="stack">
                  {original && (
                    <div>
                      <button type="button" className="btn btn-outline" onClick={() => setForm({ kind: "ledger" })}>
                        Back to contributions
                      </button>
                    </div>
                  )}
                  <ContributionForm data={data} requestId={activeForm.requestId} original={original}
                    fixedMember={member} onSaved={(submitted) => saved(submitted, original ? "Contribution corrected." : "Contribution saved.")} />
                </div>
              );
            }}
          </MemberFinanceData>
        </FinanceDialog>
      )}
    </div>
  );
}

function MemberFinanceData({ memberId, page, children }: {
  memberId: string;
  page: number;
  children: (data: FinanceData) => ReactNode;
}) {
  const [data, setData] = useState<FinanceData>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ member: memberId, page: String(page) });
    api<FinanceData>("finance?" + query, undefined, controller.signal)
      .then(setData)
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "Finance details could not be loaded.");
      });
    return () => controller.abort();
  }, [memberId, page, attempt]);

  if (error) return (
    <div className="stack">
      <p className="form-error" role="alert">{error}</p>
      <div><button type="button" className="btn btn-outline" onClick={() => {
        setError("");
        setAttempt(attempt + 1);
      }}>Try again</button></div>
    </div>
  );
  return data ? children(data) : <p className="muted" role="status">Loading Finance details…</p>;
}

// Organize Finance work into transactions, pledges and fees, and reports.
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
  const [form, setForm] = useState<FinanceForm | null>(null);
  const [notice, setNotice] = useState("");
  const ledgerRows = data.rows.filter((row) => filter === "all" || row.status === filter);
  const allowed = status.permissions;
  const canRecord = allowed.includes("finance.record");
  const canReverse = allowed.includes("finance.reverse");
  const canCorrect = canRecord && canReverse && status.roles.includes("finance_admin");
  const canAssignPledge = allowed.includes("finance.pledges");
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

  function openForm(next: FinanceForm) {
    setNotice("");
    setForm(next);
  }

  function saved(submitted: HTMLFormElement, message: string) {
    submitted.closest("dialog")?.close();
    setNotice(message);
    refresh();
  }

  return (
    <div className="stack">
      {(canRecord || canAssignPledge) && (
        <div className="finance-actions">
          {canRecord && (
            <button
              className="btn btn-dark"
              type="button"
              aria-haspopup="dialog"
              onClick={() => openForm({ kind: "contribution", requestId: crypto.randomUUID() })}
            >
              Add contribution
            </button>
          )}
          {canAssignPledge && (
            <button className="btn btn-outline" type="button" aria-haspopup="dialog" onClick={() => openForm({ kind: "pledge" })}>
              Add pledge
            </button>
          )}
        </div>
      )}
      {notice && <p className="form-message" role="status">{notice}</p>}
      <div className="liquid-segments" role="group" aria-label="Finance views">
        {[
          ["giving", "Transactions"],
          ["setup", "Pledges & fees"],
          ["report", "Reports"],
        ].map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "giving" && (
        <>
          <Card title="Giving ledger">
            {canCorrect && (
              <p className="muted small">Edit verified cash contributions directly from the ledger. GCash follows the receipt review process.</p>
            )}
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
                {ledgerRows.map((row) => {
                  const giver = row.members ?? data.people.find((entry) => entry.id === row.member_id);
                  const giverName = row.member_id ? (giver ? person(giver) : "Recorded member") : "Anonymous offering";
                  const isReversed = reversed(row);
                  const isVerified = row.status === "verified" && !isReversed;
                  const reviewReceipt = row.status === "pending_verification" && allowed.includes("finance.verify");
                  const reverseEntry = isVerified && canReverse;
                  const hasDetails = row.reference || row.rejection_reason || row.current_receipt_id || reviewReceipt || reverseEntry;
                  const summary = (
                    <>
                      <strong>{giverName}</strong>
                      <span>{row.method === "gcash" ? "GCash" : "Cash"}</span>
                      <span>{dateLabel(row.given_on)}</span>
                      <span>{peso(row.amount_cents)}</span>
                      <Badge value={isReversed ? "reversed" : row.status} />
                    </>
                  );
                  return (
                    <article className="record ledger-entry" key={row.id}>
                      {hasDetails ? (
                        <details>
                          <summary className="ledger-summary">
                            {summary}
                            <span aria-hidden="true" className="ledger-disclosure">⌄</span>
                          </summary>
                          <div className="stack-sm record-details">
                            {row.reference && <p>Reference {displayGivingReference(row.reference)}</p>}
                            {row.rejection_reason && <p className="form-error">{row.rejection_reason}</p>}
                            {row.current_receipt_id && <div><ReceiptPreview id={row.id} /></div>}
                            {reviewReceipt && <Review row={row} refresh={refresh} />}
                            {reverseEntry && (
                              <Action
                                path="reverse-giving"
                                label="Reverse contribution"
                                style="outline"
                                onDone={refresh}
                              >
                                <RecordId id={row.id} />
                                <Field label="Reason for reversal" name="reason" required minLength={5} />
                              </Action>
                            )}
                          </div>
                        </details>
                      ) : (
                        <div className="ledger-summary">{summary}</div>
                      )}
                      {canCorrect && canCorrectContribution(row, allowed) && (
                        <button
                          className="btn btn-outline"
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => openForm({
                            kind: "correction",
                            original: row,
                            requestId: crypto.randomUUID(),
                          })}
                        >
                          Edit contribution
                        </button>
                      )}
                    </article>
                  );
                })}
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
          {canRecord && (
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
        </>
      )}
      {tab === "setup" && allowed.includes("finance.event_fees") && (
        <EventCollection data={data} refresh={refresh} />
      )}
      {form?.kind === "pledge" && canAssignPledge && (
        <FinanceDialog title="Add pledge" onClose={() => setForm(null)}>
          <PledgeForm data={data} onSaved={(submitted) => saved(submitted, "Pledge schedule saved.")} />
        </FinanceDialog>
      )}
      {form && form.kind !== "pledge" && canRecord && (form.kind !== "correction" || canCorrect) && (
        <FinanceDialog
          key={form.requestId}
          title={form.kind === "correction" ? "Edit cash contribution" : "Add contribution"}
          onClose={() => setForm(null)}
        >
          <ContributionForm
            data={data}
            requestId={form.requestId}
            original={form.kind === "correction" ? form.original : undefined}
            onSaved={(submitted) => saved(submitted, form.kind === "correction" ? "Contribution corrected." : "Contribution saved.")}
          />
        </FinanceDialog>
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
    </div>
  );
}

function Metric({ label, value, hint, icon }: { label: string; value: string; hint: string; icon: string }) {
  return <section className="card kpi"><div className="kpi-upper"><span className="kpi-label">{label}</span><span className="kpi-icon">{icon}</span></div><div className="big">{value}</div><div className="kpi-trend">{hint}</div></section>;
}

"use client";

import { type FormEvent, type ReactNode, useState } from "react";

export async function api<T>(
  path: string,
  body?: FormData,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/chms/" + path, {
    method: body ? "POST" : "GET",
    body,
    cache: "no-store",
    signal,
  });
  const data = await response.json();
  if (!response.ok)
    throw new ApiError(
      data.error || "The request could not be completed.",
      response.status,
    );
  return data as T;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export const peso = (cents: number | string) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(
    Number(cents) / 100,
  );
export const dateLabel = (value?: string | null) =>
  value
    ? new Intl.DateTimeFormat("en-PH", {
        dateStyle: "medium",
        ...(value.includes("T") ? { timeStyle: "short" } : {}),
        timeZone: "Asia/Manila",
      }).format(new Date(value))
    : "—";
export const person = (row?: { first_name: string; last_name: string }) =>
  row ? row.first_name + " " + row.last_name : "Anonymous offering";
export const localDate = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(
    new Date(),
  );
export type Person = { id: string; first_name: string; last_name: string };
export type Status = {
  name: string;
  roles: string[];
  permissions: string[];
  pastor: boolean;
  unlocked: boolean;
  needsPin: boolean;
  mfa: boolean;
  defense?: boolean;
};

export function Badge({ value }: { value: string }) {
  const label: Record<string, string> = {
    pending_receipt: "Receipt needed",
    pending_verification: "Awaiting Finance review",
  };
  return (
    <span className={"badge badge-dot " + value}>
      {label[value] || value.replaceAll("_", " ")}
    </span>
  );
}

export function Card({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="card stack">
      <h2 className="card-title">{title}</h2>
      {children}
    </section>
  );
}

export function Table({
  columns,
  rows,
  empty = "No records yet.",
}: {
  columns: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th scope="col" key={column}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, col) => (
                <td key={col}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Field({
  label,
  children,
  ...props
}: React.ComponentProps<"input"> & { label: string; children?: ReactNode }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children || <input {...props} />}
    </label>
  );
}

export function Select({
  label,
  name,
  options,
  placeholder,
  defaultValue,
  required = true,
  onChange,
}: {
  label: string;
  name: string;
  options: [string, string][];
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  onChange?: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <select
        name={name}
        defaultValue={defaultValue ?? (placeholder ? "" : undefined)}
        required={required}
        onChange={(event) => onChange?.(event.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(([value, title]) => (
          <option value={value} key={value}>
            {title}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Action({
  path,
  label,
  children,
  onDone,
  reset = true,
  style = "dark",
}: {
  path: string;
  label: string;
  children?: ReactNode;
  onDone: () => void;
  reset?: boolean;
  style?: "dark" | "outline" | "purple";
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage("");
    try {
      await api(path, new FormData(form));
      if (reset) form.reset();
      setFailed(false);
      setMessage("Saved.");
      onDone();
    } catch (error) {
      setFailed(true);
      setMessage(
        error instanceof Error ? error.message : "The request failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      {children}
      <div>
        <button className={"btn btn-" + style} disabled={busy}>
          {busy ? "Please wait…" : label}
        </button>
      </div>
      {message && (
        <p
          className={"form-message" + (failed ? " form-error" : "")}
          role={failed ? "alert" : "status"}
        >
          {message}
        </p>
      )}
    </form>
  );
}

export function RecordId({ id }: { id: string }) {
  return <input type="hidden" name="id" value={id} />;
}

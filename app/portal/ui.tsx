"use client";

import { type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { usePortalText } from "./preferences";

export const portalPermissionsChanged = "chms-portal-permissions-changed";

// Send a request to the portal server and turn failures into messages the screen can handle.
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
  const fallbackMessage = "The request could not be completed.";
  const responseBody = await response.text();
  let data;
  try {
    data = JSON.parse(responseBody);
  } catch {
    if (response.ok) throw new ApiError(fallbackMessage, 502);
  }
  if (!response.ok) {
    if (data?.code === "permission_denied") window.dispatchEvent(new Event(portalPermissionsChanged));
    throw new ApiError(
      data?.error || fallbackMessage,
      response.status,
      data?.code,
    );
  }
  return data as T;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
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
export const memberLabel = (row?: { first_name: string; last_name: string; member_number?: string | null }) =>
  row?.member_number ? `${person(row)} (${row.member_number})` : person(row);
export const localDate = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(
    date,
  );
export type Person = { id: string; first_name: string; last_name: string };
export type Status = {
  name: string;
  roles: string[];
  permissions: string[];
  pastor: boolean;
  unlocked: boolean;
  needsPin: boolean;
  defense?: boolean;
};

export function Badge({ value }: { value: string }) {
  const t = usePortalText();
  const label: Record<string, string> = {
    done: "Done",
    missed: "Missed",
    pending: "Pending",
    pending_receipt: "Receipt needed",
    pending_verification: "Awaiting Finance review",
  };
  return (
    <span className={"badge badge-dot " + value}>
      {t(label[value] || value.replaceAll("_", " "))}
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
  const t = usePortalText();
  return (
    <section className="card stack">
      <h2 className="card-title">{t(title)}</h2>
      {children}
    </section>
  );
}

export function ScrollRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const t = usePortalText();
  return (
    <div className={className ? `portal-scroll ${className}` : "portal-scroll"} role="region" aria-label={t(label)} tabIndex={0}>
      {children}
    </div>
  );
}

export function Table({
  label,
  columns,
  rows,
  empty = "No records yet.",
}: {
  label: string;
  columns: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  const t = usePortalText();
  if (!rows.length) return <p className="muted">{t(empty)}</p>;
  return (
    <ScrollRegion label={label} className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th scope="col" key={column}>
                {t(column)}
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
    </ScrollRegion>
  );
}

export function Field({
  label,
  children,
  ...props
}: React.ComponentProps<"input"> & { label: string; children?: ReactNode }) {
  const t = usePortalText();
  return (
    <label className="form-field">
      <span>{t(label)}</span>
      {children || <input {...props} placeholder={props.placeholder && t(props.placeholder)} />}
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
  const t = usePortalText();
  return (
    <Field label={label}>
      <select
        name={name}
        defaultValue={defaultValue ?? (placeholder ? "" : undefined)}
        required={required}
        onChange={(event) => onChange?.(event.target.value)}
      >
        {placeholder && <option value="">{t(placeholder)}</option>}
        {options.map(([value, title]) => (
          <option value={value} key={value}>
            {title}
          </option>
        ))}
      </select>
    </Field>
  );
}

// Let staff search for members and select the right record without typing its database ID.
export function MemberPicker({
  label,
  name,
  options,
  required = true,
  emptyLabel,
  multiple = false,
  allOptionName,
  initialValue,
  initialQuery,
  onChange,
}: {
  label: string;
  name: string;
  options: [string, string][];
  required?: boolean;
  emptyLabel?: string;
  multiple?: boolean;
  allOptionName?: string;
  initialValue?: string;
  initialQuery?: string;
  onChange?: (value: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<string[]>(initialValue ? [initialValue] : []);
  const [includeAll, setIncludeAll] = useState(false);
  const [query, setQuery] = useState<string | null>(initialQuery || null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const selected = values
    .map((value) => options.find(([id]) => id === value))
    .filter((option) => option !== undefined);
  const normalize = (value: string) =>
    value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const terms = normalize(query ?? "").trim().split(/\s+/).filter(Boolean);
  const matches = options.filter(([value, title]) => {
    if (multiple && values.includes(value)) return false;
    const normalized = normalize(title);
    return terms.every((term) => normalized.includes(term));
  });
  const choices: [string, string][] =
    emptyLabel && !required && !multiple && terms.length === 0
      ? [["", emptyLabel], ...matches]
      : matches;
  const committed = multiple || query === null ? selected : [];
  const needsChoice = !includeAll && !committed.length &&
    (required || (!multiple && (Boolean(query?.trim()) || selected.length > 0)));
  const activeId = open && choices[active] ? `${id}-option-${active}` : undefined;

  useEffect(() => {
    input.current?.setCustomValidity(needsChoice ? "Choose a member from the list." : "");
  }, [needsChoice]);

  useEffect(() => {
    const form = input.current?.form;
    const reset = () => {
      setValues([]);
      setIncludeAll(false);
      setQuery(null);
      setOpen(false);
      setActive(-1);
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function choose(value: string) {
    input.current?.focus();
    setValues(multiple ? [...values, value] : value ? [value] : []);
    setQuery(null);
    setOpen(multiple);
    setActive(-1);
    onChange?.(value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        setOpen(true);
        const step = event.key === "ArrowDown" ? 1 : -1;
        if (choices.length) {
          setActive((index) => index < 0
            ? (step === 1 ? 0 : choices.length - 1)
            : Math.max(0, Math.min(choices.length - 1, index + step)));
        }
        break;
      }
      case "Enter":
        if (open && choices[active]) {
          event.preventDefault();
          choose(choices[active][0]);
        }
        break;
      case "Escape":
        if (open || query !== null) {
          event.preventDefault();
          event.stopPropagation();
          setQuery(null);
          setOpen(false);
          setActive(-1);
        }
        break;
    }
  }

  return (
    <div className="form-field member-picker" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        setOpen(false);
        setActive(-1);
      }
    }}>
      <label htmlFor={id}>{label}</label>
      {multiple && allOptionName && (
        <label className={"checkline" + (includeAll ? " checked" : "")}>
          <input
            type="checkbox"
            name={allOptionName}
            value="true"
            checked={includeAll}
            onChange={(event) => {
              setIncludeAll(event.target.checked);
              setQuery(null);
              setOpen(false);
              setActive(-1);
            }}
          />
          All members
        </label>
      )}
      {!includeAll && multiple && selected.length > 0 && (
        <ScrollRegion label={`${label} selected`} className="member-picker-selected">
          {selected.map(([value, title]) => (
            <button
              className="member-picker-chip"
              type="button"
              key={value}
              aria-label={`Remove ${title}`}
              onClick={() => {
                input.current?.focus();
                setValues((current) => current.filter((id) => id !== value));
              }}
            >
              {title} <span aria-hidden="true">×</span>
            </button>
          ))}
        </ScrollRegion>
      )}
      <div className="member-picker-control">
        <input
          id={id}
          ref={input}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          aria-activedescendant={activeId}
          aria-required={required && !includeAll}
          disabled={includeAll}
          placeholder={emptyLabel && !required ? `${emptyLabel} or search by name` : "Search by name"}
          value={query ?? (multiple ? "" : selected[0]?.[1] ?? "")}
          onFocus={(event) => {
            setOpen(true);
            event.currentTarget.select();
          }}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActive(event.target.value.trim() ? 0 : -1);
          }}
          onKeyDown={onKeyDown}
        />
        <div className="member-picker-popup" hidden={!open}>
          <div id={`${id}-options`} role="listbox" aria-label={label}>
            {open && choices.map(([value, title], index) => (
              <button
                id={`${id}-option-${index}`}
                key={value}
                type="button"
                tabIndex={-1}
                role="option"
                aria-selected={selected.some(([id]) => id === value)}
                data-active={active === index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(value)}
              >
                {title}
              </button>
            ))}
          </div>
          {open && choices.length === 0 && <p role="status">No matching members.</p>}
        </div>
      </div>
      {!includeAll && committed.map(([value]) => (
        <input key={value} type="hidden" name={name} value={value} />
      ))}
    </div>
  );
}

// Reuse the same form behavior for saving, showing errors, and refreshing after a successful change.
export function Action({
  path,
  label,
  children,
  onDone,
  reset = true,
  style = "dark",
  successMessage = "Saved.",
  clearFeedbackOnInput = false,
}: {
  path: string;
  label: string;
  children?: ReactNode;
  onDone: (form: HTMLFormElement) => void | Promise<void>;
  reset?: boolean;
  style?: "dark" | "outline" | "purple";
  successMessage?: string;
  clearFeedbackOnInput?: boolean;
}) {
  const t = usePortalText();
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
      await onDone(form);
      setFailed(false);
      setMessage(successMessage);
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
    <form className="stack" onSubmit={submit} onInput={clearFeedbackOnInput ? () => setMessage("") : undefined}>
      {children}
      <div>
        <button className={"btn btn-" + style} disabled={busy}>
          {t(busy ? "Please wait…" : label)}
        </button>
      </div>
      {message && (
        <p
          className={"form-message" + (failed ? " form-error" : "")}
          role={failed ? "alert" : "status"}
        >
          {failed ? message : t(message)}
        </p>
      )}
    </form>
  );
}

export function RecordId({ id }: { id: string }) {
  return <input type="hidden" name="id" value={id} />;
}

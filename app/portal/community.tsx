"use client";

import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";
import { canPublishAnnouncements } from "@/lib/announcements";
import { MemberFinanceActions } from "./finance";
import { NavigationIcon } from "./navigation-icon";
import { usePortalLocale, usePortalText } from "./preferences";
import {
  Action,
  api,
  Badge,
  Card,
  dateLabel,
  days,
  Field,
  localDate,
  memberLabel,
  MemberPicker,
  person,
  type Person,
  RecordId,
  ScrollRegion,
  Select,
  type Status,
} from "./ui";

type Update = { refresh: () => void; status: Status };
type Announcement = {
  id: string;
  title: string;
  content: string;
  event_date: string | null;
  status: string;
};
type Booking = {
  id: string;
  title: string;
  purpose: string;
  starts_at: string;
  ends_at: string;
  status: string;
  decision_note: string | null;
};

function AnnouncementFields({ row }: { row?: { title: string; event_date?: string | null; content?: string | null } }) {
  return (
    <>
      <div className="form-grid">
        <Field label="Title" name="title" required maxLength={200} defaultValue={row?.title} />
        <Field label="Event date" type="date" name="event_date" defaultValue={row?.event_date ?? ""} />
      </div>
      <Field label="Announcement">
        <textarea name="content" required maxLength={4000} defaultValue={row?.content ?? ""} />
      </Field>
    </>
  );
}

function CalendarRecordMaintenance({ kind, id, onDone, children }: {
  kind: "announcement" | "event";
  id: string;
  onDone: () => void;
  children: ReactNode;
}) {
  const t = usePortalText();
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const panelId = useId();
  const labels = kind === "event" ? {
    edit: "Edit event", remove: "Delete event", confirm: "Permanently delete this event?",
  } : {
    edit: "Edit announcement", remove: "Delete announcement", confirm: "Permanently delete this announcement?",
  };
  function finish() {
    setMode(null);
    onDone();
  }
  return (
    <div className="stack-sm">
      <div className="portal-tabs">
        <button type="button" className="icon-btn" aria-label={t(labels.edit)} title={t(labels.edit)}
          aria-expanded={mode === "edit"} aria-controls={panelId} onClick={() => setMode(mode === "edit" ? null : "edit")}>
          <NavigationIcon name="edit" />
        </button>
        <button type="button" className="icon-btn" aria-label={t(labels.remove)} title={t(labels.remove)}
          aria-expanded={mode === "delete"} aria-controls={panelId} onClick={() => setMode(mode === "delete" ? null : "delete")}>
          <NavigationIcon name="trash" />
        </button>
      </div>
      <div id={panelId} hidden={!mode} className="stack-sm">
        {mode === "edit" && (
          <Action path={`edit-${kind}`} label="Save changes" onDone={finish} reset={false}>
            <RecordId id={id} />
            {children}
          </Action>
        )}
        {mode === "delete" && (
          <Action path={`delete-${kind}`} label="Confirm deletion" onDone={finish}>
            <RecordId id={id} />
            <p>{t(labels.confirm)}</p>
            <div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setMode(null)}>{t("Cancel")}</button>
            </div>
          </Action>
        )}
      </div>
    </div>
  );
}

// Show church announcements and give authorized staff a way to review or publish them.
function Announcements({
  data,
  refresh,
  status,
}: Update & { data: { rows: Announcement[]; review: boolean } }) {
  const t = usePortalText();
  const [showAddForm, setShowAddForm] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const addFormId = useId();
  const publish = canPublishAnnouncements(status);
  const canAdd = status.permissions.includes("announcement.submit");
  const canEdit = publish && data.review && data.rows.length > 0;
  return (
    <div className="stack">
      <Card
        title={
          data.review
            ? "Announcements and review queue"
            : "Church announcements"
        }
      >
        {(canAdd || canEdit) && (
          <div className="portal-tabs">
            {canAdd && (
              <button type="button" className="btn btn-dark" aria-expanded={showAddForm}
                aria-controls={addFormId} onClick={() => setShowAddForm((value) => !value)}>
                <span aria-hidden="true">{showAddForm ? "−" : "+"}</span>
                {t(showAddForm ? "Hide announcement form" : "Add announcement")}
              </button>
            )}
            {canEdit && (
              <button type="button" className="icon-btn" aria-label={t("Edit announcements")} title={t("Edit announcements")}
                aria-pressed={editMode} onClick={() => setEditMode((value) => !value)}>
                <NavigationIcon name="edit" />
              </button>
            )}
          </div>
        )}
        {canAdd && (
          <div id={addFormId} hidden={!showAddForm}>
            <Action
              path="submit-announcement"
              label={publish ? "Publish announcement" : "Submit for review"}
              onDone={refresh}
            >
              <AnnouncementFields />
            </Action>
          </div>
        )}
        {data.rows.length ? (
          <ScrollRegion label="Announcement records" className="stack">
            {data.rows.map((row) => (
              <article key={row.id} className="record stack-sm">
                <div className="between gap8">
                  <strong>{row.title}</strong>
                  <Badge value={row.status} />
                </div>
                <p className="preserve-lines">{row.content}</p>
                {row.event_date && (
                  <small className="muted">{dateLabel(row.event_date)}</small>
                )}
                {canEdit && editMode && (
                  <CalendarRecordMaintenance kind="announcement" id={row.id} onDone={refresh}>
                    <AnnouncementFields row={row} />
                  </CalendarRecordMaintenance>
                )}
                {row.status === "pending" && data.review && (
                  <Action
                    path="review-announcement"
                    label="Save decision"
                    onDone={refresh}
                  >
                    <RecordId id={row.id} />
                    <Select
                      label="Decision"
                      name="status"
                      placeholder="Choose a decision"
                      options={[
                        ["published", "Publish"],
                        ["rejected", "Reject"],
                      ]}
                    />
                  </Action>
                )}
              </article>
            ))}
          </ScrollRegion>
        ) : (
          <p className="muted">{t("No announcements yet.")}</p>
        )}
      </Card>
    </div>
  );
}

// Let members request the building and authorized staff decide pending requests.
export function Reservations({
  data,
  refresh,
}: Update & { data: { rows: Booking[]; review: boolean; request: boolean } }) {
  const t = usePortalText();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [calendarRevision, setCalendarRevision] = useState(0);

  function refreshBookings() {
    refresh();
    setCalendarRevision((current) => current + 1);
  }

  function chooseDate(date: string) {
    setStartDate(date);
    setEndDate(date);
  }

  return (
    <div className="stack">
      <BookingCalendar selected={startDate} onSelect={data.request ? chooseDate : undefined} revision={calendarRevision} />
      {data.request && (
        <Card title="Request the church building">
          <Action
            path="request-reservation"
            label="Send request"
            onDone={() => {
              chooseDate("");
              setStartTime("");
              setEndTime("");
              refreshBookings();
            }}
          >
            <Field label="Activity name" name="title" required maxLength={200} />
            <Field label="Purpose">
              <textarea name="purpose" required maxLength={1000} />
            </Field>
            <div className="form-grid">
              <Field label="Start date" type="date" value={startDate} required onChange={(event) => {
                const value = event.target.value;
                if (!endDate || endDate === startDate || endDate < value) setEndDate(value);
                setStartDate(value);
              }} />
              <Field label="Start time (Manila)" type="time" value={startTime} required onChange={(event) => setStartTime(event.target.value)} />
              <Field label="End date" type="date" value={endDate} min={startDate || undefined} required onChange={(event) => setEndDate(event.target.value)} />
              <Field label="End time (Manila)" type="time" value={endTime} min={startDate === endDate ? startTime || undefined : undefined}
                required onChange={(event) => setEndTime(event.target.value)} />
            </div>
            <input type="hidden" name="starts_at" value={startDate && startTime ? startDate + "T" + startTime : ""} />
            <input type="hidden" name="ends_at" value={endDate && endTime ? endDate + "T" + endTime : ""} />
          </Action>
        </Card>
      )}
      <Card
        title={
          data.review
            ? "Building reservations and review queue"
            : "Approved bookings and your requests"
        }
      >
        {data.rows.length ? (
          <ScrollRegion label="Reservation records" className="stack">
            {data.rows.map((row) => (
              <article key={row.id} className="record stack-sm">
                <div className="between gap8">
                  <strong>{row.title}</strong>
                  <Badge value={row.status} />
                </div>
                <p>{row.purpose}</p>
                <small>
                  {dateLabel(row.starts_at)} to {dateLabel(row.ends_at)}
                </small>
                {row.decision_note && (
                  <p className="muted">{row.decision_note}</p>
                )}
                {row.status === "pending" && data.review && (
                  <Action
                    path="review-reservation"
                    label="Save decision"
                    onDone={refreshBookings}
                  >
                    <RecordId id={row.id} />
                    <div className="form-grid">
                      <Select
                        label="Decision"
                        name="status"
                        placeholder="Choose a decision"
                        options={[
                          ["approved", "Approve"],
                          ["rejected", "Reject"],
                        ]}
                      />
                      <Field
                        label="Decision note"
                        name="decision_note"
                        maxLength={1000}
                      />
                    </div>
                  </Action>
                )}
              </article>
            ))}
          </ScrollRegion>
        ) : (
          <p className="muted">{t("No building reservations yet.")}</p>
        )}
      </Card>
    </div>
  );
}

function DateRange({ start, end }: { start: string; end?: string }) {
  return (
    <div className="form-grid calendar-date-range">
      <Field
        label="Starts (Manila time)"
        name="starts_at"
        type="datetime-local"
        defaultValue={start}
        required
      />
      <Field
        label="Ends (Manila time)"
        name="ends_at"
        type="datetime-local"
        defaultValue={end}
      />
    </div>
  );
}

type CalendarRow = {
  id: string;
  title: string;
  starts_at?: string | null;
  event_date?: string | null;
  ends_at?: string | null;
};

const calendarKinds = {
  event: "Church event",
  reservation: "Building reservation",
  announcement: "Announcement",
};

type CalendarItem = CalendarRow & {
  kind: keyof typeof calendarKinds;
  description?: string | null;
};

const manilaDateTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function eventTimeField(value?: string | null) {
  return value ? manilaDateTime.format(new Date(value)).replace(" ", "T") : "";
}

function EventFields({ date, item, titleRef }: { date?: string; item?: CalendarItem; titleRef?: Ref<HTMLInputElement> }) {
  return (
    <>
      <Field ref={titleRef} label="Title" name="title" required maxLength={200} defaultValue={item?.title} />
      <Field label="Description">
        <textarea name="description" maxLength={3000} defaultValue={item?.description ?? ""} />
      </Field>
      <DateRange start={date ? date + "T09:00" : eventTimeField(item?.starts_at)} end={eventTimeField(item?.ends_at)} />
    </>
  );
}

type CalendarSchedule = {
  events: (CalendarRow & { description: string | null })[];
  reservations: (CalendarRow & { purpose: string })[];
  announcements: (CalendarRow & { content: string })[];
};

const calendarWeekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const months = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, i, 1)),
  ),
);

function calendarMonth(year: string, month: number) {
  const yearNumber = Number(year);
  const firstDay = new Date(Date.UTC(yearNumber, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(yearNumber, month, 0)).getUTCDate();
  const leadingDays = (firstDay.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((leadingDays + daysInMonth) / 7) * 7 }, (_, index) => {
    const day = index - leadingDays + 1;
    return day > 0 && day <= daysInMonth ? day : null;
  });
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;
  return { cells, daysInMonth, monthPrefix };
}

function calendarItems(data: CalendarSchedule, year: string, month: number) {
  const items: CalendarItem[] = [
    ...data.events.map((row) => ({ ...row, kind: "event" as const })),
    ...data.reservations.map((row) => ({
      ...row,
      kind: "reservation" as const,
      description: row.purpose,
    })),
    ...data.announcements.map((row) => ({
      ...row,
      kind: "announcement" as const,
      description: row.content,
    })),
  ].sort((a, b) =>
    (a.starts_at || a.event_date || "").localeCompare(
      b.starts_at || b.event_date || "",
    ),
  );
  const { daysInMonth, monthPrefix } = calendarMonth(year, month);
  // Place each item on every calendar day it covers, using Manila time.
  const byDay = new Map<number, CalendarItem[]>();
  for (const item of items) {
    const start = item.starts_at ? localDate(new Date(item.starts_at)) : item.event_date;
    if (!start) continue;
    const end = item.ends_at ? localDate(new Date(new Date(item.ends_at).getTime() - 1)) : start;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${monthPrefix}-${String(day).padStart(2, "0")}`;
      if (date < start || date > end) continue;
      const entries = byDay.get(day) ?? [];
      entries.push(item);
      byDay.set(day, entries);
    }
  }
  return { byDay, items };
}

function CalendarToolbar({ month, year, onChange, action }: {
  month: number;
  year: string;
  onChange: (month: number, year: string) => void;
  action?: ReactNode;
}) {
  const t = usePortalText();
  const locale = usePortalLocale();
  function shiftMonth(delta: number) {
    const next = new Date(Date.UTC(Number(year), month - 1 + delta, 1));
    onChange(next.getUTCMonth() + 1, String(next.getUTCFullYear()));
  }
  return (
    <div className="calendar-toolbar">
      <div className="date-controls">
        <button className="icon-btn" type="button" onClick={() => shiftMonth(-1)} disabled={year === "2000" && month === 1} aria-label={t("Previous month")}>←</button>
        <strong>{new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, month - 1, 1)))} {year}</strong>
        <button className="icon-btn" type="button" onClick={() => shiftMonth(1)} disabled={year === "2099" && month === 12} aria-label={t("Next month")}>→</button>
      </div>
      <div className="calendar-toolbar-actions">
        <button className="btn btn-outline btn-sm" type="button" onClick={() => {
          const today = localDate();
          onChange(Number(today.slice(5, 7)), today.slice(0, 4));
        }}>{t("Today")}</button>
        {action}
      </div>
    </div>
  );
}

function BookingCalendar({ selected, onSelect, revision }: {
  selected: string;
  onSelect?: (date: string) => void;
  revision: number;
}) {
  const t = usePortalText();
  const today = localDate();
  const [monthKey, setMonthKey] = useState(today.slice(0, 7));
  const [inspected, setInspected] = useState(today);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{ key: string; data: CalendarSchedule } | { key: string; error: string }>();
  const [year, monthNumber] = monthKey.split("-");
  const month = Number(monthNumber);
  const key = monthKey + ":" + revision + ":" + attempt;

  useEffect(() => {
    const controller = new AbortController();
    api<CalendarSchedule>(`booking-calendar?year=${year}&month=${month}`, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResponse({ key, data });
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setResponse({
          key,
          error: reason instanceof Error ? reason.message : "The booking calendar could not be loaded.",
        });
      });
    return () => controller.abort();
  }, [key, month, year]);

  const current = response?.key === key ? response : undefined;
  const schedule = current && "data" in current ? calendarItems(current.data, year, month).byDay : undefined;
  const date = inspected.startsWith(monthKey + "-") ? inspected : monthKey + "-01";
  const entries = schedule?.get(Number(date.slice(-2))) ?? [];
  const { cells } = calendarMonth(year, month);

  return (
    <Card title="Booking calendar">
      <CalendarToolbar month={month} year={year} onChange={(nextMonth, nextYear) => {
        setMonthKey(nextYear + "-" + String(nextMonth).padStart(2, "0"));
      }} />
      {onSelect && <p className="muted small">{t("Select a day to check its schedule and fill the request dates.")}</p>}
      <div className="booking-calendar-layout">
        <div className="stack-sm">
          <div className="calendar-grid">
            {calendarWeekdays.map((day) => <div className="cal-head" key={day}>{day}</div>)}
            {cells.map((day, index) => {
              if (!day) return <div key={index} aria-hidden="true" />;
              const dayDate = monthKey + "-" + String(day).padStart(2, "0");
              const items = schedule?.get(day) ?? [];
              const booked = items.some((item) => item.kind === "reservation");
              const hasEvents = items.some((item) => item.kind !== "reservation");
              const indicators = [booked && t("Approved bookings"), hasEvents && t("Church events or announcements")].filter(Boolean);
              return (
                <button type="button" key={index} className="cal-day booking-day"
                  aria-label={[dateLabel(dayDate), ...indicators].join(", ")}
                  aria-pressed={date === dayDate}
                  aria-current={today === dayDate ? "date" : undefined}
                  data-picked={selected === dayDate || undefined}
                  onClick={() => {
                    setInspected(dayDate);
                    onSelect?.(dayDate);
                  }}>
                  <span>{day}</span>
                  <span className="booking-day-dots" aria-hidden="true">
                    {booked && <i className="legend-dot reservation" />}
                    {hasEvents && <i className="legend-dot event" />}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="calendar-legend booking-legend">
            <span><i className="legend-dot reservation" /> {t("Approved bookings")}</span>
            <span><i className="legend-dot event" /> {t("Events and announcements")}</span>
          </div>
        </div>
        <div className="booking-day-details stack-sm" aria-live="polite">
          <h3>{dateLabel(date)}</h3>
          {current && "error" in current ? (
            <>
              <p className="form-error" role="alert">{current.error}</p>
              <div><button className="btn btn-outline" type="button" onClick={() => setAttempt(attempt + 1)}>{t("Try again")}</button></div>
            </>
          ) : !schedule ? (
            <p className="muted" role="status">{t("Loading availability…")}</p>
          ) : entries.length ? (
            <ul className="booking-day-entries stack-sm">
              {entries.map((item) => (
                <li key={item.kind + ":" + item.id}>
                  <strong>{item.title}</strong>
                  <small className="muted">{t(calendarKinds[item.kind])}</small>
                  {item.starts_at && (
                    <small>
                      {dateLabel(item.starts_at)}{item.ends_at && " to " + dateLabel(item.ends_at)} (Manila time)
                    </small>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("No approved bookings or church activities are listed for this date.")}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

// Show church events, approved bookings, announcements, and birthdays for the selected month.
export function Calendar({
  data,
  refresh,
  status,
  month,
  setMonth,
  year,
  setYear,
  focusAnnouncements,
}: Update & {
  data: CalendarSchedule & {
    announcementFeed: { rows: Announcement[]; review: boolean };
    birthdays: {
      first_name: string;
      last_name: string;
      birth_month: number;
      birth_day: number;
    }[];
  };
  month: number;
  setMonth: (value: number) => void;
  year: string;
  setYear: (value: string) => void;
  focusAnnouncements: boolean;
}) {
  const t = usePortalText();
  const dialog = useRef<HTMLDialogElement>(null);
  const eventDialog = useRef<HTMLDialogElement>(null);
  const eventTitleInput = useRef<HTMLInputElement>(null);
  const announcementSection = useRef<HTMLElement>(null);
  const dialogTitle = useId();
  const eventDialogTitle = useId();
  const [details, setDetails] = useState<{ title: string; items: CalendarItem[] } | null>(null);
  const [eventDate, setEventDate] = useState<string | null>(null);
  const [eventSaved, setEventSaved] = useState(false);
  const canManageEvents = status.permissions.includes("events.manage");

  useEffect(() => {
    if (details && !dialog.current?.open) dialog.current?.showModal();
  }, [details]);

  useEffect(() => {
    if (eventDate && eventDialog.current && !eventDialog.current.open) {
      eventDialog.current.showModal();
      eventTitleInput.current?.focus();
    }
  }, [eventDate]);

  useEffect(() => {
    if (focusAnnouncements) {
      announcementSection.current?.scrollIntoView({ block: "start" });
      announcementSection.current?.focus({ preventScroll: true });
    }
  }, [focusAnnouncements]);

  const { byDay, items } = calendarItems(data, year, month);
  const { cells, daysInMonth, monthPrefix } = calendarMonth(year, month);
  const birthdaysByDay = new Map<number, string[]>();
  for (const birthday of data.birthdays) {
    const { birth_month, birth_day } = birthday;
    if (birth_month !== month || birth_day < 1 || birth_day > daysInMonth) continue;
    const names = birthdaysByDay.get(birth_day) ?? [];
    names.push(person(birthday));
    birthdaysByDay.set(birth_day, names);
  }
  const today = localDate();
  function addEvent(date: string) {
    setEventSaved(false);
    setEventDate(date);
  }
  function refreshFromDetails() {
    dialog.current?.close();
    refresh();
  }
  return (
    <div className="stack church-calendar">
      <div className="calendar-layout">
        <Card title="Church calendar">
          <CalendarToolbar
            month={month}
            year={year}
            onChange={(nextMonth, nextYear) => {
              setMonth(nextMonth);
              setYear(nextYear);
            }}
            action={canManageEvents && (
              <button className="btn btn-dark btn-sm" type="button" aria-haspopup="dialog"
                onClick={() => addEvent(today.startsWith(monthPrefix) ? today : monthPrefix + "-01")}>
                <span aria-hidden="true">+</span> {t("Add event")}
              </button>
            )}
          />
          {eventSaved && <p className="form-message" role="status">{t("Event saved.")}</p>}
          <div className="calendar-grid">
            {calendarWeekdays.map((day) => <div className="cal-head" key={day}>{day}</div>)}
            {cells.map((day, index) => {
              const date = day ? `${monthPrefix}-${String(day).padStart(2, "0")}` : null;
              const dayItems = day ? byDay.get(day) ?? [] : [];
              const birthdayNames = day ? birthdaysByDay.get(day) ?? [] : [];
              return (
                <div className={`cal-day${date === today ? " today" : ""}${!date ? " muted" : canManageEvents ? " cal-day-selectable" : ""}`} key={`${year}-${month}-${index}`}>
                  {date && (
                    <>
                      <div className="cal-day-heading">
                        {canManageEvents ? (
                          <button type="button" className="cal-num cal-create-day" aria-haspopup="dialog"
                            aria-current={date === today ? "date" : undefined}
                            aria-label={`${t("Add event on")} ${dateLabel(date)}`}
                            onClick={() => addEvent(date)}>
                            {day}<span aria-hidden="true">+</span>
                          </button>
                        ) : <span className="cal-num">{day}</span>}
                        {birthdayNames.length > 0 && (
                          <details className="cal-birthdays">
                            <summary title={birthdayNames.join(", ")} aria-label={`Birthdays on ${months[month - 1]} ${day}: ${birthdayNames.length}`}>
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M12 8V6m0-2 1-2M4 20v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7M2 20h20M4 15c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2" />
                              </svg>
                            </summary>
                            <ul tabIndex={0} aria-label={`Birthdays on ${months[month - 1]} ${day}`}>
                              {birthdayNames.map((name, index) => (
                                <li key={`${name}-${index}`}>{name}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                      {dayItems.slice(0, 3).map((item) => (
                        <button
                          type="button"
                          className={`cal-event ${item.kind}`}
                          key={`${item.kind}-${item.id}`}
                          title={item.title}
                          aria-label={`${t(calendarKinds[item.kind])}: ${item.title}`}
                          aria-haspopup="dialog"
                          onClick={() => setDetails({ title: item.title, items: [item] })}
                        >
                          {item.title}
                        </button>
                      ))}
                      {dayItems.length > 3 && (
                        <button
                          type="button"
                          className="cal-more"
                          aria-haspopup="dialog"
                          onClick={() => setDetails({
                            title: `${months[month - 1]} ${day}, ${year}`,
                            items: dayItems.slice(3),
                          })}
                        >
                          +{dayItems.length - 3} more
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="calendar-legend">
            <span><i className="legend-dot event" /> {t("Church events")}</span>
            <span><i className="legend-dot reservation" /> {t("Reservations")}</span>
            <span><i className="legend-dot announcement" /> {t("Announcements")}</span>
            <span><i className="legend-dot birthday" /> {t("Birthdays")}</span>
          </div>
          {!items.length && !birthdaysByDay.size && <p className="empty">{t("No scheduled activities for this month yet.")}</p>}
        </Card>
        <section ref={announcementSection} className="calendar-announcements" tabIndex={-1} aria-label={t("Announcements")}>
          <Announcements data={data.announcementFeed} refresh={refresh} status={status} />
        </section>
      </div>
      {canManageEvents && (
        <dialog className="modal portal-details calendar-event-dialog" ref={eventDialog}
          aria-labelledby={eventDialogTitle} onClose={() => setEventDate(null)}>
          <div className="modal-header">
            <h2 id={eventDialogTitle} className="modal-title">{t("Create church event")}</h2>
            <button type="button" className="modal-close" aria-label={t("Close")} onClick={() => eventDialog.current?.close()}>×</button>
          </div>
          <div className="modal-body">
            {eventDate && (
              <Action key={eventDate} path="create-event" label="Save event" reset={false} onDone={(form) => {
                const start = String(new FormData(form).get("starts_at"));
                const startYear = start.slice(0, 4);
                if (startYear >= "2000" && startYear <= "2099") {
                  setMonth(Number(start.slice(5, 7)));
                  setYear(startYear);
                }
                eventDialog.current?.close();
                setEventSaved(true);
                refresh();
              }}>
                <EventFields date={eventDate} titleRef={eventTitleInput} />
              </Action>
            )}
          </div>
        </dialog>
      )}
      <dialog
        className="modal portal-details"
        ref={dialog}
        aria-labelledby={dialogTitle}
        onClose={() => setDetails(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="modal-header">
          <h2 id={dialogTitle} className="modal-title">{details?.title ?? t("Calendar details")}</h2>
          <button type="button" className="modal-close" aria-label={t("Close details")} onClick={() => dialog.current?.close()}>×</button>
        </div>
        <div className="modal-body stack">
          {details?.items.map((item) => (
            <article className="calendar-detail-item stack-sm" key={`${item.kind}-${item.id}`}>
              {details.items.length > 1 || details.title !== item.title ? <h3>{item.title}</h3> : null}
              <p className="muted">{t(calendarKinds[item.kind])}</p>
              {item.starts_at && <p><strong>Starts</strong> <time dateTime={item.starts_at}>{dateLabel(item.starts_at)}</time> (Manila time)</p>}
              {item.ends_at && <p><strong>Ends</strong> <time dateTime={item.ends_at}>{dateLabel(item.ends_at)}</time> (Manila time)</p>}
              {item.event_date && <p><strong>Date</strong> <time dateTime={item.event_date}>{dateLabel(item.event_date)}</time></p>}
              {item.description?.trim() && <p className="preserve-lines">{item.description}</p>}
              {item.kind === "event" && canManageEvents && (
                <CalendarRecordMaintenance kind="event" id={item.id} onDone={refreshFromDetails}>
                  <EventFields item={item} />
                </CalendarRecordMaintenance>
              )}
              {item.kind === "announcement" && canPublishAnnouncements(status) && (
                <CalendarRecordMaintenance kind="announcement" id={item.id} onDone={refreshFromDetails}>
                  <AnnouncementFields row={{ ...item, content: item.description }} />
                </CalendarRecordMaintenance>
              )}
            </article>
          ))}
        </div>
      </dialog>
    </div>
  );
}

type DirectoryMember = Person & {
  birthday: string | null;
  families: string[];
  departments: { name: string; role: string }[];
  ministries: { name: string; role: string }[];
  prayerDays: number[];
  positions: string[];
};

type DirectoryData = {
  people: DirectoryMember[];
  departments: { id: string; name: string }[];
  ministries: { id: string; name: string }[];
  hasNext: boolean;
};

export type DirectoryFilters = {
  search: string;
  department: string;
  ministry: string;
  weekday: string;
};

const birthdayFormat = new Intl.DateTimeFormat("en-PH", {
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

// Let members search the directory and open a profile to see church groups and prayer days.
export function Directory({
  data,
  refresh,
  status,
  page,
  setPage,
  filters,
  setFilters,
  loading,
}: Update & {
  data: DirectoryData;
  page: number;
  setPage: (value: number) => void;
  filters: DirectoryFilters;
  setFilters: (value: DirectoryFilters) => void;
  loading: boolean;
}) {
  const t = usePortalText();
  const [selected, setSelected] = useState<DirectoryMember | null>(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useId();
  const canEdit = status.permissions.includes("members.manage");
  if (editing && !canEdit) setEditing(false);
  const isEditing = canEdit && editing && selected !== null;

  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
  }, [selected]);

  function changeFilter(key: keyof DirectoryFilters, value: string) {
    setFilters({ ...filters, [key]: value });
  }

  const groupLabels = (groups: DirectoryMember["ministries"]) =>
    groups.map(({ name, role }) =>
      role === "member" ? name : name + " (" + role.replaceAll("_", " ") + ")",
    ).join(", ");

  const profile = selected ? [
    ["Birthday", selected.birthday ? birthdayFormat.format(new Date("2000-" + selected.birthday + "T00:00:00Z")) : ""],
    ["Family", selected.families.join(", ")],
    ["Department", groupLabels(selected.departments)],
    ["Ministries", groupLabels(selected.ministries)],
    ["Prayer chain", selected.prayerDays.map((day) => days[day]).join(", ")],
    ["Church positions", selected.positions.join(", ")],
  ] : [];

  return (
    <Card title="Member directory and prayer chain">
      <div className="directory-filters">
        <Field
          label="Search by name"
          type="search"
          value={filters.search}
          maxLength={100}
          onChange={(event) => changeFilter("search", event.target.value)}
          placeholder="Search members"
        />
        <Select
          label="Department"
          name="department"
          placeholder="All departments"
          required={false}
          defaultValue={filters.department}
          options={data.departments.map(({ id, name }) => [id, name])}
          onChange={(value) => changeFilter("department", value)}
        />
        <Select
          label="Ministry"
          name="ministry"
          placeholder="All ministries"
          required={false}
          defaultValue={filters.ministry}
          options={data.ministries.map(({ id, name }) => [id, name])}
          onChange={(value) => changeFilter("ministry", value)}
        />
        <Select
          label="Prayer day"
          name="weekday"
          placeholder="All members"
          required={false}
          defaultValue={filters.weekday}
          options={[["assigned", t("Any assigned day")], ...days.map((day, index): [string, string] => [String(index), day])]}
          onChange={(value) => changeFilter("weekday", value)}
        />
      </div>
      {loading ? (
        <p className="muted" role="status">{t("Finding members…")}</p>
      ) : (
        <>
          <p className="muted small" role="status">{data.people.length} {t("members shown")}</p>
          {data.people.length ? (
            <ScrollRegion key={page} label="Member search results" className="member-grid">
              {data.people.map((row) => (
                <button
                  className="member-card"
                  key={row.id}
                  type="button"
                  aria-label={`${t("View")} ${person(row)}`}
                  aria-haspopup="dialog"
                  onClick={() => {
                    setNotice("");
                    setSelected(row);
                  }}
                >
                  <span className="avatar member-avatar" aria-hidden="true">{row.first_name[0]}{row.last_name[0]}</span>
                  <span className="member-card-body">
                    <strong>{person(row)}</strong>
                    <span>{row.families[0] || row.departments[0]?.name || t("Connected member")}</span>
                    <span className="member-tags">
                      {row.prayerDays.map((day) => <em key={day}>{days[day]} prayer</em>)}
                      {row.ministries.slice(0, 2).map(({ name }) => <em key={name}>{name}</em>)}
                    </span>
                  </span>
                  <span className="icon-btn member-more" aria-hidden="true">→</span>
                </button>
              ))}
            </ScrollRegion>
          ) : (
            <p className="empty">{t("No members match these filters.")}</p>
          )}
        </>
      )}
      <div className="between">
        <button className="btn btn-outline" type="button" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span className="muted">{t("Page")} {page}</span>
        <button className="btn btn-outline" type="button" disabled={loading || !data.hasNext} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
      {notice && <p className="form-message" role="status">{notice}</p>}
      <dialog
        ref={dialog}
        className={isEditing ? "modal portal-details member-details-editing" : "modal portal-details"}
        aria-labelledby={dialogTitle}
        onClose={(event) => {
          if (event.target !== event.currentTarget) return;
          setSelected(null);
          setEditing(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="modal-header">
          <h2 className="modal-title" id={dialogTitle}>
            {selected ? (isEditing ? "Edit " : "") + person(selected) : t("Member profile")}
          </h2>
          <div className="member-profile-actions">
            {canEdit && selected && (
              <button className="btn btn-outline" type="button" onClick={() => setEditing(!editing)}>
                {t(isEditing ? "Cancel" : "Edit member")}
              </button>
            )}
            <button className="modal-close" type="button" aria-label={t("Close profile")} onClick={() => dialog.current?.close()}>×</button>
          </div>
        </div>
        <div className="modal-body stack">
          {isEditing ? (
            <DirectoryMemberEditor
              key={selected.id}
              id={selected.id}
              onSaved={(stillEditing) => {
                refresh();
                setNotice("Member changes saved.");
                if (stillEditing) dialog.current?.close();
              }}
            />
          ) : (
            <dl className="member-profile">
              {profile.map(([label, value]) => (
                <div key={label}>
                  <dt>{t(label)}</dt>
                  <dd>{value || "—"}</dd>
                </div>
              ))}
            </dl>
          )}
          {!isEditing && selected && (
            <MemberFinanceActions key={selected.id} member={selected} status={status} refresh={refresh} />
          )}
        </div>
      </dialog>
    </Card>
  );
}

export type NotificationInbox = {
  unreadCount: number;
  rows: {
    id: string;
    title: string;
    message: string;
    read_at: string | null;
    created_at: string;
  }[];
};

// Show messages for the signed-in member and let them mark messages as read.
export function Notifications({
  data,
  refresh,
}: {
  data: NotificationInbox;
  refresh: () => void;
}) {
  const t = usePortalText();
  return (
    <Card title="Activity inbox">
      {data.rows.length ? (
        data.rows.map((notification) => (
          <article className="record stack-sm" key={notification.id}>
            <div className="between">
              <strong>{notification.title}</strong>
              {!notification.read_at && <Badge value="New" />}
            </div>
            <p>{notification.message}</p>
            <small className="muted">
              {dateLabel(notification.created_at)}
            </small>
            {!notification.read_at && (
              <Action
                path="read-notification"
                label="Mark as read"
                style="outline"
                onDone={refresh}
              >
                <RecordId id={notification.id} />
              </Action>
            )}
          </article>
        ))
      ) : (
        <p className="muted">{t("No notifications yet.")}</p>
      )}
    </Card>
  );
}

type MemberOption = Person & { member_number: string };
type MemberRecord = MemberOption & {
  birth_date: string | null;
  email: string | null;
  contact: string | null;
  membership_type: string;
  status: string;
};

function MemberFields({ member }: { member?: MemberRecord }) {
  return (
    <>
      {member && <RecordId id={member.id} />}
      <div className="form-grid">
        <Field label="Member number" name="member_number" defaultValue={member?.member_number} required />
        <Field label="First name" name="first_name" defaultValue={member?.first_name} required />
        <Field label="Last name" name="last_name" defaultValue={member?.last_name} required />
        <Field label="Birth date" name="birth_date" type="date" defaultValue={member?.birth_date ?? ""} />
        <Field label="Contact" name="contact" type="tel" defaultValue={member?.contact ?? ""} />
        <Field label="Email" name="email" type="email" defaultValue={member?.email ?? ""} />
        <Select
          label="Membership type"
          name="membership_type"
          defaultValue={member?.membership_type}
          options={[
            ["regular_attendee", "Regular attendee"],
            ["in_covenant", "In covenant"],
          ]}
        />
        <Select
          label="Status"
          name="status"
          defaultValue={member?.status}
          options={[
            ["active", "Active"],
            ["inactive", "Inactive"],
            ["transferred", "Transferred"],
            ["deceased", "Deceased"],
          ]}
        />
      </div>
    </>
  );
}

function DirectoryMemberEditor({
  id,
  onSaved,
}: {
  id: string;
  onSaved: (stillEditing: boolean) => void;
}) {
  const t = usePortalText();
  const [member, setMember] = useState<MemberRecord>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const editor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<MemberRecord>("member-record?" + new URLSearchParams({ id }), undefined, controller.signal)
      .then(setMember)
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "The member record could not be loaded.");
        }
      });
    return () => controller.abort();
  }, [id, attempt]);

  if (error) {
    return (
      <div className="stack">
        <p role="alert" className="form-error">{error}</p>
        <div>
          <button className="btn btn-outline" type="button" onClick={() => {
            setError("");
            setAttempt(attempt + 1);
          }}>{t("Try again")}</button>
        </div>
      </div>
    );
  }
  if (!member) return <p role="status" className="muted">{t("Loading member record…")}</p>;

  return (
    <div ref={editor}>
      <Action
        path="save-member"
        label="Save changes"
        reset={false}
        onDone={() => onSaved(Boolean(editor.current?.isConnected))}
      >
        <MemberFields member={member} />
      </Action>
    </div>
  );
}

type Group = { id: string; name: string };
const groupTables = {
  family: "families",
  department: "departments",
  ministry: "ministries",
} as const;

// Give authorized staff tools to manage member records, group assignments, and account approval.
export function Members({
  data,
  refresh,
  status,
}: Update & {
  data: {
    people: (MemberRecord | MemberOption)[];
    families: Group[];
    departments: Group[];
    ministries: Group[];
    positions: Group[];
  };
}) {
  const [editing, setEditing] = useState("");
  const [kind, setKind] = useState("family");
  const memberOptions: [string, string][] = data.people.map((row) => [row.id, memberLabel(row)]);
  const record = data.people.find((row) => row.id === editing);
  const selected = record && "status" in record ? record : undefined;
  const groups =
    kind in groupTables
      ? data[groupTables[kind as keyof typeof groupTables]]
      : [];
  return (
    <div className="stack">
      {status.permissions.includes("members.manage") && (
        <Card title="Church members">
          <MemberPicker
            label="Member record"
            name="member_record"
            required={false}
            emptyLabel="Add a member"
            options={memberOptions}
            onChange={setEditing}
          />
          <Action
            key={editing}
            path="save-member"
            label={selected ? "Save member changes" : "Create member"}
            reset={!selected}
            onDone={refresh}
          >
            <MemberFields member={selected} />
          </Action>
        </Card>
      )}
      {status.permissions.includes("members.invite") && (
        <Card title="Approve a registered account">
          <p className="card-desc">Confirm the registrant’s identity before linking. You can use the email on the selected member record or enter the account’s user ID.</p>
          <Action path="link-account" label="Approve and link account" onDone={refresh}>
            <div className="form-grid">
              <MemberPicker
                label="Member"
                name="member"
                options={memberOptions}
              />
              <Field
                label="Registered email or account user ID"
                name="account"
                required
                maxLength={254}
              />
            </div>
          </Action>
        </Card>
      )}
      {status.permissions.includes("organization.manage") && (
        <Card title="Church positions">
          <Action path="assign-position" label="Save position" onDone={refresh}>
            <div className="form-grid">
              <MemberPicker
                label="Member"
                name="member"
                options={memberOptions}
              />
              <Select
                label="Position"
                name="position"
                placeholder="Choose a position"
                options={data.positions
                  .filter(
                    (row) =>
                      row.name.toLowerCase() !== "pastor" ||
                      status.permissions.includes("security.roles"),
                  )
                  .map((row) => [row.id, row.name])}
              />
              <Select
                label="Change"
                name="operation"
                options={[
                  ["assign", "Assign position"],
                  ["remove", "Remove position"],
                ]}
              />
            </div>
          </Action>
        </Card>
      )}
      {status.permissions.includes("organization.manage") && (
        <Card title="Create a group">
          <Action path="create-group" label="Create group" onDone={refresh}>
            <div className="form-grid">
              <Select
                label="Group type"
                name="group"
                options={[
                  ["families", "Family"],
                  ["departments", "Department"],
                  ["ministries", "Ministry"],
                ]}
              />
              <Field label="Group name" name="name" required />
            </div>
          </Action>
        </Card>
      )}
      {(status.permissions.includes("organization.manage") ||
        status.permissions.includes("prayer.manage")) && (
        <Card title="Assign a member">
          <Action
            path="assign-group"
            label="Save assignment"
            reset={false}
            onDone={refresh}
          >
            <div className="form-grid">
              <Select
                label="Assignment type"
                name="kind"
                defaultValue={kind}
                onChange={setKind}
                options={[
                  ["family", "Family"],
                  ["department", "Department"],
                  ["ministry", "Ministry"],
                  ["prayer", "Prayer chain"],
                ]}
              />
              <MemberPicker
                label="Member"
                name="member"
                options={memberOptions}
              />
              {kind === "prayer" ? (
                <Select
                  label="Prayer day"
                  name="weekday"
                  options={days.map((day, i) => [String(i), day])}
                />
              ) : (
                <Select
                  key={kind}
                  label="Group"
                  name="group"
                  placeholder="Choose a group"
                  options={groups.map((group) => [group.id, group.name])}
                />
              )}
              {(kind === "department" || kind === "ministry") && (
                <Select
                  label="Group role"
                  name="role"
                  options={[
                    ["member", "Member"],
                    ["assistant_leader", "Assistant leader"],
                    ["leader", "Leader"],
                  ]}
                />
              )}
            </div>
          </Action>
        </Card>
      )}
    </div>
  );
}

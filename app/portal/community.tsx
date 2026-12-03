"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { canPublishAnnouncements } from "@/lib/announcements";
import {
  Action,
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

function CollapsibleForm({
  openLabel,
  closeLabel,
  children,
}: {
  openLabel: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <>
      <div>
        <button
          type="button"
          className="btn btn-dark"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <span aria-hidden="true">{open ? "−" : "+"}</span>
          {open ? closeLabel : openLabel}
        </button>
      </div>
      <div id={panelId} hidden={!open}>
        {children}
      </div>
    </>
  );
}

function Announcements({
  data,
  refresh,
  status,
}: Update & { data: { rows: Announcement[]; review: boolean } }) {
  const publish = canPublishAnnouncements(status);
  return (
    <div className="stack">
      <Card
        title={
          data.review
            ? "Announcements and review queue"
            : "Church announcements"
        }
      >
        {status.permissions.includes("announcement.submit") && (
          <CollapsibleForm openLabel="Add announcement" closeLabel="Hide announcement form">
            <Action
              path="submit-announcement"
              label={publish ? "Publish announcement" : "Submit for review"}
              onDone={refresh}
            >
              <div className="form-grid">
                <Field label="Title" name="title" required maxLength={200} />
                <Field label="Event date" type="date" name="event_date" />
              </div>
              <Field label="Announcement">
                <textarea name="content" required maxLength={4000} />
              </Field>
            </Action>
          </CollapsibleForm>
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
          <p className="muted">No announcements yet.</p>
        )}
      </Card>
    </div>
  );
}

export function Reservations({
  data,
  refresh,
}: Update & { data: { rows: Booking[]; review: boolean; request: boolean } }) {
  return (
    <div className="stack">
      {data.request && (
        <Card title="Request the church building">
          <Action
            path="request-reservation"
            label="Send request"
            onDone={refresh}
          >
            <Field label="Activity name" name="title" required maxLength={200} />
            <Field label="Purpose">
              <textarea name="purpose" required maxLength={1000} />
            </Field>
            <DateRange requiredEnd />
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
                    onDone={refresh}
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
          <p className="muted">No building reservations yet.</p>
        )}
      </Card>
    </div>
  );
}

function DateRange({ requiredEnd = false }: { requiredEnd?: boolean }) {
  return (
    <div className="form-grid">
      <Field
        label="Starts (Manila time)"
        name="starts_at"
        type="datetime-local"
        required
      />
      <Field
        label="Ends (Manila time)"
        name="ends_at"
        type="datetime-local"
        required={requiredEnd}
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
  data: {
    events: (CalendarRow & { description: string | null })[];
    reservations: (CalendarRow & { purpose: string })[];
    announcements: (CalendarRow & { content: string })[];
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
  const dialog = useRef<HTMLDialogElement>(null);
  const announcementSection = useRef<HTMLElement>(null);
  const dialogTitle = useId();
  const [details, setDetails] = useState<{ title: string; items: CalendarItem[] } | null>(null);

  useEffect(() => {
    if (details && !dialog.current?.open) dialog.current?.showModal();
  }, [details]);

  useEffect(() => {
    if (focusAnnouncements) {
      announcementSection.current?.scrollIntoView({ block: "start" });
      announcementSection.current?.focus({ preventScroll: true });
    }
  }, [focusAnnouncements]);

  const months = Array.from({ length: 12 }, (_, i) =>
    new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, i, 1)),
    ),
  );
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
  const yearNumber = Number(year);
  const firstDay = new Date(Date.UTC(yearNumber, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(yearNumber, month, 0)).getUTCDate();
  const leadingDays = (firstDay.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((leadingDays + daysInMonth) / 7) * 7 }, (_, index) => {
    const day = index - leadingDays + 1;
    return day > 0 && day <= daysInMonth ? day : null;
  });
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;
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
  const birthdaysByDay = new Map<number, string[]>();
  for (const birthday of data.birthdays) {
    const { birth_month, birth_day } = birthday;
    if (birth_month !== month || birth_day < 1 || birth_day > daysInMonth) continue;
    const names = birthdaysByDay.get(birth_day) ?? [];
    names.push(person(birthday));
    birthdaysByDay.set(birth_day, names);
  }
  const today = localDate();
  const isToday = (day: number) => today === `${monthPrefix}-${String(day).padStart(2, "0")}`;
  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(yearNumber, month - 1 + delta, 1));
    setMonth(next.getUTCMonth() + 1);
    setYear(String(next.getUTCFullYear()));
  };
  return (
    <div className="stack church-calendar">
      {status.permissions.includes("events.manage") && (
        <div className="calendar-event-editor stack">
          <CollapsibleForm openLabel="Add event" closeLabel="Hide event form">
            <Card title="Create church event">
              <Action path="create-event" label="Save event" onDone={refresh}>
                <Field label="Title" name="title" required maxLength={200} />
                <Field label="Description" name="description" maxLength={3000} />
                <DateRange />
              </Action>
            </Card>
          </CollapsibleForm>
        </div>
      )}
      <div className="calendar-layout">
        <Card title="Church calendar">
          <div className="calendar-toolbar">
            <div className="date-controls">
              <button className="icon-btn" type="button" onClick={() => shiftMonth(-1)} aria-label="Previous month">←</button>
              <strong>{months[month - 1]} {year}</strong>
              <button className="icon-btn" type="button" onClick={() => shiftMonth(1)} aria-label="Next month">→</button>
            </div>
            <button className="btn btn-outline btn-sm" type="button" onClick={() => { const now = localDate(); setMonth(Number(now.slice(5, 7))); setYear(now.slice(0, 4)); }}>Today</button>
          </div>
          <div className="calendar-grid">
            {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => <div className="cal-head" key={day}>{day.slice(0, 3)}</div>)}
            {cells.map((day, index) => {
              const dayItems = day ? byDay.get(day) ?? [] : [];
              const birthdayNames = day ? birthdaysByDay.get(day) ?? [] : [];
              return (
                <div className={`cal-day${day && isToday(day) ? " today" : ""}${!day ? " muted" : ""}`} key={`${year}-${month}-${index}`}>
                  {day && (
                    <>
                      <div className="cal-day-heading">
                        <span className="cal-num">{day}</span>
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
                          aria-label={`${calendarKinds[item.kind]}: ${item.title}`}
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
            <span><i className="legend-dot event" /> Church events</span>
            <span><i className="legend-dot reservation" /> Reservations</span>
            <span><i className="legend-dot announcement" /> Announcements</span>
            <span><i className="legend-dot birthday" /> Birthdays</span>
          </div>
          {!items.length && !birthdaysByDay.size && <p className="empty">No scheduled activities for this month yet.</p>}
        </Card>
        <section ref={announcementSection} className="calendar-announcements" tabIndex={-1} aria-label="Announcements">
          <Announcements data={data.announcementFeed} refresh={refresh} status={status} />
        </section>
      </div>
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
          <h2 id={dialogTitle} className="modal-title">{details?.title ?? "Calendar details"}</h2>
          <button type="button" className="modal-close" aria-label="Close details" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <div className="modal-body stack">
          {details?.items.map((item) => (
            <article className="calendar-detail-item stack-sm" key={`${item.kind}-${item.id}`}>
              {details.items.length > 1 || details.title !== item.title ? <h3>{item.title}</h3> : null}
              <p className="muted">{calendarKinds[item.kind]}</p>
              {item.starts_at && <p><strong>Starts</strong> <time dateTime={item.starts_at}>{dateLabel(item.starts_at)}</time> (Manila time)</p>}
              {item.ends_at && <p><strong>Ends</strong> <time dateTime={item.ends_at}>{dateLabel(item.ends_at)}</time> (Manila time)</p>}
              {item.event_date && <p><strong>Date</strong> <time dateTime={item.event_date}>{dateLabel(item.event_date)}</time></p>}
              {item.description?.trim() && <p className="preserve-lines">{item.description}</p>}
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

export function Directory({
  data,
  page,
  setPage,
  filters,
  setFilters,
  loading,
}: {
  data: DirectoryData;
  page: number;
  setPage: (value: number) => void;
  filters: DirectoryFilters;
  setFilters: (value: DirectoryFilters) => void;
  loading: boolean;
}) {
  const [selected, setSelected] = useState<DirectoryMember | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useId();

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
          options={[["assigned", "Any assigned day"], ...days.map((day, index): [string, string] => [String(index), day])]}
          onChange={(value) => changeFilter("weekday", value)}
        />
      </div>
      {loading ? (
        <p className="muted" role="status">Finding members…</p>
      ) : (
        <>
          <p className="muted small" role="status">{data.people.length} members shown</p>
          {data.people.length ? (
            <ScrollRegion key={page} label="Member search results" className="member-grid">
              {data.people.map((row) => (
                <button
                  className="member-card"
                  key={row.id}
                  type="button"
                  aria-label={`View ${person(row)}`}
                  aria-haspopup="dialog"
                  onClick={() => setSelected(row)}
                >
                  <span className="avatar member-avatar" aria-hidden="true">{row.first_name[0]}{row.last_name[0]}</span>
                  <span className="member-card-body">
                    <strong>{person(row)}</strong>
                    <span>{row.families[0] || row.departments[0]?.name || "Connected member"}</span>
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
            <p className="empty">No members match these filters.</p>
          )}
        </>
      )}
      <div className="between">
        <button className="btn btn-outline" type="button" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span className="muted">Page {page}</span>
        <button className="btn btn-outline" type="button" disabled={loading || !data.hasNext} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
      <dialog
        ref={dialog}
        className="modal portal-details"
        aria-labelledby={dialogTitle}
        onClose={() => setSelected(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="modal-header">
          <h2 className="modal-title" id={dialogTitle}>{selected ? person(selected) : "Member profile"}</h2>
          <button className="modal-close" type="button" aria-label="Close profile" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <div className="modal-body">
          <dl className="member-profile">
            {profile.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || "—"}</dd>
              </div>
            ))}
          </dl>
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

export function Notifications({
  data,
  refresh,
}: {
  data: NotificationInbox;
  refresh: () => void;
}) {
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
        <p className="muted">No notifications yet.</p>
      )}
    </Card>
  );
}

type MemberRecord = Person & {
  member_number: string;
  birth_date: string | null;
  email: string | null;
  contact: string | null;
  membership_type: string;
  status: string;
};
type Group = { id: string; name: string };
const groupTables = {
  family: "families",
  department: "departments",
  ministry: "ministries",
} as const;

export function Members({
  data,
  refresh,
  status,
}: Update & {
  data: {
    people: MemberRecord[];
    families: Group[];
    departments: Group[];
    ministries: Group[];
    positions: Group[];
  };
}) {
  const [editing, setEditing] = useState("");
  const [kind, setKind] = useState("family");
  const memberOptions: [string, string][] = data.people.map((row) => [row.id, memberLabel(row)]);
  const selected = data.people.find((row) => row.id === editing);
  const groups =
    kind in groupTables
      ? data[groupTables[kind as keyof typeof groupTables]]
      : [];
  return (
    <div className="stack">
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
          {selected && <RecordId id={selected.id} />}
          <div className="form-grid">
            <Field
              label="Member number"
              name="member_number"
              defaultValue={selected?.member_number}
              required
            />
            <Field
              label="First name"
              name="first_name"
              defaultValue={selected?.first_name}
              required
            />
            <Field
              label="Last name"
              name="last_name"
              defaultValue={selected?.last_name}
              required
            />
            <Field
              label="Birth date"
              name="birth_date"
              type="date"
              defaultValue={selected?.birth_date || ""}
            />
            <Field
              label="Contact"
              name="contact"
              type="tel"
              defaultValue={selected?.contact || ""}
            />
            <Field
              label="Email"
              name="email"
              type="email"
              defaultValue={selected?.email || ""}
            />
            <Select
              label="Membership type"
              name="membership_type"
              defaultValue={selected?.membership_type}
              options={[
                ["regular_attendee", "Regular attendee"],
                ["in_covenant", "In covenant"],
              ]}
            />
            <Select
              label="Status"
              name="status"
              defaultValue={selected?.status}
              options={["active", "inactive", "transferred", "deceased"].map(
                (value) => [value, value],
              )}
            />
          </div>
        </Action>
      </Card>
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
